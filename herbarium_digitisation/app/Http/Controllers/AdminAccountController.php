<?php

namespace App\Http\Controllers;

use App\Models\AuditLog;
use App\Models\User;
use App\Notifications\AccountApproved;
use App\Notifications\AccountRequestDeclined;
use App\Notifications\NewAccountInvitation;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response;

class AdminAccountController extends Controller
{
    /**
     * Show the admin account management dashboard.
     */
    public function index(): Response
    {
        // Pending account requests are listed first so the admin sees them straight away.
        $users = User::query()
            ->orderByRaw("CASE WHEN status = 'pending' THEN 0 ELSE 1 END")
            ->orderBy('name')
            ->get(['user_id', 'name', 'email', 'role', 'status', 'created_at'])
            ->map(fn (User $user) => [
                'id'        => $user->user_id,
                'name'      => $user->name,
                'email'     => $user->email,
                'role'      => $user->role,
                'status'    => $user->status,
                'createdAt' => $user->created_at?->format('d/m/Y'),
            ]);

        $activeSessions = DB::table('sessions')
            ->whereNotNull('user_id')
            ->where('last_activity', '>=', now()->subMinutes(5)->getTimestamp())
            ->distinct('user_id')
            ->count('user_id');

        return Inertia::render('admin/admin_dashboard', [
            'totalUsers'     => User::count(),
            'activeSessions' => $activeSessions,
            'pendingCount'   => User::where('status', 'pending')->count(),
            'users'          => $users,
        ]);
    }

    /**
     * Approve a pending account request and email the user a set-password link.
     */
    public function approve(User $user): RedirectResponse
    {
        abort_unless($user->status === 'pending', 422);

        $user->update([
            'status'            => 'active',
            'email_verified_at' => now(),
        ]);
        AuditLog::record('user.approved', 'user', $user->user_id, ['status' => 'pending'], ['status' => 'active', 'role' => $user->role]);

        $user->notify(new AccountApproved(Password::createToken($user)));

        return back()->with('success', __('Account approved. A set-password email has been sent.'));
    }

    /**
     * Decline a pending account request: notify the requester, then remove it.
     */
    public function decline(User $user): RedirectResponse
    {
        abort_unless($user->status === 'pending', 422);

        AuditLog::record('user.declined', 'user', $user->user_id, ['status' => 'pending', 'email' => $user->email, 'role' => $user->role], null);

        // Route the mail to the address directly since the user record is deleted below.
        Notification::route('mail', $user->email)->notify(new AccountRequestDeclined());

        $user->delete();

        return back()->with('success', __('Account request declined.'));
    }

    /**
     * Permanently delete an account. Admins cannot delete themselves, so at least one admin always remains.
     * Rows that reference the user either null out or cascade (see the FK definitions).
     */
    public function destroy(Request $request, User $user): RedirectResponse
    {
        abort_if($user->is($request->user()), 422, __('You cannot delete your own account.'));

        AuditLog::record('user.deleted', 'user', $user->user_id, ['email' => $user->email, 'role' => $user->role, 'status' => $user->status], null);

        if ($user->profile_photo) {
            Storage::disk('s3')->delete($user->profile_photo);
        }

        $user->delete();

        return back()->with('success', __('Account deleted.'));
    }

    /**
     * Show the form for creating a new user account.
     */
    public function create(): Response
    {
        return Inertia::render('admin/create_user');
    }

    /**
     * Persist a newly created user account.
     */
    public function store(Request $request): RedirectResponse
    {
        $validated = $request->validate([
            'name'     => ['required', 'string', 'max:255'],
            'email'    => ['required', 'string', 'email:rfc', 'max:254', 'unique:users,email'],
            'role'     => ['required', Rule::in(['admin', 'junior_botanist', 'senior_botanist'])],
        ]);

        $user = User::create([
            'name'              => $validated['name'],
            'email'             => $validated['email'],
            'password'          => Hash::make(Str::random(40)),
            'role'              => $validated['role'],
            'status'            => 'active',
            'email_verified_at' => now(),
        ]);
        AuditLog::record('user.created', 'user', $user->user_id, null, ['role' => $user->role, 'status' => $user->status]);

        $user->notify(new NewAccountInvitation(Password::createToken($user)));

        return redirect()->route('admin_dashboard')->with('status', 'user-created');
    }

    /**
     * Show the form for editing the given user's account.
     */
    public function edit(User $user): Response
    {
        return Inertia::render('admin/edit_user', [
            'user' => [
                'id'              => $user->user_id,
                'name'            => $user->name,
                'email'           => $user->email,
                'role'            => $user->role,
                'status'          => $user->status,
                'createdAt'       => $user->created_at?->format('d/m/Y'),
                'profilePhotoUrl' => $user->profile_photo_url,
            ],
        ]);
    }

    /**
     * Persist changes to the given user's account.
     */
    public function update(Request $request, User $user): RedirectResponse
    {
        $request->validate([
            'name'          => ['required', 'string', 'max:255'],
            'role'          => ['required', Rule::in(['admin', 'junior_botanist', 'senior_botanist'])],
            'status'        => ['required', Rule::in(['active', 'inactive'])],
            'photo'         => ['nullable', 'image', 'max:2048'],
            'remove_photo'  => ['nullable', 'boolean'],
        ]);

        // RBAC rule 4: nobody changes their own role (an admin could otherwise demote themselves or lock the system out).
        if ($user->is($request->user()) && $request->input('role') !== $user->role) {
            return back()->withErrors(['role' => __('You cannot change your own role.')]);
        }

        $before = ['role' => $user->role, 'status' => $user->status];
        $user->fill($request->only(['name', 'role', 'status']));

        if ($request->hasFile('photo')) {
            if ($user->profile_photo) {
                Storage::disk('s3')->delete($user->profile_photo);
            }
            $user->profile_photo = $request->file('photo')->store('profile-photos', 's3');
        } elseif ($request->boolean('remove_photo')) {
            if ($user->profile_photo) {
                Storage::disk('s3')->delete($user->profile_photo);
            }
            $user->profile_photo = null;
        }

        $user->save();

        $after = ['role' => $user->role, 'status' => $user->status];
        if ($before !== $after) {
            AuditLog::record($before['role'] !== $after['role'] ? 'user.role_changed' : 'user.status_changed', 'user', $user->user_id, $before, $after);
        }

        return redirect()->route('admin_dashboard')->with('status', 'user-updated');
    }
}
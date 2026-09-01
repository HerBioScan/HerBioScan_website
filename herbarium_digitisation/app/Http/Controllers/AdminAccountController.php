<?php

namespace App\Http\Controllers;

use App\Models\User;
use App\Notifications\NewAccountInvitation;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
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
        $users = User::query()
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
            'users'          => $users,
        ]);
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
            'role'     => ['required', Rule::in(['admin', 'fds_staff'])],
        ]);

        $user = User::create([
            'name'              => $validated['name'],
            'email'             => $validated['email'],
            'password'          => Hash::make(Str::random(40)),
            'role'              => $validated['role'],
            'status'            => 'active',
            'email_verified_at' => now(),
        ]);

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
            'role'          => ['required', Rule::in(['admin', 'fds_staff'])],
            'status'        => ['required', Rule::in(['active', 'inactive'])],
            'photo'         => ['nullable', 'image', 'max:2048'],
            'remove_photo'  => ['nullable', 'boolean'],
        ]);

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

        return redirect()->route('admin_dashboard')->with('status', 'user-updated');
    }
}
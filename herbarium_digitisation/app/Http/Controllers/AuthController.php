<?php

namespace App\Http\Controllers;

use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Str;
// use Illuminate\Validation\Rules\Password;
use Illuminate\Validation\Rules\Password as PasswordRule;
use Illuminate\Auth\Events\PasswordReset;
use Inertia\Inertia;

class AuthController extends Controller
{
    public function registerPage()
    {
        return Inertia::render('auth/register');
    }

    public function register(Request $request)
    {
        // Self-registration is an access request: only the email is collected and the
        // account stays 'pending' until an admin approves it. On approval the user is
        // emailed a set-password link (see AdminAccountController@approve).
        $validated = $request->validate([
            'email' => 'required|string|email:rfc|max:254|unique:users,email',
        ], [
            'email.unique' => __('This email is already registered or has a pending request.'),
        ]);

        $user = User::create([
            'name'     => Str::before($validated['email'], '@'),
            'email'    => $validated['email'],
            'password' => Hash::make(Str::random(40)),
            'role'     => 'junior_botanist',
            'status'   => 'pending',
        ]);

        // Signed in only far enough to see the holding page (EnsureUserIsActive confines pending accounts to it).
        Auth::login($user);
        $request->session()->regenerate();

        return redirect()->route('pending');
    }

    public function login(Request $request)
    {
        $credentials = $request->validate([
            'email'    => 'required|email|max:254',
            'password' => 'required|string|max:72',
        ]);

        $user = User::where('email', $credentials['email'])->first();

        // One generic error for an unknown email and a wrong password, so the
        // message does not reveal whether an account exists. The unknown-email
        // path still pays for a hash so the response time doesn't either.
        if (!$user) {
            Hash::make($request->password);

            return back()->withErrors([
                'email' => __('The email or password you entered is incorrect.'),
            ]);
        }

        if (!Hash::check($request->password, $user->password)) {
            return back()->withErrors([
                'email' => __('The email or password you entered is incorrect.'),
            ]);
        }

        if ($user->status === 'inactive') {
            return back()->withErrors([
                'email' => __('Your account has been deactivated. Please contact an administrator.'),
            ]);
        }

        // ✅ This is the only change — Fortify handles 2FA redirect automatically
        Auth::login($user);

        if ($user->hasEnabledTwoFactorAuthentication()) {
            Auth::logout();
            $request->session()->put('login.id', $user->getKey());
            $request->session()->put('login.remember', $request->boolean('remember'));
            return redirect()->route('two-factor.login');
        }

        $request->session()->regenerate();
        return $user->role === 'admin'
            ? redirect()->route('admin_dashboard')
            : redirect()->intended('/');
    }

    // Show forgot password page
    public function forgotPasswordPage()
    {
        return Inertia::render('auth/forgot-password', [
            'status' => session('status'),
        ]);
    }

    // Send reset link email
    public function forgotPassword(Request $request)
    {
        $request->validate(['email' => 'required|email']);

        Password::sendResetLink($request->only('email'));

        // Always return success message (don't reveal if email exists)
        return back()->with('status', 'If that email exists, a reset link has been sent.');
    }

    // Show reset password page
    public function resetPasswordPage(Request $request, string $token)
    {
        // A set/reset link must always show the form. If a session is still open (e.g. the pending
        // session from the access request), sign it out first instead of skipping into the app.
        if (Auth::check()) {
            Auth::guard('web')->logout();
            $request->session()->invalidate();
            $request->session()->regenerateToken();
        }

        return Inertia::render('auth/reset-password', [
            'token' => $token,
            'email' => $request->query('email', ''),
            // New-account emails (approval / admin-created) link with ?mode=create
            'mode'  => $request->query('mode') === 'create' ? 'create' : 'reset',
        ]);
    }

    // Handle the actual password reset
    public function resetPassword(Request $request)
    {
        $request->validate([
            'token'                 => 'required',
            'email'                 => 'required|email',
            'password'              => [
                'required',
                PasswordRule::min(8)->max(72)->mixedCase()->numbers()->symbols(),
                'confirmed',
            ],
        ]);

        $status = Password::reset(
            $request->only('email', 'password', 'password_confirmation', 'token'),
            function (User $user, string $password) {
                $user->forceFill([
                    'password'       => Hash::make($password),
                    'remember_token' => Str::random(60),
                ])->save();

                event(new PasswordReset($user));
            }
        );

        if ($status === Password::PASSWORD_RESET) {
            return redirect('/login')->with('success', __('Password reset successfully. Please sign in.'));
        }

        return back()->withErrors(['email' => __($status)]);
    }
}
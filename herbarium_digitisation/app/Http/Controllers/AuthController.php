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
        $validated = $request->validate([
            'name'     => 'required|string|min:2|max:100',
            'email'    => 'required|string|email:rfc|max:254|unique:users,email',
            'password' => [
                'required',
                // Requirements are checked before confirmation so the checklist
                // errors surface first — confirmation mismatch is a secondary concern
                PasswordRule::min(8)
                    ->max(72)       // bcrypt silently truncates beyond 72 bytes
                    ->mixedCase()   // at least one uppercase and one lowercase
                    ->numbers()     // at least one digit
                    ->symbols(),    // at least one special character
                'confirmed',
            ],
        ]);

        // Create the user using your specific column names
        User::create([
            'name'               => $validated['name'],
            'email'              => $validated['email'],
            'password'           => Hash::make($validated['password']),
            'email_verified_at'  => now(),
            'remember_token'     => Str::random(10),
        ]);

        return redirect('/login')->with('success', __('Account created successfully. Please sign in.'));
        // Auth::login($user);

        // return redirect('/dashboard');
        
    }

    public function login(Request $request)
    {
        $credentials = $request->validate([
            'email'    => 'required|email|max:254',
            'password' => 'required|string|max:72',
        ]);

        $user = User::where('email', $credentials['email'])->first();

        if (!$user) {
            return back()->withErrors([
                'email' => __('This email is not registered in our system.'),
            ]);
        }

        if (!Hash::check($request->password, $user->password)) {
            return back()->withErrors([
                'password' => __('The password you entered is incorrect.'),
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
        return Inertia::render('auth/reset-password', [
            'token' => $token,
            'email' => $request->query('email', ''),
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
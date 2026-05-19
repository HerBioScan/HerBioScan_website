<?php

namespace App\Http\Controllers;

use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Str;
use Illuminate\Validation\Rules\Password;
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
                Password::min(8)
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

        return redirect('/login')->with('success', 'Account created successfully. Please sign in.');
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
                'email' => 'This email is not registered in our system.',
            ]);
        }

        // Attempt to log in
        if (Auth::attempt($credentials)) {
            $request->session()->regenerate();

            // Redirect to your main dashboard
            return redirect()->intended('/'); 
        }

        return back()->withErrors([
            'password' => 'The password you entered is incorrect.',
        ]);
    }
}
<?php

namespace App\Http\Controllers;

use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Str; 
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
            'name'     => 'required|string|max:255',
            'email'    => 'required|string|email|max:255|unique:users,email',
            'password' => 'required|string|min:8|confirmed',
        ]);

        // Create the user using your specific column names
        $user = User::create([
            'name'               => $validated['name'],
            'email'              => $validated['email'],
            'password'           => Hash::make($validated['password']),
            'email_verified_at'  => now(), // Setting this since your DB says NOT NULL
            'remember_token'     => Str::random(10),
        ]);

        return redirect('/login');
        // Auth::login($user);

        // return redirect('/dashboard');
        
    }

    public function login(Request $request)
    {
        // 1. Validate the input
        $credentials = $request->validate([
            'email'    => 'required|email',
            'password' => 'required',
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
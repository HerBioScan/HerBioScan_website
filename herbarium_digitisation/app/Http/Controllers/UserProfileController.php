<?php

namespace App\Http\Controllers;

use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;

class UserProfileController extends Controller
{
    public function update(Request $request): RedirectResponse
    {
        $request->validate([
            'name'         => ['required', 'string', 'max:255'],
            'email'        => [
                'required', 'email', 'max:255',
                Rule::unique('users', 'email')->ignore($request->user()->getKey(), 'user_id'),
            ],
            'password'              => ['nullable', 'string', 'min:8', 'confirmed'],
            'password_confirmation' => ['nullable', 'string'],
            'photo'                 => ['nullable', 'image', 'max:2048'],
            'remove_photo'          => ['nullable', 'boolean'],
            'locale'                => ['nullable', Rule::in(['en', 'zh', 'ms'])],
        ]);

        $user = $request->user();
        $user->name  = $request->name;
        $user->email = $request->email;

        if ($request->filled('locale')) {
            $user->locale = $request->locale;
        }

        if ($request->filled('password')) {
            if (!$request->filled('current_password') || !Hash::check($request->current_password, $user->password)) {
                return back()
                    ->withErrors(['current_password' => __('The current password is incorrect.')])
                    ->withInput();
            }
            if (Hash::check($request->password, $user->password)) {
                return back()
                    ->withErrors(['password' => __('New password must be different from your current password.')])
                    ->withInput();
            }
            $user->password = $request->password;
        }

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

        return back()->with('status', 'profile-updated');
    }

    public function updateLocale(Request $request): Response
    {
        $request->validate([
            'locale' => ['required', Rule::in(['en', 'zh', 'ms'])],
        ]);

        $user = $request->user();
        $user->locale = $request->locale;
        $user->save();

        return response()->noContent();
    }
}

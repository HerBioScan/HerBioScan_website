<?php

namespace App\Http\Responses;

use Laravel\Fortify\Contracts\LoginResponse as LoginResponseContract;

class LoginResponse implements LoginResponseContract
{
    public function toResponse($request)
    {
        $user = $request->user();

        $url = $user->role === 'admin'
            ? route('admin_dashboard')
            : route('dashboard');

        return redirect()->intended($url);
    }
}

<?php

namespace App\Models;

// use Illuminate\Contracts\Auth\MustVerifyEmail;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Illuminate\Support\Facades\Storage;
use Laravel\Fortify\TwoFactorAuthenticatable;

class User extends Authenticatable
{
    use HasFactory, Notifiable, TwoFactorAuthenticatable;

    protected $primaryKey = 'user_id'; // This is correct in your DB
    
    // In your screenshot, user_id is 1, 2 (Integer)
    // If you want to keep it as a number, keep these as true/int
    public $incrementing = true; 
    protected $keyType = 'int';

    protected $fillable = [
        'name',
        'email',
        'password',
        'profile_photo',
        'email_verified_at',
        'remember_token',
        'role',
        'status',
        'locale',
    ];

    protected $appends = ['profile_photo_url'];

    public function getProfilePhotoUrlAttribute(): ?string
    {
        return $this->profile_photo
            ? Storage::disk('s3')->temporaryUrl($this->profile_photo, now()->addMinutes(15))
            : null;
    }

    protected $hidden = [
        'password',
        'two_factor_secret',
        'two_factor_recovery_codes',
        'remember_token',
    ];

    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'password' => 'hashed',
        ];
    }

    /**
     * Whether this user may see other people's identification jobs that were
     * marked shared. Junior botanists are restricted to their own jobs.
     */
    public function canViewSharedJobs(): bool
    {
        return $this->role !== 'junior_botanist';
    }

    /**
     * Whether this user may reopen a sheet whose segmentation was accepted.
     * Junior botanists can't, even on their own jobs.
     */
    public function canReopenAcceptedSheets(): bool
    {
        return $this->role !== 'junior_botanist';
    }

    /**
     * Whether this user may override a species identification that was already
     * confirmed. Junior botanists can confirm once, but not change it afterwards.
     */
    public function canChangeConfirmedSpecies(): bool
    {
        return $this->role !== 'junior_botanist';
    }
}
// class User extends Authenticatable
// {
//     /** @use HasFactory<\Database\Factories\UserFactory> */
//     use HasFactory, Notifiable, TwoFactorAuthenticatable;

//     /**
//      * The attributes that are mass assignable.
//      *
//      * @var list<string>
//      */
//     protected $fillable = [
//         'name',
//         'email',
//         'password',
//     ];

//     /**
//      * The attributes that should be hidden for serialization.
//      *
//      * @var list<string>
//      */
//     protected $hidden = [
//         'password',
//         'two_factor_secret',
//         'two_factor_recovery_codes',
//         'remember_token',
//     ];

//     /**
//      * Get the attributes that should be cast.
//      *
//      * @return array<string, string>
//      */
//     protected function casts(): array
//     {
//         return [
//             'email_verified_at' => 'datetime',
//             'password' => 'hashed',
//             'two_factor_confirmed_at' => 'datetime',
//         ];
//     }
// }

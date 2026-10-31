# Page audit: Settings — Profile (`/settings/profile`)

Same format as [`dashboard.md`](dashboard.md). First of a 4-file sub-series covering
the `/settings/*` area (`settings-profile.md`, [`settings-password.md`](settings-password.md),
[`settings-appearance.md`](settings-appearance.md), [`settings-two-factor.md`](settings-two-factor.md))
— a separate Laravel-starter-kit "Settings" area, distinct from the app's own
`/profile` page ([`profile.md`](profile.md)). Companion:
[`MODULE_ARCHITECTURE/LARAVEL_APP.md`](../MODULE_ARCHITECTURE/LARAVEL_APP.md)'s
"Auth: Fortify, session-based, no API tokens" section.

**The load-bearing fact for all four files in this sub-series**: `/settings/*` is a
fully working Laravel Fortify/Breeze-style scaffold, but **nothing in the app's main
navigation (`AppSidebar`) links to it** — it's reachable only by typing the URL
directly, or via the self-referencing nav inside `SettingsLayout` itself once you're
already on one of its pages. Stated once here, not repeated in the other three files.

- **Route**: `GET settings/profile` → `ProfileController::edit()` —
  [`routes/settings.php:11`](../../herbarium_digitisation/routes/settings.php#L11),
  `auth` group. `PATCH settings/profile` → `update()` —
  [`routes/settings.php:12`](../../herbarium_digitisation/routes/settings.php#L12),
  same group. `DELETE settings/profile` → `destroy()` —
  [`routes/settings.php:16`](../../herbarium_digitisation/routes/settings.php#L16),
  `auth`+`verified` group.
- **Component**: [`resources/js/pages/settings/profile.tsx`](../../herbarium_digitisation/resources/js/pages/settings/profile.tsx)
  — receives `mustVerifyEmail`/`status` as Inertia props; name/email field defaults
  come from the `auth.user` shared Inertia prop, not a page-specific fetch.
- **Controller**: [`app/Http/Controllers/Settings/ProfileController.php`](../../herbarium_digitisation/app/Http/Controllers/Settings/ProfileController.php)

## Dataflow graph (text — arrows = calls/returns, indent = "feeds into")

```
[Page load]
  --> GET /settings/profile
  --> ProfileController::edit()  [Settings/ProfileController.php:20]
  --> Inertia props {mustVerifyEmail: user instanceof MustVerifyEmail, status}
        -- mustVerifyEmail is ALWAYS false, see Failure #1
  --> SettingsLayout renders sidebar nav + <Form> defaults from usePage().props.auth.user

[Save name/email — "Save" button]
  --> PATCH settings/profile  (Inertia Form action, ProfileController.update.form())
  --> ProfileController::update()  [line 31] -- ProfileUpdateRequest -> profileRules()  [Concerns/ProfileValidationRules.php:15]
  --> $user->fill(['name','email'])
        -- if email dirty: email_verified_at reset to null  [line 36]  <- see deep-dive, diverges from /profile's own save path
  --> $user->save()  [Postgres, users table]
  --> to_route('profile.edit')  -- full Inertia reload, no optimistic UI

[Delete account — DeleteUser dialog, password-confirm]
  --> DELETE settings/profile  (ProfileController.destroy.form())
  --> ProfileController::destroy()  [line 47] -- ProfileDeleteRequest (not read in depth here)
  --> Auth::logout() + $user->delete() + session invalidate()/regenerateToken()
  --> redirect('/')
```

## Section-by-section data sources

| Section | Source | Notes |
| --- | --- | --- |
| Settings sidebar (Profile/Password/Two-factor/Appearance) | Hardcoded `sidebarNavItems` in [`layouts/settings/layout.tsx:14`](../../herbarium_digitisation/resources/js/layouts/settings/layout.tsx#L14) | Static — the only in-app navigation into this whole sub-series, see note above |
| Name / Email form | `auth.user` shared Inertia prop (defaults), `ProfileUpdateRequest` on submit | See deep-dive |
| "Your email address is unverified" notice + resend link | `mustVerifyEmail` prop | **Dead UI** — see Failure #1, this branch can never render true |
| Delete-account dialog | `DeleteUser` component, own password-confirm form | Destructive, immediate `$user->delete()` — no soft-delete, no grace period |

## Deep-dive: two independent "update my name/email" paths on the same columns

This page is **not** the only place a user can change their name/email. The app's own
`/profile` page ([`profile.md`](profile.md)) does it too, via a completely separate
controller — `UserProfileController::update()`
([`app/Http/Controllers/UserProfileController.php:14`](../../herbarium_digitisation/app/Http/Controllers/UserProfileController.php#L14)).
Both write the same `users.name`/`users.email` columns, but with **diverging
behaviour**:

| | `Settings\ProfileController::update()` (this page) | `UserProfileController::update()` (`/profile`) |
| --- | --- | --- |
| Validation | `ProfileUpdateRequest` → `ProfileValidationRules` trait (name, email only) | Inline `$request->validate()` — also password, photo, locale in the same request |
| Email-changed → `email_verified_at` | **Reset to `null`** ([line 36](../../herbarium_digitisation/app/Http/Controllers/Settings/ProfileController.php#L36)) | **Not touched at all** — stays at whatever it was before the email changed |
| Password change | Not handled on this form (separate `/settings/password` page) | Handled inline, same submit |
| Photo / locale | Not handled | Handled inline |

`/profile`'s silent skip of the verification reset means a user who changes their
email there keeps a `email_verified_at` timestamp that now refers to an email address
they no longer use — the record looks "verified" for an address that was never
confirmed. In practice this has **no visible effect today**: `App\Models\User` does
not implement `Illuminate\Contracts\Auth\MustVerifyEmail` (the import is commented out
— [`app/Models/User.php:5`](../../herbarium_digitisation/app/Models/User.php#L5)),
so nothing in the app actually gates on verification status. But see Failure #1 — this
also means the `mustVerifyEmail` prop this page renders its unverified-email notice
from is permanently `false`, i.e. the entire "please verify" UI block on this page is
unreachable dead code, not merely an edge case.

## Failure cases (verified, not hypothetical)

1. **"Unverified email" notice can never render.** `ProfileController::edit()` computes
   `mustVerifyEmail` as `$request->user() instanceof MustVerifyEmail` — [line 23](../../herbarium_digitisation/app/Http/Controllers/Settings/ProfileController.php#L23).
   `User` doesn't implement that interface (commented out at
   [`User.php:5`](../../herbarium_digitisation/app/Models/User.php#L5)), so this is
   always `false`, and the notice block in `profile.tsx` (lines 94-119) is unreachable.
   Verified from code, not reproduced live.
2. **Stale "verified" timestamp after an email change via `/profile`.** Per the
   deep-dive above — reasoned from code (the two controllers' diverging behaviour),
   not reproduced live, and currently harmless only because verification gating is
   itself disabled (Failure #1).
3. **Account deletion is immediate and irreversible.** `destroy()` calls `$user->delete()`
   directly — no soft-delete trait on `User`, no confirmation email, no grace period.
   Any `herbarium_sheets`/`extract_jobs` rows owned by that user are not touched by
   this method (not traced here whether a DB-level `ON DELETE` constraint or orphaned
   foreign key results — out of scope for this page's audit).

## Shared chrome

Same `<AppSidebar />`/`<AppFooter />` as every other page (see
[`dashboard.md`](dashboard.md)) — every `/settings/*` component wraps its content in
`<AppLayout>`, which resolves to the same `AppSidebarLayout` → `AppSidebar`/`AppFooter`
used app-wide
([`layouts/app/app-sidebar-layout.tsx:51,58`](../../herbarium_digitisation/resources/js/layouts/app/app-sidebar-layout.tsx#L51)).
`SettingsLayout` only adds the secondary Profile/Password/Two-factor/Appearance nav
*inside* the page content — it's an extra layer, not a replacement. The "orphaned"
claim at the top of this file is about discoverability (nothing in `AppSidebar`'s own
nav items points here), not about missing chrome once you do arrive.

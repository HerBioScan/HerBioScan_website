# Page audit: Admin — Create User (`/admin/users/create`)

Same format as [`dashboard.md`](dashboard.md). A linked-out flow from
[`admin-dashboard.md`](admin-dashboard.md)'s "Add new user" button — read that file
for the `is_admin` middleware mechanics and the `users` table's `role`/`status`
columns (also noted in
[`MODULE_ARCHITECTURE/LARAVEL_APP.md:188`](../MODULE_ARCHITECTURE/LARAVEL_APP.md#L188)).

- **Route**: `GET /admin/users/create` → `AdminAccountController::create()` —
  [`routes/web.php:145-147`](../../herbarium_digitisation/routes/web.php#L145),
  middleware `['auth', 'is_admin']`. `POST /admin/users` → `store()` —
  [`routes/web.php:149-151`](../../herbarium_digitisation/routes/web.php#L149), same
  middleware.
- **Component**: [`resources/js/pages/admin/create_user.tsx`](../../herbarium_digitisation/resources/js/pages/admin/create_user.tsx)
  — 226 lines. No Inertia props; a bare `useForm({name, email, role})`.
- **Controller**: [`app/Http/Controllers/AdminAccountController.php`](../../herbarium_digitisation/app/Http/Controllers/AdminAccountController.php)
  — `create()`/`store()` (same controller as `admin-dashboard.md`).

## Dataflow graph (text — arrows = calls/returns, indent = "feeds into")

```
[Page load]
  --> GET /admin/users/create
  --> AdminAccountController::create()  [line 91] -- Inertia::render, zero props
  --> empty form: name, email, role (defaults to 'junior_botanist')

[Submit form]
  --> POST /admin/users  (useForm.post, no client-side pre-validation beyond `type="email"`)
  --> AdminAccountController::store()  [line 99]
  --> $request->validate(['name', 'email' => unique:users,email, 'role' => in:admin,junior_botanist,senior_botanist])
  --> User::create([..., 'password' => Hash::make(Str::random(40)), 'status' => 'active', 'email_verified_at' => now()])  [Postgres]
        -- status is 'active' immediately -- see deep-dive, this SKIPS the pending-approval queue admin-dashboard.md documented
  --> $user->notify(NewAccountInvitation(Password::createToken($user)))  -- emails a password.reset link, 60-min expiry
  --> redirect()->route('admin_dashboard')->with('status', 'user-created')
```

## Section-by-section data sources

| Section | Source | Notes |
| --- | --- | --- |
| Name / Email fields | Bare form state, no defaults | Nothing pre-filled |
| Role `<select>` (junior_botanist / senior_botanist / admin) | Hardcoded three options in JSX ([line 190-191](../../herbarium_digitisation/resources/js/pages/admin/create_user.tsx#L190)) | See deep-dive — no extra confirmation for picking `admin` |
| "An invite email will be sent" note (`admin.inviteNote`) | Static i18n string | Accurately describes what `store()` actually does |
| Validation errors | Server-side only (`errors.name`/`.email`/`.role`) | No client-side pre-check beyond the email input's native `type="email"` |

## Deep-dive: admin-created users skip the pending queue entirely

`admin-dashboard.md` found that self-registration (`AuthController::register()`)
always creates `status: 'pending'` users awaiting approval. **This page bypasses that
queue completely**: `store()` sets `status: 'active'` and `email_verified_at: now()`
directly ([`AdminAccountController.php:112-113`](../../herbarium_digitisation/app/Http/Controllers/AdminAccountController.php#L112))
— confirmed from code, this is an explicit admin shortcut, not an oversight (the
whole point of this page is to let an admin provision an account without the
requester going through self-registration).

**Password is never set or seen by the admin.** `store()` generates
`Hash::make(Str::random(40))` — an unguessable password neither the admin nor the new
user ever learns — and relies entirely on
[`NewAccountInvitation`](../../herbarium_digitisation/app/Notifications/NewAccountInvitation.php)
emailing a `password.reset`-route link (`Password::createToken($user)`, the same
token mechanism Laravel's password-reset flow uses) with a stated **60-minute
expiry**. If the new user doesn't act within that window, they have no password and
no account-recovery path from this flow alone — they'd need Fortify's standalone
"forgot password" flow (not re-traced here, out of scope) to get a fresh link.

**No safeguard on minting a new admin.** Any existing admin can set `role: 'admin'`
for a brand-new account in one submit, with no extra confirmation step, no
second-admin approval, and no distinct warning beyond the plain `<select>` having
"Admin" as one of two options ([lines 189-192](../../herbarium_digitisation/resources/js/pages/admin/create_user.tsx#L189)).
Verified from code — same `store()` path handles both roles identically.

Compared to the other two places `users` rows get created/edited in this series: this
form's validation (`required`/`email:rfc`/`unique`) is the same shape as
`Settings\ProfileController`'s (see [`settings-profile.md`](settings-profile.md)),
just without a password field at all — password strength rules elsewhere
(`UserProfileController`'s `min:8`, see [`profile.md`](profile.md)) simply don't apply
here since the admin never sets one.

## Failure cases (verified, not hypothetical)

1. **Duplicate email → 422 with a field error**, same standard Laravel validation
   path as every other `unique:users,email` check in this app — reasoned from the
   `validate()` call, not reproduced live.
2. **Invitation email undeliverable (mail service down) → silent from the admin's
   point of view.** `store()` calls `$user->notify(...)` after the user row is
   already committed and redirects to a success page regardless of whether the mail
   actually sent — Laravel's default notification dispatch doesn't surface a mail
   failure back into this request/response cycle. Reasoned from code (no try/catch
   around `notify()`, no queued-job failure surfaced to the UI), not reproduced live.
   Net effect: an `active` user with no way to log in until someone notices and
   resends/resets manually.
3. **The 60-minute invite link expiry has no "resend invite" button anywhere in this
   series' scope** — if it lapses, recovering requires Fortify's separate
   forgot-password flow, not anything on this page. Reasoned from the absence of a
   resend action in `create_user.tsx`/`AdminAccountController`, not reproduced live.

## Shared chrome

Same `<AppSidebar />`/`<AppFooter />` as every other page — see
[`dashboard.md`](dashboard.md).

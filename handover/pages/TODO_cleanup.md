# TODO — dead/broken code found during the page-audit series

Temp working note, not a page audit — delete once acted on. Findings below were
surfaced while writing [`auth.md`](auth.md) and cross-checking the full page list.

## 1. `welcome.tsx` — fully dead file
`resources/js/pages/welcome.tsx` has zero route references anywhere in
`routes/web.php` or `routes/api.php` — confirmed via grep, not reachable under any
URL. Default Laravel-starter-kit leftover. **Action: delete the file.**

## 2. Email verification — registered, broken, and never actually used
Fortify registers all three routes (confirmed live via `php artisan route:list --path=email`):
- `GET email/verify` (`verification.notice`)
- `GET email/verify/{id}/{hash}` (`verification.verify`)
- `POST email/verification-notification` (`verification.send`)

But:
- `App\Models\User` never uses the `MustVerifyEmail` trait (import commented out,
  [`app/Models/User.php:5`](../../herbarium_digitisation/app/Models/User.php#L5)) —
  hitting `verification.notice`/`verification.verify` throws
  `Error: Call to undefined method hasVerifiedEmail()`.
- `AuthController::register()` ([`AuthController.php:23-43`](../../herbarium_digitisation/app/Http/Controllers/AuthController.php#L23))
  never fires Laravel's `Registered` event (plain `User::create()`), so the
  framework's `SendEmailVerificationNotification` listener never runs regardless —
  **no verification email is ever sent** by this app's real registration flow (it
  uses its own pending-admin-approval flow instead, by design).
- `config/fortify.php:149` still has `Features::emailVerification()` enabled, which is
  what causes the routes to register at all.
- `tests/Feature/Auth/EmailVerificationTest.php` is a stale starter-kit test exercising
  this exact path — almost certainly red today (asserts `hasVerifiedEmail()` works and
  redirects to `/dashboard`, which isn't even this app's dashboard route — that's `/`).

**Action: remove the `emailVerification` feature flag in `config/fortify.php`,
delete `verify-email.tsx`, delete `EmailVerificationTest.php`.**

## 3. Shadowed `/register` duplicate route (lower priority, cosmetic)
`AuthController::registerPage()` ([`AuthController.php:18`](../../herbarium_digitisation/app/Http/Controllers/AuthController.php#L18),
registered at [`routes/web.php:178`](../../herbarium_digitisation/routes/web.php#L178))
is shadowed at the HTTP layer by the later `Route::inertia('/register', 'auth/register')`
at [`routes/web.php:303`](../../herbarium_digitisation/routes/web.php#L303) — Laravel's
route table keys by method+URI and the **last** registration wins. Harmless today
(neither passes props), but `registerPage()` is still directly unit-tested in
`tests/Unit/Controllers/AuthControllerTest.php:11-14` (calls the method directly, not
via HTTP), so it's not fully dead — just unreachable from a real browser request.
The commented-out `GET /login` → `loginPage()` line
([`routes/web.php:182`](../../herbarium_digitisation/routes/web.php#L182)) is already
inert and can just be deleted outright.

**Action (pick one): drop `web.php:178` + update/remove the unit test and let the
`Route::inertia` duplicate serve `/register` for real; or drop the `web.php:303`
duplicate and let `registerPage()` serve it.** Either way, also delete the dead
commented line at `web.php:182`.

# Page audit: Authentication flows (`/login`, `/register`, `/forgot-password`, `/reset-password/{token}`, `/two-factor-challenge`, `/user/confirm-password`, `/email/verify`)

Same format as [`dashboard.md`](dashboard.md). Covers all seven **unauthenticated/guest**
pages as **one combined file** (by request) rather than seven separate docs — each is
small (44-475 lines), they share a single custom `AuthController`, and the ones
`AuthController` doesn't own are Fortify's own auto-registered routes, so splitting them
would mostly repeat the same handful of facts seven times. Companions:
[`admin-dashboard.md`](admin-dashboard.md) (where the `pending`-status registration flow
feeds into), [`settings-profile.md`](settings-profile.md) (email-verification being
globally disabled), [`settings-two-factor.md`](settings-two-factor.md) (the other two
2FA UIs this app has).

## The load-bearing mechanic for this whole file: duplicate route registration, and which copy wins

Several of these seven URIs are registered **more than once** — once by
`laravel/fortify`'s own auto-loaded
[`vendor/laravel/fortify/routes/routes.php`](../../herbarium_digitisation/vendor/laravel/fortify/routes/routes.php)
(active because nothing in [`app/Providers/FortifyServiceProvider.php`](../../herbarium_digitisation/app/Providers/FortifyServiceProvider.php)
calls `Fortify::ignoreRoutes()`), and again in `routes/web.php` by a custom
`AuthController`, and in two cases a **third** time by a bare `Route::inertia()` call
further down the same file. Laravel's `RouteCollection` keys routes by
`method + URI` and **the last one registered for a given key overwrites the earlier
one** in the lookup table used to match incoming requests — so for any URI registered
more than once, whichever copy was registered *last* during bootstrap is the only one
that ever actually runs; the earlier copy's controller code is simply dead. Framework
service providers (including Fortify's) boot before `routes/web.php` is loaded, and
within `web.php` itself, later lines run after earlier ones — so the ordering is:
**Fortify's copy registers first, `AuthController`'s copy (if any) overwrites it, and a
later bare `Route::inertia` call in the same file (if any) overwrites that.**

This was **verified empirically**, not just reasoned about, by running
`php artisan route:list --path=<uri>` for every URI below and reading off which
controller class actually shows up (route:list only ever shows the one survivor per
method+URI, confirming the overwrite model):

| Method + path | Live handler (confirmed via `route:list`) | Shadowed/overwritten copies |
| --- | --- | --- |
| `GET /login` | `Route::inertia('/login','auth/login')` — [`web.php:304`](../../herbarium_digitisation/routes/web.php#L304), **zero props** | Fortify's `AuthenticatedSessionController@create` (via `Fortify::loginView()` closure, [`FortifyServiceProvider.php:61-65`](../../herbarium_digitisation/app/Providers/FortifyServiceProvider.php#L61) — would have supplied `canResetPassword`/`canRegister`/`status` props) |
| `POST /login` | `AuthController::login()` — [`web.php:181`](../../herbarium_digitisation/routes/web.php#L181) | Fortify's `AuthenticatedSessionController@store` |
| `GET /register` | `Route::inertia('/register','auth/register')` — [`web.php:303`](../../herbarium_digitisation/routes/web.php#L303), **zero props** | `AuthController::registerPage()` ([web.php:178](../../herbarium_digitisation/routes/web.php#L178)/[`AuthController.php:18`](../../herbarium_digitisation/app/Http/Controllers/AuthController.php#L18)), itself already shadowing Fortify's `RegisteredUserController@create` |
| `POST /register` | `AuthController::register()` — [`web.php:179`](../../herbarium_digitisation/routes/web.php#L179) (nothing later overwrites it) | Fortify's `RegisteredUserController@store` |
| `GET`/`POST /forgot-password` | `AuthController::forgotPasswordPage()`/`forgotPassword()` — [`web.php:183-184`](../../herbarium_digitisation/routes/web.php#L183) | Fortify's `PasswordResetLinkController` |
| `GET /reset-password/{token}`, `POST /reset-password` | `AuthController::resetPasswordPage()`/`resetPassword()` — [`web.php:185-186`](../../herbarium_digitisation/routes/web.php#L185) | Fortify's `NewPasswordController` |
| `GET /two-factor-challenge` | Inline closure — [`web.php:188-190`](../../herbarium_digitisation/routes/web.php#L188), **zero props** | Fortify's `TwoFactorAuthenticatedSessionController@create` |
| `POST /two-factor-challenge` | **Not overridden** — Fortify's `TwoFactorAuthenticatedSessionController@store` is live | — |
| `GET`/`POST /user/confirm-password` | **Not overridden** — Fortify's `ConfirmablePasswordController` is live | — |
| `GET /email/verify`, `GET /email/verify/{id}/{hash}`, `POST /email/verification-notification` | **Not overridden** — Fortify's `EmailVerificationPromptController`/`VerifyEmailController`/`EmailVerificationNotificationController` are live | — |

**In practice this is almost entirely harmless**, because the pages that got shadowed
were going to render the exact same thing anyway: `registerPage()`'s shadowed body is
just `Inertia::render('auth/register')` with no props — identical to what beat it — and
`login.tsx`/`register.tsx` (below) don't declare any props at all, so the `canResetPassword`/
`canRegister`/`status` props Fortify's `loginView` closure would have supplied are never
missed. The one place this *isn't* inert is `/email/verify*`, covered in Failure #1.

- **Register** — GET [`web.php:178`](../../herbarium_digitisation/routes/web.php#L178)
  (dead) / live at [`web.php:303`](../../herbarium_digitisation/routes/web.php#L303);
  POST [`web.php:179`](../../herbarium_digitisation/routes/web.php#L179),
  `throttle:10,1`, **no `guest` middleware on either verb** (see Failure #3). Component:
  [`resources/js/pages/auth/register.tsx`](../../herbarium_digitisation/resources/js/pages/auth/register.tsx) (375 lines).
- **Login** — GET live at [`web.php:304`](../../herbarium_digitisation/routes/web.php#L304);
  POST [`web.php:181`](../../herbarium_digitisation/routes/web.php#L181), `throttle:5,1`,
  **no `guest` middleware** (Failure #3). Component:
  [`resources/js/pages/auth/login.tsx`](../../herbarium_digitisation/resources/js/pages/auth/login.tsx) (475 lines, largest of the seven).
- **Forgot password** — GET/POST [`web.php:183-184`](../../herbarium_digitisation/routes/web.php#L183),
  `guest` middleware. Component:
  [`resources/js/pages/auth/forgot-password.tsx`](../../herbarium_digitisation/resources/js/pages/auth/forgot-password.tsx) (78 lines).
- **Reset password** — GET/POST [`web.php:185-186`](../../herbarium_digitisation/routes/web.php#L185),
  `guest` middleware. Component:
  [`resources/js/pages/auth/reset-password.tsx`](../../herbarium_digitisation/resources/js/pages/auth/reset-password.tsx) (174 lines).
- **Two-factor challenge** — GET [`web.php:188-190`](../../herbarium_digitisation/routes/web.php#L188)
  (inline closure, `guest`), POST is Fortify's own (no app route). Component:
  [`resources/js/pages/auth/two-factor-challenge.tsx`](../../herbarium_digitisation/resources/js/pages/auth/two-factor-challenge.tsx) (204 lines).
- **Confirm password** — entirely Fortify's own (`/user/confirm-password`, `auth` middleware).
  Component: [`resources/js/pages/auth/confirm-password.tsx`](../../herbarium_digitisation/resources/js/pages/auth/confirm-password.tsx) (73 lines).
- **Verify email** — entirely Fortify's own (`/email/verify*`, `auth` middleware).
  Component: [`resources/js/pages/auth/verify-email.tsx`](../../herbarium_digitisation/resources/js/pages/auth/verify-email.tsx) (44 lines, smallest of the seven).
- **Controller**: [`app/Http/Controllers/AuthController.php`](../../herbarium_digitisation/app/Http/Controllers/AuthController.php) (157 lines) — owns register/login/forgot/reset.

## Dataflow graph (text — arrows = calls/returns, indent = "feeds into")

### Register (access-request flow)

```
[GET /register]
  --> Route::inertia (web.php:303) -- zero props, bare Inertia::render('auth/register')
  --> register.tsx renders empty email-only form

[Submit email]
  --> POST /register  (throttle:10,1, no guest guard)
  --> AuthController::register()  [AuthController.php:23]
  --> validate: email required|rfc|max:254|unique:users,email
  --> User::create({
        name: Str::before(email, '@'),          -- placeholder name, no name field collected
        email,
        password: Hash::make(Str::random(40)),   -- unguessable, admin sets it later
        role: 'junior_botanist',
        status: 'pending',                       [Postgres, users table]
      })
  --> back()  -- same page, setSubmitted(true) client-side, no redirect
```

This is confirmed (not just inferred) as the **live** registration path — closing the
open question `admin-dashboard.md` flagged. That file already found Fortify's own
`CreateNewUser` action defaults new users to `status: 'active'`
([`app/Actions/Fortify/CreateNewUser.php:27`](../../herbarium_digitisation/app/Actions/Fortify/CreateNewUser.php#L27))
and is never invoked here — `AuthController::register()` is the one that actually runs
(per the route-shadowing table above, nothing later overwrites `POST /register`), and it
does set `status: 'pending'`, which is what populates `admin-dashboard.md`'s approval
queue. This account is only an **access request**, not a usable login, until an admin
approves it (see `admin-dashboard.md`'s `approve()` deep-dive — out of scope here).

### Login

```
[GET /login]
  --> Route::inertia (web.php:304) -- zero props
  --> login.tsx renders email+password form

[Submit credentials]
  --> POST /login  (throttle:5,1, no guest guard)
  --> AuthController::login()  [AuthController.php:45]
  --> User::where('email', ...)->first()  [Postgres]
        |-- not found --> Hash::make($request->password) anyway (timing-attack mitigation,
            same response time either way) --> back() generic "incorrect" error
        |-- Hash::check() fails --> back() same generic error (doesn't distinguish
            unknown-email from wrong-password)
        |-- status === 'pending' --> back() "awaiting administrator approval"
        |-- status === 'inactive' --> back() "deactivated" error
  --> Auth::login($user)
  --> hasEnabledTwoFactorAuthentication()?
        |-- yes --> Auth::logout() -- logs back out immediately
              --> session: login.id = user id, login.remember = bool
              --> redirect()->route('two-factor.login')  --> see Two-factor flow below
        |-- no --> session()->regenerate()
              --> redirect: role === 'admin' ? route('admin_dashboard') : intended('/')
```

### Two-factor challenge (second leg of login, only if 2FA is enabled on the account)

```
[GET /two-factor-challenge]
  --> inline closure  [web.php:188]
  --> session has 'login.id'? --> yes: Inertia::render('auth/two-factor-challenge')
        |-- no (e.g. direct nav without a pending login) --> redirect()->route('login')
  --> two-factor-challenge.tsx -- OTP input (6 digits) or recovery-code textbox, user-toggled

[Submit code]
  --> POST /two-factor-challenge  (Fortify's own route, not app-defined)
  --> TwoFactorAuthenticatedSessionController::store()  [vendor, line 56]
  --> challengedUser() -- resolved from session('login.id') set by AuthController::login() above
  --> validRecoveryCode() present? --> replaceRecoveryCode() (burns it, one-time use)
        |-- else hasValidCode() (TOTP window check) false --> event(TwoFactorAuthenticationFailed)
            --> generic failure response, form stays
  --> guard->login($user, remember) + session()->regenerate()
  --> TwoFactorLoginResponse  -- bound in FortifyServiceProvider to App\Http\Responses\LoginResponse
  --> LoginResponse::toResponse()  [app/Http/Responses/LoginResponse.php:9]
        -- role==='admin' ? route('admin_dashboard') : route('dashboard')  -- same destination
           logic as AuthController::login()'s own non-2FA branch, just a separate class
```

### Forgot / reset password

```
[GET /forgot-password]
  --> AuthController::forgotPasswordPage()  [AuthController.php:100]
  --> Inertia props {status: session('status')}
  --> forgot-password.tsx

[Submit email]
  --> POST /forgot-password  (guest middleware)
  --> AuthController::forgotPassword()  [AuthController.php:108]
  --> Password::sendResetLink(['email'])  [Laravel's password-broker, 'users' table tokens]
  --> back()->with('status', 'If that email exists, a reset link has been sent.')
        -- always the same message regardless of whether the email exists -- no
           enumeration leak, mirrors login()'s own generic-error approach

[User clicks emailed link -> GET /reset-password/{token}?email=...]
  --> AuthController::resetPasswordPage()  [AuthController.php:119]
  --> Inertia props {token, email: query('email','')}
  --> reset-password.tsx -- live client-side requirement checklist (passwordUtils.ts,
        not re-derived here) mirrors the same 5 rules the server enforces

[Submit new password]
  --> POST /reset-password  (guest middleware)
  --> AuthController::resetPassword()  [AuthController.php:128]
  --> validate: password min(8)->max(72)->mixedCase()->numbers()->symbols()->confirmed
  --> Password::reset(...) -- verifies token, then the closure:
        $user->forceFill({password: Hash::make(...), remember_token: Str::random(60)})->save()  [Postgres]
        event(PasswordReset)
  --> status===PASSWORD_RESET ? redirect('/login')->with('success', ...) : back()->withErrors(...)
```

### Confirm password (Fortify-only, no `AuthController` involvement)

```
[A password-confirm-gated route is hit, e.g. /settings/two-factor -- see settings-two-factor.md]
  --> Fortify's `password.confirm` middleware redirects here if the confirmation has expired
  --> GET /user/confirm-password --> ConfirmablePasswordController::show()  [vendor]
  --> confirm-password.tsx -- single password field, <Form {...store.form()}>  (Wayfinder-
        generated helper pointing at routes/password/confirm)
  --> POST /user/confirm-password --> ConfirmablePasswordController::store()  [vendor]
        -- Hash::check() against the current session user; on success stamps
           session('auth.password_confirmed_at') and redirects back to whatever was intended
```

### Verify email (Fortify-only — see Failure #1, this flow is broken)

```
[GET /email/verify]
  --> EmailVerificationPromptController::__invoke()  [vendor, line 18]
  --> $request->user()->hasVerifiedEmail()   <-- FATAL, see Failure #1
```

## Section-by-section data sources

| Section | Source | Notes |
| --- | --- | --- |
| Login form | `login.tsx`, zero server props | Bespoke two-panel styled-components layout, not shared with any other auth page |
| Register form | `register.tsx`, zero server props | Same bespoke layout family as login; email-only, access-request copy |
| Forgot-password form | `forgotPasswordPage()`'s `status` prop | Uses the shared `HerbascanAuthLayout` |
| Reset-password form | `resetPasswordPage()`'s `token`/`email` props | Same shared layout; client-side live password-requirement checklist duplicates server rules |
| Two-factor challenge form | No props — `session('login.id')` gate happens server-side before render | Same shared layout; OTP input or recovery-code textbox, user-toggled client state only |
| Confirm-password form | No props | Same shared layout |
| Verify-email notice | `status` prop (`'verification-link-sent'` after a resend) | **Different layout entirely** — see Shared chrome |
| "Forgot your password?" / "Create account" / "Back to login" links | Hardcoded `<a>`/`<Link>` in each component | Plain `<a href="/forgot-password">` on login.tsx specifically forces a full page reload instead of an Inertia visit — the only such link in this set |

## Failure cases (verified, not hypothetical)

1. **`/email/verify*` crashes — `User` doesn't implement the method Fortify's own
   controllers call on it.** Both
   [`EmailVerificationPromptController::__invoke()`](../../herbarium_digitisation/vendor/laravel/fortify/src/Http/Controllers/EmailVerificationPromptController.php#L20)
   and
   [`VerifyEmailController::__invoke()`](../../herbarium_digitisation/vendor/laravel/fortify/src/Http/Controllers/VerifyEmailController.php#L20)
   call `$request->user()->hasVerifiedEmail()` unconditionally. `App\Models\User` does
   **not** `use` the `Illuminate\Auth\MustVerifyEmail` trait anywhere, and the
   `Illuminate\Contracts\Auth\MustVerifyEmail` interface import is commented out
   ([`User.php:5`](../../herbarium_digitisation/app/Models/User.php#L5) — the same line
   `settings-profile.md`'s Failure #1 already cites). `hasVerifiedEmail()` is defined by
   that trait, not the interface, and `User` has neither — so this method **does not
   exist on the model at all**. Any authenticated visit to `GET /email/verify`, a click
   on a verification link (`GET /email/verify/{id}/{hash}`), or a "resend" POST
   (`EmailVerificationNotificationController::store()`, same call at
   [line 21](../../herbarium_digitisation/vendor/laravel/fortify/src/Http/Controllers/EmailVerificationNotificationController.php#L21))
   throws `Error: Call to undefined method App\Models\User::hasVerifiedEmail()` —
   a hard 500, not graceful degradation. This extends `settings-profile.md`'s finding
   (that page only showed the *notice banner* was unreachable dead UI); this is the
   actual Fortify route underneath it, and it doesn't degrade, it crashes. **Confirmed
   from code** (the method's absence is unambiguous — not reproduced live in this audit
   since it requires a live authenticated session to trigger).
2. **The GET-side route shadowing is harmless, but only because every shadowed copy
   happened to render the identical zero-prop page.** See the mechanic/table above. If a
   future edit added props to `AuthController::registerPage()` or relied on Fortify's
   `loginView` closure's `canResetPassword`/`canRegister`/`status` props reaching
   `login.tsx`, it would silently do nothing — the live route is the bare
   `Route::inertia()` call at the bottom of the file, not the one that looks like it's
   "the" handler. Reasoned from code plus the empirical `route:list` check above, not
   reproduced as a live bug (there isn't one today).
3. **`/login` and `/register` have no `guest` middleware on either verb**, unlike
   `/forgot-password`, `/reset-password`, and `/two-factor-challenge`, which all
   explicitly carry `->middleware('guest')`
   ([`web.php:183-190`](../../herbarium_digitisation/routes/web.php#L183)). An
   already-authenticated user who navigates to `/login` or `/register` is not redirected
   away — they simply see the form again, and a login-form resubmit would re-run
   `AuthController::login()` and call `Auth::login($user)` a second time on an already
   logged-in session. Not destructive (re-login on yourself), but inconsistent with the
   other guest routes' guard and worth noting since it's easy to assume all auth pages
   share the same middleware. Reasoned from code, not reproduced live.
4. **Login's "incorrect email or password" message is intentionally generic, but the
   very next checks aren't.** `login()` deliberately returns the same error for an
   unknown email and a wrong password (plus a wasted `Hash::make()` call to equalize
   timing —
   [`AuthController.php:57-63`](../../herbarium_digitisation/app/Http/Controllers/AuthController.php#L57)).
   But the checks immediately after (`status === 'pending'`, `status === 'inactive'`)
   return **distinct, specific** messages once the credentials are correct — so the
   generic-error anti-enumeration design only covers the credential check, not account
   state. Not a vulnerability by itself (you already had to know the right password to
   reach that branch), just an inconsistency in how far the "don't reveal account
   details" principle was applied. Reasoned from code, not reproduced live.

## Shared chrome

**None of these seven pages render `<AppSidebar />`/`<AppFooter />`** (expected — they're
all guest-reachable, pre-authentication pages), but they don't even share *one*
alternative layout. There are **three** different implementations in play:
- `login.tsx` and `register.tsx` each hand-roll their own near-identical two-panel
  `styled-components` layout inline (Swinburne/NeuonAI branding, green info panel, plant
  photo) — duplicated between the two files, not a shared component.
- `forgot-password.tsx`, `reset-password.tsx`, `confirm-password.tsx`, and
  `two-factor-challenge.tsx` all use the shared
  [`layouts/auth/herbascan-auth-layout.tsx`](../../herbarium_digitisation/resources/js/layouts/auth/herbascan-auth-layout.tsx)
  component — the properly-factored version of the same visual design.
- `verify-email.tsx` alone uses
  [`layouts/auth-layout.tsx`](../../herbarium_digitisation/resources/js/layouts/auth-layout.tsx) →
  [`layouts/auth/auth-simple-layout.tsx`](../../herbarium_digitisation/resources/js/layouts/auth/auth-simple-layout.tsx),
  a plain centered-card layout with no Swinburne/NeuonAI branding at all — a leftover
  from the original Laravel/Inertia starter-kit scaffold that was never migrated to this
  app's branded layout, plausibly because (per Failure #1) the route behind it has never
  actually worked.

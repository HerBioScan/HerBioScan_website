# Page audit: Profile (`/profile`)

Same format as [`dashboard.md`](dashboard.md). No existing `DATAFLOW.md`/`MODULE_ARCHITECTURE/`
section covers the user/auth model in this depth, so this doc traces preference storage and
2FA from scratch rather than pointing elsewhere.

- **Route**: `GET /profile` — inline closure, not a controller method —
  [`routes/web.php:85-93`](../../herbarium_digitisation/routes/web.php#L85), inside the single
  `auth` middleware group (opens [`routes/web.php:34`](../../herbarium_digitisation/routes/web.php#L34)).
  **Does pass server-side Inertia props**, unlike dashboard/species-distribution:
  `twoFactorEnabled`, `twoFactorConfirmed` (derived from `$user->two_factor_secret`/
  `two_factor_confirmed_at`), and `status` (one-shot flash message key, e.g. `profile-updated`,
  `2fa-enabled`).
- **Component**: [`resources/js/pages/user/profile.tsx`](../../herbarium_digitisation/resources/js/pages/user/profile.tsx)
  (1640 lines). The rest of the user (`name`, `email`, `locale`, `profile_photo_url`, `role`,
  `email_verified_at`) rides in on the standard Inertia-shared `auth.user` prop, not this
  route's own props.
- **Not to be confused with**: `/settings/profile` → `Settings\ProfileController` →
  [`resources/js/pages/settings/profile.tsx`](../../herbarium_digitisation/resources/js/pages/settings/profile.tsx)
  (150 lines) — an unmodified Laravel Breeze/Jetstream scaffold (name/email/delete-account
  only, no locale/theme code at all). Separate route, separate controller, out of scope here.

## Dataflow graph (text — arrows = calls/returns, indent = "feeds into")

```
[Page load]
  --> Inertia GET /profile (closure, routes/web.php:85)
  --> {twoFactorEnabled, twoFactorConfirmed, status}  <- own props
  --> auth.user (name, email, locale, profile_photo_url, role, email_verified_at)  <- shared Inertia prop, every page
  --> ProfilePage() renders; darkMode state seeded from document.documentElement's current 'dark' class (profile.tsx:745-747)
  --> useChangeLocale() reads the client-side locale store (see "Preference storage" below)

[User edits name/email/password/photo, clicks Save]
  --> post('/profile', {...})  (profile.tsx:861, Inertia form helper)
  --> UserProfileController::update()  [UserProfileController.php:14]
        |-- validates name/email/password/photo/locale
        |-- email uniqueness ignores own row (Rule::unique(...)->ignore($user->id))
        |-- password change requires current_password to match (Hash::check) -- wrong password -> 302 back with withErrors, reopens the password modal (profile.tsx:868-876)
        |-- photo: old photo deleted from Storage::disk('s3') before the new one is stored under profile-photos/   [SeaweedFS]
        |-- if request has a non-empty `locale`, ALSO writes $user->locale here (see below)
  --> $user->save()  [Postgres, users table]
  --> back()->with('status', 'profile-updated')
  --> onSuccess: resets password fields, alert('Profile Updated!')   <- native browser alert(), not a styled toast

[User clicks a language option in the "Preferred Language" control]
  --> changeLocale(next)  [components/language-switcher.tsx:52, via useChangeLocale()]
  --> updateLocale(next)  -- applies immediately: localStorage['locale'], a `locale` cookie, re-renders I18nProvider  (hooks/use-locale.tsx:78-82)
  --> axios.patch('/profile/locale', {locale: next})
  --> UserProfileController::updateLocale()  [UserProfileController.php:68]
        --> $user->locale = next; $user->save()   [Postgres, users.locale]
        --> 204 No Content
  --> router.reload({only: ['auth']})  -- re-fetches just the shared `auth` prop
  --> app.tsx's router.on('success') -> syncServerLocale(auth.user.locale)  (app.tsx:25-27)
        -- no-ops here since currentLocale already matches; exists for OTHER pages' navigations

[User clicks "Light"/"Dark" in the "Display Mode" control]
  --> handleThemeChange(isDark)  (profile.tsx:880-890)
  --> document.documentElement.classList.add/remove('dark')  -- styled-components ThemeProvider's MutationObserver (app.tsx:46-51) sees this and swaps lightTheme/darkTheme
  --> localStorage.setItem('appearance', 'dark'|'light')
  --> setDarkMode(isDark)  -- local React state only, drives this control's own active-pill styling
        -- does NOT call hooks/use-appearance.tsx's updateAppearance() -- no cookie write, no module-level
           currentAppearance update, no notify() to other useAppearance() consumers. See "Preference
           storage" below.

[User manages 2FA — TwoFactorSection, profile.tsx:552]
  --> Enable: POST /profile/two-factor (password.confirm middleware first)  --> TwoFactorProfileController::enable()  --> Fortify EnableTwoFactorAuthentication($user)  [Postgres: two_factor_secret, two_factor_recovery_codes]
  --> GET /profile/two-factor/qr  --> qrCode()  --> $user->twoFactorQrCodeSvg()/twoFactorQrCodeUrl()  (Fortify)
  --> Confirm: POST /profile/two-factor/confirm {code}  --> confirm()  --> Fortify ConfirmTwoFactorAuthentication  [Postgres: two_factor_confirmed_at]
  --> GET /profile/two-factor/recovery-codes  --> recoveryCodes()  --> $user->recoveryCodes()  (Fortify, decrypts two_factor_recovery_codes)
  --> Disable: DELETE /profile/two-factor  --> disable()  --> Fortify DisableTwoFactorAuthentication  [Postgres: nulls the 2FA columns]
  --> GET /profile/two-factor/password-confirmed (closure, routes/web.php:101) -- polled/checked before the above to see if `password.confirm`'s session grace period (session('auth.password_confirmed_at'), config('auth.password_timeout', 10800) = 3h) is still valid
```

## Section-by-section data sources

| Section                                      | Source                                                                 | Notes                                                                                                                                                  |
| --------------------------------------------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Name / email / password / profile photo form | `auth.user` (read) + `POST /profile` → `UserProfileController::update()` (write) | Photo is **SeaweedFS**, presigned 15-min URL via `User::profile_photo_url` accessor ([`User.php:39`](../../herbarium_digitisation/app/Models/User.php#L39)) — same pattern as every other presigned asset in this app |
| Email-verification badge                      | `auth.user.email_verified_at` (truthy check, profile.tsx:750)          | No fetch — derived client-side from the already-loaded user object                                                                                      |
| **Preferred Language control**          | Client store (`localStorage`+cookie) + `PATCH /profile/locale`         | **See deep-dive below** — the one genuine per-account, server-persisted preference on this page                                                       |
| **Display Mode (light/dark) control**   | `localStorage['appearance']` + a direct DOM class toggle                 | **See deep-dive below** — client-only, no server round-trip, and bypasses the shared `use-appearance` hook store                                      |
| Two-Factor Authentication section             | `twoFactorEnabled`/`twoFactorConfirmed` props + 5 Fortify-backed endpoints | Standard Laravel Fortify actions, not custom crypto — see dataflow graph                                                                                 |
| Service-status indicator (if rendered here)   | `useServiceStatus()` → `GET /api/service-status`                        | Shared chrome, not profile-specific — see `dashboard.md`'s note on this                                                                                   |
| Static labels/section headers                | `useTranslation()` i18n strings                                         | Static copy, keyed by whatever `locale` currently resolves to                                                                                            |

## Preference storage: locale and theme — the actual quirk

These two controls sit side-by-side under the same "Preferences"/"Appearance" card
(`profile.tsx:1463-1522`, itself labelled with a comment admitting the whole card is
"language, appearance, service status — nothing profile-related",
[`profile.tsx:168`](../../herbarium_digitisation/resources/js/pages/user/profile.tsx#L168)) —
but they persist through **two completely different, non-overlapping mechanisms**:

**Locale — server-authoritative, three storage layers that are kept in sync on purpose:**
1. `users.locale` column (`varchar(5)`, default `'en'`, added by
   [`2026_09_09_000000_add_locale_to_users_table.php`](../../herbarium_digitisation/database/migrations/2026_09_09_000000_add_locale_to_users_table.php)) —
   written by both `UserProfileController::update()` (if `locale` is in the main form submit)
   and `UserProfileController::updateLocale()` (the dedicated PATCH).
2. A `locale` cookie, written client-side by [`hooks/use-locale.tsx:39-43`](../../herbarium_digitisation/resources/js/hooks/use-locale.tsx#L39) —
   read server-side by [`SetLocale` middleware](../../herbarium_digitisation/app/Http/Middleware/SetLocale.php#L23):
   `$request->user()?->locale ?? $request->cookie('locale')`. **The DB column always wins for
   a logged-in request** — the cookie is a guest-only fallback, by design (the middleware's own
   docblock says so).
3. `localStorage['locale']` — client bootstrap cache, overridden by the DB value on every full
   page load (`initializeLocale()`, [`use-locale.tsx:50-55`](../../herbarium_digitisation/resources/js/hooks/use-locale.tsx#L50))
   and resynced on every Inertia SPA navigation (`syncServerLocale()`, called from
   [`app.tsx:25-27`](../../herbarium_digitisation/resources/js/app.tsx#L25) on every `router.on('success')`).

   This is a deliberately-engineered "DB wins, always" design — not a bug — confirmed by the
   docblocks on both `initializeLocale` and `syncServerLocale`. The one real race: `changeLocale()`
   updates the client store optimistically *before* the `PATCH` resolves
   ([`language-switcher.tsx:56-67`](../../herbarium_digitisation/resources/js/components/language-switcher.tsx#L56)); if
   the PATCH fails, it rolls back by calling `updateLocale(previous)` — but a guest (no `auth.user`)
   never attempts the PATCH at all and just keeps the optimistic client value, by design.

**Theme/dark-mode — client-only, no DB column, no account sync across devices at all**, and
on this specific page, **not even going through the app's own theme store**:
- The canonical mechanism ([`hooks/use-appearance.tsx`](../../herbarium_digitisation/resources/js/hooks/use-appearance.tsx))
  is `localStorage['appearance']` + an `appearance` cookie (for SSR before hydration) + a
  module-level `currentAppearance` singleton that other components subscribe to via
  `useAppearance()` (e.g. [`appearance-tabs.tsx`](../../herbarium_digitisation/resources/js/components/appearance-tabs.tsx),
  and — notably — [`two-factor-setup-modal.tsx:65`](../../herbarium_digitisation/resources/js/components/two-factor-setup-modal.tsx#L65),
  which is rendered from *this very page's* `TwoFactorSection`).
- But this page's own "Display Mode" toggle, `handleThemeChange()`
  ([`profile.tsx:880-890`](../../herbarium_digitisation/resources/js/pages/user/profile.tsx#L880)),
  **writes `localStorage` directly and flips the DOM class directly** — it never calls
  `updateAppearance()`. That means:
  - The `appearance` **cookie is never updated** from this control (only `localStorage` is),
    so a subsequent SSR-before-hydration paint (anything that reads the cookie server-side,
    if that exists elsewhere) can disagree with what the user just picked.
  - The shared `currentAppearance` singleton and its `notify()` never fire, so the
    two-factor QR modal's `resolvedAppearance` (read via `useAppearance()`) **stays stale**
    until the next full page load re-runs `initializeTheme()` — toggling dark mode here and
    then opening the 2FA setup modal in the same session can render the modal in the
    *previous* theme.
  - There is **no backend involvement whatsoever** for theme — it's purely per-browser,
    unlike locale, despite the two controls looking identical and living in the same card.

## Failure cases (verified, not hypothetical)

1. **Wrong current password on a password change → 302 back with a field error, no 500.**
   `UserProfileController::update()` ([`UserProfileController.php:38-42`](../../herbarium_digitisation/app/Http/Controllers/UserProfileController.php#L38))
   checks `Hash::check($request->current_password, $user->password)` and returns
   `back()->withErrors(...)`; the frontend's `onError` handler re-opens the password modal
   (`profile.tsx:868-876`). Confirmed from code, not reproduced live.
2. **New password same as current → rejected with a specific error**, same method
   ([`UserProfileController.php:43-47`](../../herbarium_digitisation/app/Http/Controllers/UserProfileController.php#L43)) — `Hash::check($request->password, $user->password)`.
3. **A locale PATCH failure leaves the UI on the just-picked language but the account
   reverted.** If `axios.patch('/profile/locale', ...)` throws (network error, validation
   failure, etc.), `language-switcher.tsx`'s catch block calls `updateLocale(previous)` to roll
   the client back — but only `console.error`s otherwise, no visible toast
   ([`language-switcher.tsx:65-67`](../../herbarium_digitisation/resources/js/components/language-switcher.tsx#L65)). Reasoned from code, not reproduced live.
4. **Dark-mode toggle on this page can desync the 2FA QR modal's theme within the same
   session**, as detailed above — reasoned from code (traced `handleThemeChange` vs.
   `useAppearance`'s subscriber list), not reproduced live with a screenshot.
5. **`password.confirm` middleware gate on 2FA enable.** `POST /profile/two-factor` requires
   a recently-confirmed password (`routes/web.php:94-96`); if the grace window
   (`config('auth.password_timeout', 10800)`, 3h) has lapsed, Laravel's standard
   `password.confirm` middleware redirects to re-confirm before `enable()` ever runs — not a
   custom check in this controller, standard framework behaviour, not re-verified by reading
   Laravel's own middleware source for this doc.

## Shared chrome

Same `<AppSidebar />`/service-status pattern as every other page — not re-traced here, see
[`dashboard.md`](dashboard.md).

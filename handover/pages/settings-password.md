# Page audit: Settings — Password (`/settings/password`)

Same format as [`dashboard.md`](dashboard.md). Part of the `/settings/*` sub-series —
see [`settings-profile.md`](settings-profile.md) for the series' shared context (this
whole area is a Fortify/Breeze scaffold not linked from the app's main nav).

- **Route**: `GET settings/password` → `PasswordController::edit()` —
  [`routes/settings.php:18`](../../herbarium_digitisation/routes/settings.php#L18),
  `auth`+`verified` group. `PUT settings/password` → `update()` —
  [`routes/settings.php:20-22`](../../herbarium_digitisation/routes/settings.php#L20),
  same group, plus `throttle:6,1` (6 attempts/minute).
- **Component**: [`resources/js/pages/settings/password.tsx`](../../herbarium_digitisation/resources/js/pages/settings/password.tsx)
  — zero Inertia props; a bare form.
- **Controller**: [`app/Http/Controllers/Settings/PasswordController.php`](../../herbarium_digitisation/app/Http/Controllers/Settings/PasswordController.php)
  — 32 lines total, the smallest controller in this series.

## Dataflow graph (text — arrows = calls/returns, indent = "feeds into")

```
[Page load]
  --> GET /settings/password
  --> PasswordController::edit()  [line 16] -- no props at all
  --> <Form> renders empty current/new/confirm fields

[Save password]
  --> PUT /settings/password  (throttled 6/min per route, not per-field)
  --> PasswordController::update()  [line 24]
  --> PasswordUpdateRequest -> rules()  [Requests/Settings/PasswordUpdateRequest.php:18]
        |-- current_password: currentPasswordRules()  [Concerns/PasswordValidationRules trait, not read in depth]
        |-- password: passwordRules()  [same trait]
  --> $user->update(['password' => $request->password])  [Postgres, users table -- hashed via a cast/mutator, not re-verified here]
  --> back()  -- same-page redirect, "Saved" transition shown via `recentlySuccessful`
```

## Section-by-section data sources

| Section | Source | Notes |
| --- | --- | --- |
| Current/New/Confirm password fields | Static form, no defaults | Nothing pre-filled, by design |
| Validation errors | `PasswordUpdateRequest` (server) | Client has no pre-submit validation beyond HTML `type="password"` — a blank submit round-trips to the server before erroring |
| "Saved" transition | `recentlySuccessful` from Inertia's `<Form>` render-prop | Client-only UI state, not a separate fetch |

## Failure cases (verified, not hypothetical)

1. **Throttled at the route, not the field.** `throttle:6,1` limits by IP+route, not
   by user — after 6 attempts in a minute (including legitimate retries after a typo),
   the 7th returns Laravel's standard `429 Too Many Requests` with a `Retry-After`
   header. The form has no special handling for a 429 beyond whatever the generic
   Inertia error-bag path does with a non-422 response — not traced further here, but
   worth confirming live if this page is ever actually used.
2. **This page edits the same `users.password` column `/profile`'s form also writes
   to** (see [`profile.md`](profile.md) and
   [`UserProfileController::update()`](../../herbarium_digitisation/app/Http/Controllers/UserProfileController.php#L37-L49),
   which has its own inline current-password check and a same-password rejection rule
   that this page's `PasswordValidationRules` trait path does not obviously duplicate
   — not fully compared field-for-field here, since `PasswordValidationRules`' own
   rule bodies weren't opened for this audit; flagged as a cross-check worth doing if
   this page is ever wired into the main nav).

## Shared chrome

Same `<AppSidebar />`/`<AppFooter />` as every other page — see
[`settings-profile.md`](settings-profile.md)'s "Shared chrome" note (applies
identically here via the same `AppLayout` wrapper).

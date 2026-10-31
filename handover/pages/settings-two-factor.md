# Page audit: Settings — Two-Factor Authentication (`/settings/two-factor`)

Same format as [`dashboard.md`](dashboard.md). Part of the `/settings/*` sub-series —
see [`settings-profile.md`](settings-profile.md) for shared context. Companion:
[`MODULE_ARCHITECTURE/LARAVEL_APP.md`](../MODULE_ARCHITECTURE/LARAVEL_APP.md)'s Fortify
auth section.

**This is the second of two independent 2FA UIs in the app** — the other is the
2FA setup modal embedded in the app's own `/profile` page (see
[`profile.md`](profile.md)). Both ultimately call the *same* `laravel/fortify`
action classes against the *same* `two_factor_secret`/`two_factor_confirmed_at`
columns (via the `TwoFactorAuthenticatable` trait on `User` —
[`app/Models/User.php:10,14`](../../herbarium_digitisation/app/Models/User.php#L10)),
so there's no data-consistency risk between them — just two separate route groups and
two separate frontends for the same feature. See the deep-dive below.

- **Route**: `GET settings/two-factor` → `TwoFactorAuthenticationController::show()` —
  [`routes/settings.php:26-27`](../../herbarium_digitisation/routes/settings.php#L26),
  `auth`+`verified` group, plus a conditional `password.confirm` middleware applied
  only to `show` when Fortify's `confirmPassword` option is on
  ([`TwoFactorAuthenticationController.php:18-23`](../../herbarium_digitisation/app/Http/Controllers/Settings/TwoFactorAuthenticationController.php#L18)
  — it is on, per [`config/fortify.php:152`](../../herbarium_digitisation/config/fortify.php#L152)).
- **Component**: [`resources/js/pages/settings/two-factor.tsx`](../../herbarium_digitisation/resources/js/pages/settings/two-factor.tsx)
  — props `twoFactorEnabled`/`requiresConfirmation`; setup/QR/recovery-code state lives
  in [`hooks/use-two-factor-auth.ts`](../../herbarium_digitisation/resources/js/hooks/use-two-factor-auth.ts).
- **Backend**: none of this page's calls hit `TwoFactorAuthenticationController` again
  — they go straight to **Fortify's own auto-registered 2FA endpoints**
  (`vendor/laravel/fortify`, registered because `Features::twoFactorAuthentication()`
  is enabled — [`config/fortify.php:150`](../../herbarium_digitisation/config/fortify.php#L150)):
  `POST/DELETE /user/two-factor-authentication` (enable/disable),
  `POST /user/confirmed-two-factor-authentication` (confirm),
  `GET /user/two-factor-qr-code`, `GET /user/two-factor-secret-key`,
  `GET/POST /user/two-factor-recovery-codes`.

## Dataflow graph (text — arrows = calls/returns, indent = "feeds into")

```
[Page load]
  --> GET /settings/two-factor  (password.confirm-gated)
  --> TwoFactorAuthenticationController::show()  [line 28] -- ensureStateIsValid() (Fortify's own guard)
  --> Inertia props {twoFactorEnabled, requiresConfirmation}
  --> renders Enabled or Disabled branch

[Disabled -> "Enable 2FA"]
  --> POST /user/two-factor-authentication  (Fortify's EnableTwoFactorAuthentication action)
  --> on success: setShowSetupModal(true)
  --> <TwoFactorSetupModal> opens -> fetchSetupData()  [use-two-factor-auth.ts:87]
        |-- GET /user/two-factor-qr-code    --> {svg}         --> qrCodeSvg
        |-- GET /user/two-factor-secret-key --> {secretKey}   --> manualSetupKey
  --> user scans QR / enters key in their TOTP app, types the 6-digit code
  --> POST /user/confirmed-two-factor-authentication {code}  (Fortify's ConfirmTwoFactorAuthentication action)
  --> twoFactorEnabled becomes true on next page load (no optimistic local flip -- full Inertia nav on Form success is implicit, not traced further)

[Enabled -> view recovery codes]
  --> <TwoFactorRecoveryCodes> "show codes" trigger
  --> fetchRecoveryCodes()  --> GET /user/two-factor-recovery-codes  --> string[]  --> recoveryCodesList

[Enabled -> "Disable 2FA"]
  --> POST /user/two-factor-authentication with _method=DELETE  (Fortify's DisableTwoFactorAuthentication action)
  --> clears two_factor_secret/two_factor_confirmed_at/two_factor_recovery_codes columns  [Postgres, users table -- Fortify-internal, not re-derived here]
```

## Section-by-section data sources

| Section | Source | Notes |
| --- | --- | --- |
| Enabled/Disabled badge | `twoFactorEnabled` Inertia prop (server, from `hasEnabledTwoFactorAuthentication()`) | Only refreshed on a full page load/redirect, not live-updated client-side |
| QR code + manual setup key | `useTwoFactorAuth()` hook, two parallel `fetch()`s | See graph — this is a **third** way the app exposes the same QR/key data, alongside `/profile`'s own `TwoFactorProfileController::qrCode()` (see `profile.md`) |
| Recovery codes list | Same hook, `GET /user/two-factor-recovery-codes` | Lazily fetched only when the user clicks to reveal them |
| Setup modal (`TwoFactorSetupModal`) | Same hook's state, passed as props | Not opened by default — only after a successful "Enable" |

## Deep-dive: the same feature, two route groups, one backend

| | This page (`/settings/two-factor`) | `/profile`'s modal (see `profile.md`) |
| --- | --- | --- |
| Enable | `POST /user/two-factor-authentication` (Fortify's own route) | `POST /profile/two-factor` → `TwoFactorProfileController::enable()` ([line 13](../../herbarium_digitisation/app/Http/Controllers/TwoFactorProfileController.php#L13)) |
| Confirm | `POST /user/confirmed-two-factor-authentication` | `POST /profile/two-factor/confirm` → `TwoFactorProfileController::confirm()` |
| Disable | `DELETE /user/two-factor-authentication` | `DELETE /profile/two-factor` → `TwoFactorProfileController::disable()` |
| QR/key | `GET /user/two-factor-qr-code` + `/user/two-factor-secret-key` (two calls, raw Fortify) | `GET /profile/two-factor/qr` → one call returning both `svg` and `url` ([line 32-38](../../herbarium_digitisation/app/Http/Controllers/TwoFactorProfileController.php#L32)) |
| Underlying action | Fortify's controller calls the action classes directly | `TwoFactorProfileController` **also** calls the exact same Fortify action classes (`EnableTwoFactorAuthentication`, `ConfirmTwoFactorAuthentication`, `DisableTwoFactorAuthentication` — imported at [lines 6-9](../../herbarium_digitisation/app/Http/Controllers/TwoFactorProfileController.php#L6)) |

So this isn't two competing implementations — it's one backend (Fortify's actions)
wrapped by two independent controllers/route groups, driving two independent frontend
components. Functionally safe (whichever page you enable/disable from, the result is
consistent), but it means a change to one flow's behavior (e.g. adding a toast, a
redirect, extra validation) has to be remembered and duplicated in the other if
parity is wanted — nothing enforces that today.

## Failure cases (verified, not hypothetical)

1. **`password.confirm` gate can bounce a stale session.** `show()` is gated by
   `password.confirm` when `confirmPassword` is enabled (it is). If the user's
   password-confirmation timestamp has expired, Fortify's middleware redirects to its
   password-confirmation flow before this page ever renders — reasoned from Fortify's
   standard middleware behaviour, not reproduced live in this audit.
2. **No client-side state sync between the two 2FA UIs.** If a user opens `/profile`'s
   2FA modal and this page in two tabs, enabling/disabling in one tab leaves the other
   tab's `twoFactorEnabled` prop stale until it's reloaded — both are server-rendered
   props, not any kind of live subscription. Reasoned from code (no websocket/poll tied
   to this prop), not reproduced live.

## Shared chrome

Same `<AppSidebar />`/`<AppFooter />` as every other page — see
[`settings-profile.md`](settings-profile.md)'s "Shared chrome" note.

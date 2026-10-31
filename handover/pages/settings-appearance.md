# Page audit: Settings — Appearance (`/settings/appearance`)

Same format as [`dashboard.md`](dashboard.md). Part of the `/settings/*` sub-series —
see [`settings-profile.md`](settings-profile.md) for shared context. This is the
**canonical** theme-toggle UI for the `use-appearance` store that
[`profile.md`](profile.md) found the app's own `/profile` page bypassing — read that
file's "Preference storage" deep-dive for the bug; this file just documents the
correct reference implementation.

- **Route**: `Route::inertia('settings/appearance', 'settings/appearance')` —
  [`routes/settings.php:24`](../../herbarium_digitisation/routes/settings.php#L24),
  `auth`+`verified` group. No controller, zero props.
- **Component**: [`resources/js/pages/settings/appearance.tsx`](../../herbarium_digitisation/resources/js/pages/settings/appearance.tsx)
  — 35 lines, just renders `<AppearanceTabs />`.

## Dataflow graph (text — arrows = calls/returns, indent = "feeds into")

```
[Page load]
  --> GET /settings/appearance  -- static Inertia render, no data fetch at all
  --> AppearanceToggleTab component  [components/appearance-tabs.tsx:8]
  --> useAppearance()  [hooks/use-appearance.tsx:77] -- reads `currentAppearance` module-level var via useSyncExternalStore
  --> three buttons: Light / Dark / System

[Click a theme button]
  --> updateAppearance(mode)  [hooks/use-appearance.tsx:89]
  --> currentAppearance = mode  (in-memory, module-scoped)
  --> localStorage.setItem('appearance', mode)
  --> setCookie('appearance', mode, 365 days)   -- for SSR-before-hydration theme resolution
  --> applyTheme(mode)  -- toggles `document.documentElement`'s `dark` class + `colorScheme` style
  --> notify()  -- fires every subscribed listener (useSyncExternalStore subscribers across the whole app, e.g. any other mounted component reading useAppearance())
```

**No backend call at all.** Theme is purely client-side state — `localStorage` +
cookie + a module-level singleton (`listeners`/`currentAppearance` in
[`use-appearance.tsx`](../../herbarium_digitisation/resources/js/hooks/use-appearance.tsx)),
never written to or read from the `users` table. Confirms what
[`profile.md`](profile.md) found from the other direction.

## Section-by-section data sources

| Section | Source | Notes |
| --- | --- | --- |
| Light/Dark/System tabs | `useAppearance()` hook state | No fetch, no props — see graph above |
| Active-tab highlight | `appearance === value` client comparison | Pure CSS class toggle |

## Failure cases (verified, not hypothetical)

1. **No cross-device sync.** Since the preference lives only in this browser's
   `localStorage`/cookie, switching devices or clearing site data resets to `system`
   — there is no server-side fallback or restore, by design (confirmed from code, not
   a bug, but worth stating since it contrasts with the DB-backed `locale` preference
   on `/profile`).
2. **`notify()` only reaches *mounted* subscribers.** A component that reads
   `useAppearance()` but isn't currently mounted when `updateAppearance()` fires
   simply re-reads the module-level `currentAppearance` var next time it mounts — not
   a bug, just worth noting as the mechanism that the `/profile` page's bypass (see
   `profile.md`) sidesteps entirely by not calling `notify()` at all.

## Shared chrome

Same `<AppSidebar />`/`<AppFooter />` as every other page — see
[`settings-profile.md`](settings-profile.md)'s "Shared chrome" note.

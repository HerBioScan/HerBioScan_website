# Page audit: Admin — User Management (`/admin/admin_dashboard`)

Same format as [`dashboard.md`](dashboard.md). Covers **both** "access requests"
(approve/decline pending self-registrations) and the "user list" (search, edit link)
as **one page** — there is only one route/component; pending and active/inactive
users are the same table, just sorted pending-first, not a separate tab or section.
Companion: [`MODULE_ARCHITECTURE/LARAVEL_APP.md:188`](../MODULE_ARCHITECTURE/LARAVEL_APP.md#L188)
(`users` table's `role`/`status`/two-factor/`locale` columns). `GET /admin/users/create`
and `GET /admin/users/{user}/edit` (`create_user.tsx`/`edit_user.tsx`) are separate
routes this page only links out to — out of scope here.

- **Route**: `GET /admin/admin_dashboard` → `AdminAccountController::index()` —
  [`routes/web.php:133-135`](../../herbarium_digitisation/routes/web.php#L133),
  middleware `['auth', 'is_admin']`. `is_admin` is a bootstrap-registered alias for
  [`EnsureUserIsAdmin`](../../herbarium_digitisation/app/Http/Middleware/EnsureUserIsAdmin.php)
  — [`bootstrap/app.php:52`](../../herbarium_digitisation/bootstrap/app.php#L52) —
  which redirects to `dashboard` (not a 403) if `$user->role !== 'admin'`
  ([line 13](../../herbarium_digitisation/app/Http/Middleware/EnsureUserIsAdmin.php#L13)).
- **Component**: [`resources/js/pages/admin/admin_dashboard.tsx`](../../herbarium_digitisation/resources/js/pages/admin/admin_dashboard.tsx)
  — 419 lines. Props-only, no client fetch on load.
- **Controller**: [`app/Http/Controllers/AdminAccountController.php`](../../herbarium_digitisation/app/Http/Controllers/AdminAccountController.php)
  — `index()`/`approve()`/`decline()` are in scope here; `create()`/`store()`/`edit()`/`update()`
  belong to the linked-out pages.

## Dataflow graph (text — arrows = calls/returns, indent = "feeds into")

```
[Page load]
  --> GET /admin/admin_dashboard
  --> AdminAccountController::index()  [line 26]
  --> User::query()->orderByRaw("status='pending' first")->orderBy('name')->get(...)  [Postgres]
        -- ALL users loaded, no pagination (see Failure #1)
  --> DB::table('sessions')->where(last_activity >= now-5min)->distinct('user_id')->count()  [Postgres, "activeSessions" stat]
  --> Inertia props {totalUsers, activeSessions, pendingCount, users[]}
  --> StatsGrid (3 cards) + UserTable, pending-status rows sorted first

[Approve a pending request]
  --> onClick -- NO confirm() dialog, fires immediately
  --> POST /admin/users/{id}/approve
  --> AdminAccountController::approve()  [line 59] -- abort_unless(status==='pending', 422)
  --> $user->update(['status'=>'active', 'email_verified_at'=>now()])  [Postgres]
  --> $user->notify(AccountApproved(Password::createToken($user)))  -- emails a set-password link
  --> back()  -- full Inertia reload, re-fetches the whole list

[Decline a pending request]
  --> onClick -- confirm(t('admin.confirmDecline', {email}))  <- DOES block on a native confirm, unlike approve
  --> DELETE /admin/users/{id}/decline
  --> AdminAccountController::decline()  [line 76] -- abort_unless(status==='pending', 422)
  --> Notification::route('mail', $user->email)->notify(AccountRequestDeclined())  -- sent BEFORE delete, since the row won't exist to read the email from afterward
  --> $user->delete()  [Postgres -- hard delete, no soft-delete trait]
  --> back()

[Search box]
  --> setSearch(value) -- client-side only, filters the already-loaded `users` prop by name/email substring, no request
```

## Section-by-section data sources

| Section | Source | Notes |
| --- | --- | --- |
| Stats cards (Total users / Active sessions / Pending requests) | `index()`'s three counts | "Active sessions" is a 5-minute-window snapshot (`sessions` table `last_activity`), not a live/real-time count — re-derived fresh only on full page load |
| User table (incl. pending rows, sorted first) | Same `users` prop from `index()` | No pagination — every user row ships on every load (see Failure #1) |
| Search box | Client-side `Array.filter` on `users` | No server round-trip; matches name or email substring, case-insensitive |
| Approve / Decline icons (pending rows only) | Inline actions on this page, see graph | Only shown when `status === 'pending'` |
| Edit icon (non-pending rows) | `<Link href="/admin/users/{id}/edit">` | Navigates to `edit_user.tsx` — out of scope |
| "Add new user" button | `<Link href="/admin/users/create">` | Navigates to `create_user.tsx` — out of scope |
| Mail / Delete icons on active rows | **Dead — commented out in JSX** | See deep-dive below |
| "Send message" modal | Fully built (`selectedUser`/`message` state, `handleSendMessage`) | **Unreachable** — its only trigger (the Mail icon) is commented out, see deep-dive |

## Deep-dive: where "pending" actually comes from, and two dead features

**Pending status isn't created by this app's Fortify registration action.** Fortify's
own `CreateNewUser` action
([`app/Actions/Fortify/CreateNewUser.php:27`](../../herbarium_digitisation/app/Actions/Fortify/CreateNewUser.php#L27))
creates a user with no explicit `status`, which would default to `'active'` per the
migration
([`database/migrations/2026_07_07_000000_add_role_and_status_to_users_table.php:16`](../../herbarium_digitisation/database/migrations/2026_07_07_000000_add_role_and_status_to_users_table.php#L16)).
The actual live registration path is a separate, custom controller —
`AuthController::register()`
([`app/Http/Controllers/AuthController.php:23-43`](../../herbarium_digitisation/app/Http/Controllers/AuthController.php#L23)),
wired at `POST /register`
([`routes/web.php:179`](../../herbarium_digitisation/routes/web.php#L179)) — which
collects **only an email** (no name/password form fields), derives a placeholder name
from the email's local part, sets a random unguessable password, `role: 'junior_botanist'`,
and explicitly `status: 'pending'`. That's what populates this page's queue. Login
itself is also handled by this same custom `AuthController::login()`
([line 45](../../herbarium_digitisation/app/Http/Controllers/AuthController.php#L45)),
which blocks `pending`/`inactive` users with a specific error message before calling
`Auth::login()`; `EnsureUserIsActive` middleware
([`app/Http/Middleware/EnsureUserIsActive.php:16`](../../herbarium_digitisation/app/Http/Middleware/EnsureUserIsActive.php#L16))
is the belt-and-suspenders version — it force-logs-out and redirects if a user's
status changes to `inactive`/`pending` *mid-session* (e.g. an admin deactivates them
while they're logged in). Not re-traced further here since this is this page's
upstream context, not this page itself.

**Two dead UI affordances on this page.** The "message" (`Mail` icon) and "delete"
(`Trash2` icon) buttons for non-pending rows are commented out in JSX
([`admin_dashboard.tsx:363-365` and `:369`](../../herbarium_digitisation/resources/js/pages/admin/admin_dashboard.tsx#L363)),
but the "Send message" modal they would have opened is still fully built and wired —
`selectedUser`/`message`/`isSending` state, a modal, and `handleSendMessage()`
([line 237](../../herbarium_digitisation/resources/js/pages/admin/admin_dashboard.tsx#L237))
posting to `POST /admin/users/message`. That route **does not exist anywhere in
`routes/web.php`** — even if the trigger were uncommented, submitting the form would
404. Today it's simply unreachable dead code, not a live bug.

## Failure cases (verified, not hypothetical)

1. **No pagination on the user list.** `index()` calls `->get(...)` with no `paginate()`/`limit()`
   ([line 32](../../herbarium_digitisation/app/Http/Controllers/AdminAccountController.php#L32))
   — every user row, every load. Harmless at current scale, but there's no ceiling;
   reasoned from code, not load-tested.
2. **Approve has no confirmation step**, unlike decline. Clicking the check icon
   immediately flips status to `active`, sets `email_verified_at`, and sends an email
   — a misclick approves a request with no undo path from this UI (an admin would
   have to go set the user back to `inactive` via `edit_user.tsx`, out of scope here).
   Verified from code (no `confirm()` call on that path), not necessarily a bug —
   plausibly intentional low-friction design for the expected-success case — but worth
   flagging as asymmetric with decline's explicit confirm.
3. **An active/inactive user can't be deleted or messaged from this page at all**,
   only edited — the only functioning destructive action is declining a *pending*
   request. Reasoned from the commented-out JSX above, not reproduced live (nothing to
   reproduce — the buttons don't render).

## Shared chrome

Same `<AppSidebar />`/`<AppFooter />` as every other page — see
[`dashboard.md`](dashboard.md). Rendered directly in this component (not via
`AppLayout`, unlike the `/settings/*` series — see
[`settings-profile.md`](settings-profile.md) for that contrast), same components
either way.

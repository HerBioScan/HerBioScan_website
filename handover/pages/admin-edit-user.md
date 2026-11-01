# Page audit: Admin — Edit User (`/admin/users/{user}/edit`)

Same format as [`dashboard.md`](dashboard.md). A linked-out flow from
[`admin-dashboard.md`](admin-dashboard.md)'s "Edit" button (shown on every non-pending
row); see that file for how `is_admin` is enforced and the `users.role`/`status`
columns' origin. Sibling create flow: [`admin-create-user.md`](admin-create-user.md)
— contrasted below rather than re-derived.

- **Route**: `GET /admin/users/{user}/edit` → `AdminAccountController::edit()` —
  [`routes/web.php:137-139`](../../herbarium_digitisation/routes/web.php#L137),
  middleware `['auth', 'is_admin']`. `PUT /admin/users/{user}` → `update()` —
  [`routes/web.php:141-143`](../../herbarium_digitisation/routes/web.php#L141), same
  middleware.
- **Component**: [`resources/js/pages/admin/edit_user.tsx`](../../herbarium_digitisation/resources/js/pages/admin/edit_user.tsx)
  — 510 lines, mostly styled-components for the avatar/summary-card layout; the actual
  form logic is a plain Inertia `useForm`. Props-only on load, no client fetch.
- **Controller**: [`app/Http/Controllers/AdminAccountController.php`](../../herbarium_digitisation/app/Http/Controllers/AdminAccountController.php)
  — `edit()` ([line 124](../../herbarium_digitisation/app/Http/Controllers/AdminAccountController.php#L124))
  / `update()` ([line 142](../../herbarium_digitisation/app/Http/Controllers/AdminAccountController.php#L142)).

## Dataflow graph (text — arrows = calls/returns, indent = "feeds into")

```
[Page load]
  --> GET /admin/users/{user}/edit
  --> AdminAccountController::edit()  [line 124]
  --> Inertia props {user: {id,name,email,role,status,createdAt,profilePhotoUrl}}  [Postgres, `users` row]
  --> useForm() seeded from props -- email field rendered `disabled`  [edit_user.tsx:433-439]  <- not editable from here at all, by design (not sent in the PUT body either)

[Change avatar photo]
  --> local File + URL.createObjectURL() preview only  -- no upload yet, held in form state

[Submit "Save changes"]
  --> PUT /admin/users/{id}  (multipart -- photo may be attached)
  --> AdminAccountController::update()  [line 142]
  --> validate: name required, role in[admin,junior_botanist,senior_botanist], status in[active,inactive], photo nullable image, remove_photo nullable bool
        -- NO self-edit guard -- an admin can submit this form against their own user_id, see deep-dive
  --> $user->fill(['name','role','status'])
  --> if photo: delete old `profile_photo` key on SeaweedFS, store new one  [SeaweedFS, `profile-photos/` prefix]
        |-- elseif remove_photo: delete old key, set null
  --> $user->save()  [Postgres]
  --> redirect(route('admin_dashboard'))  with status=user-updated
        -- this redirect is itself a GET to a page behind `is_admin`/`EnsureUserIsActive` -- see deep-dive for what happens when the edited user IS the current admin
```

## Section-by-section data sources

| Section | Source | Notes |
| --- | --- | --- |
| Avatar / summary card (name, email, role, status badge, created date) | `user` Inertia prop, live-reflects unsaved form `data` for name/role/status | Photo preview uses a local blob URL until actually submitted |
| Name field | Editable, `name` required on submit | |
| Email field | **Read-only** (`disabled` input, not included in `update()`'s validation or `$user->fill()`) | Changing a user's email is not possible from this page at all — contrast with `/profile`'s/`/settings/profile`'s self-service email edit ([`profile.md`](profile.md)) |
| Role select (`junior_botanist`/`senior_botanist`/`admin`) | Editable `<Select>` | See deep-dive — no self-demotion guard |
| Status select (`active`/`inactive` only — no `pending` option) | Editable `<Select>` | This page cannot be used to approve a pending request; that's exclusively `admin-dashboard.md`'s approve action. It's the only way to deactivate an already-active user, though |
| Password | **Not present on this page at all** | No "reset password" / "send reset link" action here — contrast with `admin-create-user.md`'s invitation email on creation. An existing user's forgotten password has no admin-initiated recovery path from this page |
| Two-factor authentication | **Not present on this page at all** | No admin-side "disable this user's 2FA" recovery option, unlike the self-service paths in `profile.md`/`settings-two-factor.md` |
| "Save changes" / "Cancel" | Plain submit / `<Link>` back to `admin-dashboard.md` | **No confirmation dialog** on submit, regardless of how consequential the change (e.g. self-demotion, self-deactivation) |

## Deep-dive: no self-edit guard — an admin can lock themselves out

`update()` ([line 142](../../herbarium_digitisation/app/Http/Controllers/AdminAccountController.php#L142))
performs no check comparing the edited `$user` to `$request->user()`. Nothing stops an
admin from opening their own row's edit page and changing their own `role` or
`status`. Two distinct, confirmed-from-code lockout paths follow from this, both
traced through the actual global middleware registration rather than assumed:

- **`EnsureUserIsActive` is appended to the global `web` middleware group**
  ([`bootstrap/app.php:43-49`](../../herbarium_digitisation/bootstrap/app.php#L43)) —
  it runs on *every* request, not just specific routes. If an admin sets their own
  `status` to `inactive` and saves, the `PUT` request itself still succeeds (the
  middleware checks the user's status as loaded at the *start* of that request, before
  `update()` writes the new value) and redirects to `admin_dashboard`. But the
  browser's follow-up `GET /admin/admin_dashboard` request re-enters the same
  middleware with the now-`inactive` status loaded fresh from the DB, which force-logs
  them out (`Auth::guard('web')->logout()`, session invalidated —
  [`EnsureUserIsActive.php:16-19`](../../herbarium_digitisation/app/Http/Middleware/EnsureUserIsActive.php#L16))
  and redirects to `/login` with "Your account has been deactivated. Please contact an
  administrator." — which is unhelpful if they were the only admin.
- **Self-demotion (`admin` → `junior_botanist`/`senior_botanist`) is a softer lockout.** The same
  redirect-to-`admin_dashboard` response is itself gated by `is_admin`
  ([`EnsureUserIsAdmin.php:13-15`](../../herbarium_digitisation/app/Http/Middleware/EnsureUserIsAdmin.php#L13)),
  which silently redirects (not a 403/error) to the ordinary `dashboard` route for
  anyone whose `role !== 'admin'`. The demoted admin stays logged in and active, but
  is bounced to the normal user dashboard with no explanation and no way back short of
  another admin re-promoting them.

Both are reasoned from the actual registered middleware stack and route definitions,
not reproduced live in this audit — but the chain is unambiguous: nothing in
`update()`, `EnsureUserIsActive`, or `EnsureUserIsAdmin` special-cases "the acting
admin is editing themselves."

## Failure cases (verified, not hypothetical)

1. **Self-deactivation force-logs the admin out on their very next request** — see
   deep-dive. Reasoned from the global middleware registration and
   `EnsureUserIsActive`'s body, not reproduced live.
2. **Self-demotion silently strips admin access with no confirmation and no undo UI**
   — see deep-dive. Same basis.
3. **No destructive-action confirmation of any kind on this form.** Unlike
   `admin-dashboard.md`'s decline button (which calls a native `confirm()`), submitting
   this form — including a role/status change — fires immediately on click with no
   "are you sure."
4. **An admin cannot resolve a user's forgotten password or lost 2FA device from
   here.** Both capabilities are simply absent from this page's form and from
   `update()`'s validated fields — reasoned from the complete absence of any
   password/2FA-related field or controller logic, not a runtime error.

## Shared chrome

Same `<AppSidebar />`/`<AppFooter />` as every other page — see
[`dashboard.md`](dashboard.md). Rendered directly in this component (same pattern as
`admin-dashboard.md`, not via `AppLayout`).

# ADR 0018 — Two-factor required per role, and data retention

- Status: accepted
- Date: 2026-10-03

## Context

Two-factor authentication (ADR 0009) was optional for every account; the runbook could
only recommend it for admins and doctors. The audit log and the trash grew without bound,
and the only way to remove trashed records was an admin purging them one by one.

## Decision

### Required two-factor

- `REQUIRE_2FA_ROLES` lists the roles that must use it (empty by default; recommended
  `admin,doctor`).
- Each session records `twoFactorVerified`: true when signed in through the second factor,
  or when two-factor was turned on in that session (the user just proved the new factor).
  Migration 07 sets it for existing sessions of accounts that already had two-factor on.
- `JwtAuthGuard` refuses an unverified session of a listed role with `403` and
  `details.reason = "two_factor_required"`, except on routes marked
  `@AllowWithoutTwoFactor()`: the two-factor setup routes, `GET /users/me` and sign-out.
  Sign-in and `GET /users/me` say `twoFactorSetupRequired`, so a frontend can go straight
  to setup.
- Listed roles can't turn two-factor off. An admin reset (ADR 0009) still works for a lost
  phone; the user sets it up again at the next sign-in.
- The check costs nothing extra: the guard already reads the session on every request.

### Retention

- `TRASH_RETENTION_DAYS` (0 = off, else ≥ 7) purges records left in the trash longer than
  that, through the same purge as an admin (visits take their prescriptions, files and
  orders along; stored files are deleted). `AUDIT_RETENTION_DAYS` (0 = off, else ≥ 365)
  deletes older audit entries. Both run daily at `RETENTION_CRON`, at most 500 records of
  each kind per run.
- The job acts as a fixed system actor (`000000000000000000000000`, role admin) so its
  purges are audited like an admin's; deleting audit entries records one `purge` entry on
  `audit_log` with the cut-off and the count.
- Off by default: how long medical records and access logs must be kept depends on the
  clinic's jurisdiction.

## Rejected alternatives

- **A TTL index on `auditlogs`**: deletion would be invisible and couldn't respect a
  minimum, and changing the period would mean rebuilding the index.
- **Forcing two-factor for staff unconditionally**: a clinic without phones for every
  receptionist would be locked out; the setting makes it a deliberate choice.
- **Checking the user's `twoFactorEnabled` on every request**: an extra read per request,
  and it would let a session signed in with only a password through once two-factor is
  switched on elsewhere.

# ADR 0009 — Optional two-factor authentication with TOTP

- Status: accepted
- Date: 2026-09-25
- Updated by [ADR 0018](0018-required-two-factor-and-retention.md): `REQUIRE_2FA_ROLES` makes it required for chosen roles.

## Context

Doctor and admin accounts reach every patient they treat, or every patient at all. A
password alone is the weakest link in that chain.

## Decision

- Optional per account, recommended (runbook) for every doctor and admin.
- Authenticator-app codes (TOTP, RFC 6238: SHA-1, 6 digits, 30 s, ±1 step of drift),
  implemented in ~100 lines and tested against the RFC's vectors — no dependency.
- Setup asks for the password; the secret is kept pending until a first valid code
  confirms it; enabling signs out other devices and returns ten one-time recovery codes.
- Secrets are encrypted at rest (AES-256-GCM, key derived from `DATA_ENCRYPTION_KEY`) because
  they must be read back; recovery codes are stored as keyed hashes.
- Sign-in becomes two steps. The first returns a 5-minute challenge token signed with a
  separate key, so it can never pass as an access token. Each time step is accepted once
  (`lastUsedStep`), each attempt is counted atomically before checking, and five attempts
  without success lock the step for 15 minutes.
- An admin can reset a user's 2FA after re-entering their own password; admin accounts are
  reset only with the CLI, so a stolen admin session can't strip other admins' protection.

## Rejected alternatives

- **SMS or email codes**: phishable and dependent on delivery; SIM swap is a known attack.
- **WebAuthn / passkeys**: stronger, but needs frontend work and device support across the
  clinic; can be added next to TOTP later.
- **A library (otplib, speakeasy)**: fine choices, but the algorithm is small and
  test-vector verified; one less dependency to track.

# ADR 0002 — Server-side sessions with short access tokens and rotating refresh tokens

- Status: accepted
- Date: 2026-09-25

## Context

The original code stored raw JWTs in a `tokens` collection, created them already invalid,
and had a logout that updated nothing. A medical system needs to cut off a stolen or
revoked login quickly, and blocked users must lose access immediately.

## Decision

- **Sessions collection**: one document per login (device) with the user, a snapshot of the
  role and profile id, a keyed hash of the refresh secret, `expiresAt` (TTL index) and
  `revokedAt`.
- **Access token**: HS256 JWT, 15 minutes by default, carrying `sub`, `sid` (session id)
  and `role`. The guard verifies it and loads the session by primary key on every request;
  the caller's role and profile come from the session, not from the token.
- **Refresh token**: `<sessionId>.<random secret>`, only the HMAC of the secret is stored
  (keyed with `TOKEN_HASH_SECRET`). Each refresh rotates the secret with a conditional
  update; presenting an already-rotated secret revokes the whole session (replay detection).
- **Revocation**: logout (this session), logout-all, password change (other sessions),
  password reset and blocking (all sessions).

## Consequences

- One indexed read per authenticated request. Acceptable at this scale; a short in-process
  cache could be added later if measurements demand it.
- Revocation is immediate, not "at token expiry".
- Two tabs refreshing with the same token at the same moment: one wins, the other gets 401
  and must sign in again. Frontends should serialize refreshes.
- Role changes require revoking sessions; the only role-affecting operation (blocking)
  already does.

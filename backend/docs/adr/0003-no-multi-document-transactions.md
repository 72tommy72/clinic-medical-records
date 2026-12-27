# ADR 0003 — No multi-document transactions; atomic updates and compensation instead

- Status: accepted
- Date: 2026-09-25

## Context

MongoDB transactions need a replica set. The Compose setup and most small deployments run a
single node. The operations that touch more than one document are few:

1. booking a slot (must never double-book);
2. writing a visit for an appointment (the appointment becomes completed);
3. registering (account + patient profile) and creating a doctor (account + profile);
4. uploading a file (storage object + database record).

## Decision

- **Double booking**: a `slotKey` field (`<doctorId>:<startsAt>`) present while an
  appointment holds its slot, with a unique sparse index. The database rejects the second
  booking atomically, including simultaneous requests (tested).
- **Visit from appointment**: a conditional update moves the appointment from `scheduled` to
  `completed`; the visit is inserted with a unique index on `appointment`; if the insert
  fails, the appointment is moved back.
- **Account + profile**: the profile is created right after the account; if that fails the
  account is deleted.
- **Files**: the upload happens after all checks; if saving the record fails, the stored
  object is deleted.
- Single-document state changes use conditional updates (`status: 'scheduled'`,
  `revokedAt: null`, `reminderSentAt: null`) so concurrent requests cannot both succeed.

## Consequences

- Works on a single MongoDB node, no replica-set requirement.
- A crash between the two steps of a compensated operation can leave a small inconsistency
  (for example an account without a profile). Login repairs a missing patient profile; the
  others are visible to admins and rare.
- If a future feature needs several documents to change atomically, revisit this and run a
  single-node replica set.

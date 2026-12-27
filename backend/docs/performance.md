# Performance

What was changed for performance, which index serves which query, and how to measure.

> **Status of the numbers.** The upgrade was developed in an environment without a real
> MongoDB server (tests ran against FerretDB, a MongoDB-compatible layer over SQLite
> whose query planner and timings say nothing about MongoDB). So this document records
> the method, the targets and the tooling, and leaves the result tables for the first run
> on MongoDB 8. Fill them in with the commands in [How to measure](#how-to-measure)
> before relying on any number.

## Before → after, by design

The original code could not be load-tested meaningfully: list endpoints returned `{}`
(un-awaited promises), and the one working read path returned whole collections. The
changes below remove the cost drivers found in the audit.

| Area | Before | After |
| --- | --- | --- |
| Lists | Every list returned the entire collection, fully populated | `page`/`limit` on every list (limit ≤ 100), stable sort, `total` from `countDocuments` run in parallel |
| Reads | Hydrated Mongoose documents, `populate` of whole users and doctors | `lean()` reads; related names fetched once per page with `$in` and a narrow projection (no N+1) |
| Registration | Read **every** account into memory on each re-registration | One indexed lookup by email |
| Password hashing | `bcrypt.hashSync` at cost 12 blocked the event loop (~285 ms per call in the audit environment) | Async `bcrypt` on the libuv pool, cost validated (10–15) |
| Auth guard | Scanned the `tokens` collection on every request (no index) | One `_id` lookup in `sessions` per request |
| Indexes | Only unique `email` | The set below, created by `npm run db:indexes` on deploy |
| Double booking | Not prevented | Unique index on `slotKey` — atomic, no transaction or lock |
| Patient history | No endpoint | One indexed page of visits + two `$in` queries for their prescriptions and files |
| Reminders | — | One query for the day, batched lookups of patients, users and doctors |
| Admin statistics | — | One projected read of the range's appointments (range capped at 366 days), bucketed per clinic-local day in code; counts via `countDocuments` |
| Waiting queue | — | One indexed read of the day's scheduled appointments (≤ 500) + one count; names batched |
| Vitals history | — | One indexed, projected page of visits that have vitals |
| Record export | — | One read per record type, each capped at 2,000 rows, names batched |
| Invoice numbers | — | One atomic `$inc` on a per-year counter document (no scan for the last number) |
| Revenue report | — | Two projected reads over the range (invoices issued; invoices with payments in the range), capped at 366 days, bucketed in code (per day, doctor, branch, method, insurer) |
| Live waiting room | — | One queue read per change (debounced 250 ms) and every 30 s per open stream, plus one session lookup by `_id`; events are in-process (no broker) |
| CSV exports | — | Streamed from a cursor in batches of 500 (names batched per batch), never held in memory, capped at 100,000 rows |
| Push notifications | — | One indexed read of the user's devices + one of their active sessions per notice; the FCM access token is cached (one sign-in shared by concurrent sends) |
| Lab results trend | — | One indexed read of the patient's orders filtered by test and date (capped at 2,000 orders), flattened in code |

## Indexes and the queries they serve

Declared in the schemas; production creates them with `npm run db:indexes`
(`MONGO_AUTO_INDEX=false`).

| Collection | Index | Serves |
| --- | --- | --- |
| `users` | `{ email: 1 }` unique sparse | Login, registration, forgot-password, email search (bounded prefix); accounts without email have no `email` field and are skipped |
| | `{ role: 1 }` | Admin user list by role, patient search restricted to patients |
| | `{ name: 1 }` | Name search (case-insensitive prefix — scans the index, not the collection) |
| | `{ phone: 1 }` sparse | Phone search as typed (bounded prefix) |
| | `{ phoneE164: 1 }` sparse | Phone search in any format (`0100…`, `+20100…`), normalized to E.164 |
| | `{ 'emailConfirmation.tokenHash': 1 }` sparse | Email confirmation link |
| `sessions` | `_id` | Guard lookup on every authenticated request; refresh rotation |
| | `{ user: 1 }` | Sign out everywhere, list my sessions |
| | `{ expiresAt: 1 }` TTL | Removes expired sessions automatically |
| `patients` | `{ user: 1 }` unique | Profile resolution at sign-in; one profile per account |
| | `{ 'insurance.insurer': 1 }` sparse | Renaming an insurer updates its patients' cards |
| `doctors` | `{ user: 1 }` unique | Profile resolution at sign-in; one profile per account |
| | `{ specialization: 1 }`, `{ active: 1 }` | Directory filters |
| | `{ 'schedule.branch': 1 }` | Directory by branch; doctors still working at a branch (closing it) |
| `branches` | `{ nameKey: 1 }` unique | One branch per name (case-insensitive) |
| `insurers` | `{ nameKey: 1 }` unique | One insurer per name |
| `devices` | `{ token: 1 }` unique | A phone registers once, whichever account signs in on it |
| | `{ user: 1 }` | A user's devices when a notice is pushed |
| `appointments` | `{ slotKey: 1 }` unique sparse | Double-booking guard (only scheduled, non-deleted appointments carry a key) |
| | `{ doctor: 1, startsAt: 1 }` | Doctor's day view, booked slots of a day, a doctor's patient list, a doctor's waiting queue |
| | `{ patient: 1, startsAt: -1 }` | Patient's appointments, newest first; the care-relation check on every clinical read by a doctor (a patient has few appointments); next appointment per row of `GET /patients` |
| | `{ status: 1, startsAt: 1 }` | Reminders due tomorrow, statistics range, the front desk's all-doctors queue of the day |
| | `{ branch: 1, startsAt: 1 }` | A branch's waiting room and appointment book; upcoming appointments at a branch (closing it) |
| `doctortimeoffs` | `{ doctor: 1, startsAt: 1, endsAt: 1 }` | Time off overlapping a day's slots or a booking |
| `medicalvisits` | `{ patient: 1, createdAt: -1 }` | Patient history page; last visit per row of `GET /patients`; vitals history; record export |
| | `{ doctor: 1, createdAt: -1 }` | "Visits I wrote" |
| | `{ appointment: 1 }` sparse | Visits of an appointment |
| | `{ appointmentKey: 1 }` unique sparse | One **active** visit per appointment (the key is removed in the trash) |
| `prescriptions` | `{ visit: 1 }` | Prescriptions of a history page (`$in` of visit ids) |
| | `{ patient: 1, createdAt: -1 }`, `{ doctor: 1, createdAt: -1 }` | Prescription lists |
| `medicalfiles` | `{ visit: 1 }`, `{ patient: 1, createdAt: -1 }` | Files of a history page, file lists |
| | `{ heldForOrder: 1 }` | Releasing an order's result files when it completes |
| `invoices` | `{ number: 1 }` unique | Invoice lookup by number; guarantees no two invoices share one |
| | `{ appointmentKey: 1 }` unique sparse | One invoice per appointment (void invoices drop the key, so the appointment can be billed again) |
| | `{ patient: 1, issuedAt: -1 }` | A patient's invoices, newest first |
| | `{ doctor: 1, issuedAt: -1 }`, `{ issuedAt: -1 }`, `{ status: 1 }` | Front-desk invoice list filters; revenue report (issued in the range) |
| | `{ 'payments.at': 1 }` | Revenue report (payments and refunds in the range) |
| | `{ orderKey: 1 }` unique sparse | One invoice per lab/imaging order |
| | `{ branch: 1, issuedAt: -1 }` | Invoice list and revenue by branch |
| | `{ 'claim.status': 1, issuedAt: -1 }` | The claims board by status |
| | `{ 'coverage.insurer': 1, issuedAt: -1 }` | Claims of one insurer |
| `diagnosticorders` | `{ patient: 1, createdAt: -1 }` | A patient's orders, history page, results trend |
| | `{ doctor: 1, createdAt: -1 }` | A doctor's orders (waiting for results) |
| | `{ visit: 1 }` | Orders of a history page (`$in` of visit ids) |
| | `{ patient: 1, 'items.test': 1 }` | One test's trend for a patient |
| | `{ status: 1 }` | Orders by status |
| `diagnostictests` | `{ nameKey: 1 }` unique | One test per name |
| `onlinepayments` | `{ reference: 1 }` unique | Our checkout reference |
| | `{ providerOrderId: 1 }` sparse | Matching Paymob's callback to its checkout |
| | `{ invoice: 1, createdAt: -1 }` | Checkouts of an invoice |
| | `{ status: 1, createdAt: -1 }` | Payments needing review |
| `billingservices` | `{ nameKey: 1 }` unique | One price-list entry per name (case-insensitive) |
| `counters` | `_id` (`invoice:<year>`) | Next invoice number |
| `auditlogs` | `{ at: -1 }`, `{ patient: 1, at: -1 }`, `{ actor: 1, at: -1 }`, `{ entity: 1, entityId: 1, at: -1 }` | Admin audit search by patient, actor or record |

Every clinical query also filters `deletedAt: null`; the number of soft-deleted rows is
small, so it is not part of the index keys.

## Targets

For each hot query `npm run db:explain` prints the winning plan. On MongoDB with the demo
data below, every line should show:

- an `IXSCAN` using the index named in the table above (no `COLLSCAN`), and
- `docsExamined` close to `returned` (at most a few times larger).

For HTTP, with 20 connections on a 2-vCPU machine and MongoDB on the same host, the
targets for the endpoints below are p99 latency under 100 ms and no errors.

## How to measure

```bash
# 1. MongoDB 8 (not FerretDB, not an in-memory test server)
docker compose up -d mongodb

# 2. Realistic volume: ~5,000 patients, 100,000 appointments with visits and prescriptions
npm run build
npm run seed:demo -- --doctors 20 --patients 5000 --appointments 100000

# 3. Query plans
npm run db:explain

# 4. HTTP load (rate limits off for the benchmark only)
THROTTLE_ENABLED=false NODE_ENV=production MAIL_TRANSPORT=json npm run start:prod &
npm run bench                       # autocannon, 20 connections × 15 s per endpoint
```

`scripts/bench.sh` signs in as `patient1@demo.local` and `doctor1@demo.local`
(password `Demo12345`) and runs: doctor directory, a day's slots, a patient's
appointments, a patient's history and a doctor's day view. `BASE_URL`, `DURATION` and
`CONNECTIONS` can be overridden.

## Results

Record the machine, MongoDB version and date with every run.

### Query plans (`npm run db:explain`)

Environment: _not yet measured_

| Query | Winning plan | Index | docsExamined | returned | ms |
| --- | --- | --- | --- | --- | --- |
| sessions: guard lookup by `_id` | | | | | |
| appointments: doctor's day | | | | | |
| appointments: patient's list | | | | | |
| appointments: booked slots of a day | | | | | |
| appointments: reminders due tomorrow | | | | | |
| medicalvisits: patient history page | | | | | |
| invoices: a patient's invoices | | | | | |
| invoices: revenue range | | | | | |
| prescriptions: by visit ids | | | | | |
| users: prefix search on name | | | | | |
| invoices: claims waiting for the insurer | | | | | |
| invoices: one branch in a range | | | | | |
| diagnosticorders: a patient's orders | | | | | |
| diagnosticorders: a doctor's orders waiting for results | | | | | |

### HTTP (`npm run bench`)

Environment: _not yet measured_

| Endpoint | Req/s (avg) | p50 ms | p99 ms | Errors |
| --- | --- | --- | --- | --- |
| `GET /doctors?limit=20` | | | | |
| `GET /doctors/:id/slots?date=` | | | | |
| `GET /appointments?limit=20` (patient) | | | | |
| `GET /patients/me/history?limit=10` | | | | |
| `GET /appointments?from=&to=` (doctor's day) | | | | |

## When to revisit

- **Name search** becomes slow past roughly 100,000 accounts (the case-insensitive prefix
  scans the whole `name` index). Add a lower-cased `nameLower` field with its own index,
  or MongoDB Atlas Search, then.
- **Admin statistics** read one projected document per appointment in the range. Past
  a few hundred thousand appointments a year, move the bucketing into an aggregation
  (`$group` with `$dateTrunc` and `timezone`).
- **Audit log** grows with every read of patient data. Archive or add a TTL on `at` once
  the retention period required by your regulations is known.
- **Several API instances**: rate limits are kept in memory per instance; use a shared
  store (Redis) for the throttler if exact limits across instances matter.
- **Revenue report** reads one projected document per invoice in the range. Past a few
  hundred thousand invoices a year, move it into an aggregation, like the statistics.
- **Live waiting room** with many instances: each open stream re-reads its queue every
  30 s. Hundreds of screens would be worth a shared change feed (MongoDB change streams on
  a replica set, or Redis pub/sub) instead of the periodic refresh.
- **Staff patient list** (`GET /patients`) runs two small indexed lookups per row for the
  last visit and next appointment (≤ 100 rows). If it shows up in profiles, replace them
  with one `$group` aggregation per page.

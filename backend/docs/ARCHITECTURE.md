# Architecture

A NestJS **modular monolith** over MongoDB. Each business area is a Nest module that owns
its Mongoose schema and exposes a service; other modules use that service instead of
touching the collection. There are no separate processes, queues or caches — nothing in the
workload needs them yet (see [ADR 0001](adr/0001-modular-monolith.md)).

## Module dependencies

Arrows point from a module to the modules it imports. There are no cycles.

```mermaid
flowchart TD
  admin[admin] --> auth
  admin --> records[patient-records]
  admin --> branches
  admin --> diag
  online[online-payments] --> billing
  online --> payinfra[infra: payments]
  billing --> appts
  billing --> diag[diagnostics]
  billing --> insurance
  billing --> branches
  billing --> notify
  billing --> payinfra
  clinic --> appts
  clinic --> branches
  reception --> auth
  reception --> insurance
  reception --> patients
  insurance --> patients
  records --> diag
  records --> files[medical-files]
  records --> rx[prescriptions]
  diag --> visits
  diag --> files
  diag --> notify
  diag --> users
  files --> visits[medical-visits]
  rx --> visits
  visits --> appts[appointments]
  reminders --> appts
  reminders --> notify[notifications]
  appts --> notify
  appts --> doctors
  appts --> patients
  appts --> branches
  appts --> sessions
  appts --> audit
  auth --> notify
  auth --> doctors
  auth --> patients
  auth --> sessions
  notify --> doctors
  notify --> patients
  notify --> branches
  notify --> sessions
  notify --> channels[infra: mail · sms · whatsapp · push]
  audit --> patients
  doctors --> branches
  doctors --> users
  branches --> audit
  patients --> users
  users --> sessions
  sessions --> security
```

`doctors` doesn't depend on `appointments`: when a doctor's weekly hours change it emits
an in-process event (`ScheduleEventsService`) that `appointments` listens to, so upcoming
appointments follow their window to its branch (or are cancelled when the doctor chose
`outsideHours: "cancel"`). Before saving, `doctors` reads the appointments collection
(read only) to refuse hours that would strand bookings. The same pattern ends push
devices: `SessionsService.ended$` tells `notifications` which sessions just ended. The
signed-in user's profile routes (`GET·PATCH /users/me`) live in `auth`
(`AccountController`), which already depends on `users` and `audit`, so `users` stays at
the bottom of the graph.

| Layer | Modules | Responsibility |
| --- | --- | --- |
| Foundation | `security`, `sessions`, `users` | Password and secret hashing, sessions, accounts (with branch and notification choices) |
| Profiles | `branches`, `doctors`, `patients`, `insurance`, `audit` | Clinic locations, doctor directory and weekly hours per branch, patient medical profiles and insurance cards, insurers, access log |
| Scheduling | `appointments` | Slots, booking rules, lifecycle, check-in, the day's waiting room and its live stream, doctors' time off, the care relationship (`ClinicalAccessService`) |
| Messaging | `notifications` | Notices by email, SMS or WhatsApp, and push, in the recipient's language; push devices |
| Clinical | `medical-visits`, `prescriptions`, `medical-files`, `diagnostics` | Records written by doctors; structured vitals; lab and imaging orders, results and flags |
| Billing | `billing`, `online-payments` | Price list, VAT, invoices, payments and refunds, insurance claims, printable invoice, revenue report, CSV; online checkout and the payment webhook |
| Facades | `auth`, `patient-records`, `reception`, `admin`, `reminders`, `clinic`, `health` | HTTP flows that combine the modules above; two-factor authentication and the per-role policy (`TwoFactorPolicy`); stream tickets; the daily reminder and retention jobs; record export; public clinic settings and branches |
| Infrastructure | `infrastructure/mail`, `sms`, `whatsapp`, `push`, `payments`, `storage`, `error-reporting` | SMTP/JSON email (English and Arabic templates), Twilio texts, WhatsApp Cloud API, Firebase Cloud Messaging, Paymob, Cloudinary, Sentry — injectable and replaced by fakes in tests |

## Request flow

```mermaid
sequenceDiagram
  participant C as Client
  participant H as helmet · CORS · pino-http
  participant T as ThrottlerGuard
  participant A as JwtAuthGuard
  participant R as RolesGuard
  participant V as ValidationPipe
  participant S as Controller → Service
  participant DB as MongoDB
  C->>H: HTTP request (X-Request-Id optional)
  H->>T: request id attached, access logged
  T->>A: rate limit (strict on auth routes)
  A->>DB: session by sid (one indexed lookup)
  A->>R: req.user = {id, role, sessionId, patientId|doctorId}
  R->>V: 403 if the role is not allowed
  V->>S: DTO validated, unknown fields rejected
  S->>DB: scoped queries + audit entry
  S-->>C: resource, or { data, meta } for lists
  Note over S,C: Any error → AllExceptionsFilter → one JSON error shape
```

Global order: `ThrottlerGuard` → `JwtAuthGuard` (401) → `RolesGuard` (403) →
`ValidationPipe` (400) → handler → `AllExceptionsFilter`. Routes are private unless marked
`@Public()`.

## Authentication and sessions

```mermaid
sequenceDiagram
  participant C as Client
  participant API
  participant DB
  C->>API: POST /auth/login {email, password}
  API->>DB: user (+passwordHash) · bcrypt.compare
  API->>DB: insert session {user, role, profile id, hash(refresh secret), expiresAt}
  API-->>C: accessToken (15 min, carries sid) + refreshToken "<sid>.<secret>"
  C->>API: GET /… Authorization: Bearer accessToken
  API->>DB: session sid active? (not revoked, not expired)
  C->>API: POST /auth/refresh {refreshToken}
  API->>DB: compare hash; rotate secret (conditional update)
  API-->>C: new accessToken + new refreshToken
  Note over API,DB: Replaying an old refresh token revokes the session.<br/>Logout, password change/reset and blocking revoke sessions immediately.
```

With two-factor authentication turned on, sign-in has a second step:

```mermaid
sequenceDiagram
  participant C as Client
  participant API
  participant DB
  C->>API: POST /auth/login {email, password}
  API-->>C: {twoFactorRequired, challengeToken (5 min, own signing key)}
  C->>API: POST /auth/login/2fa {challengeToken, code}
  API->>DB: count the attempt (atomic, max 5 then 15-min lock)
  API->>DB: TOTP step > lastUsedStep → claim it · or $pull one recovery-code hash
  API->>DB: insert session
  API-->>C: accessToken + refreshToken
```

Details and trade-offs: [ADR 0002](adr/0002-sessions-and-refresh-tokens.md).

## Data model

```mermaid
flowchart LR
  U[users] -->|1:1| P[patients]
  U -->|1:1| D[doctors]
  U -->|1:n| S[sessions]
  U -.->|0..1| B[branches]
  DV[devices] --> U
  DV --> S
  P -.->|insurance| IN[insurers]
  D -.->|schedule| B
  A[appointments] --> P
  A --> D
  A -.-> B
  T[doctortimeoffs] --> D
  V[medicalvisits] --> P
  V --> D
  V -.->|0..1| A
  RX[prescriptions] --> V
  F[medicalfiles] --> V
  O[diagnosticorders] --> V
  O --> DT[diagnostictests]
  DT -.-> BS[billingservices]
  I[invoices] --> P
  I -.->|0..1| A
  I -.->|0..1| O
  I -.-> D
  I -.-> B
  I -.->|coverage| IN
  I -.-> BS
  OP[onlinepayments] --> I
  L[auditlogs] -.-> U
  L -.-> P
```

| Collection | Key fields | Indexes |
| --- | --- | --- |
| `users` | name, email (absent for desk-registered patients without one), phone, phoneE164 (for search), passwordHash*, role (patient · doctor · receptionist · lab · admin), branch, isConfirmed, isBlocked, language, appointmentReminders, smsNotifications, phoneChannel (sms · whatsapp · null), pushNotifications, scheduleAlerts, twoFactorEnabled, twoFactor* (encrypted secret, recovery-code hashes, last used step, attempts), emailConfirmation*, passwordReset* | email (unique, sparse), role, name, phone, phoneE164 (sparse), confirmation token hash |
| `sessions` | user, role, patientId/doctorId, refreshTokenHash*, twoFactorVerified, expiresAt, revokedAt | user, expiresAt (TTL) |
| `devices` | user, session, token (FCM), platform (android · ios · web), lastSeenAt | token (unique), user |
| `branches` | name, nameKey, address, phone, mapUrl, active | nameKey (unique) |
| `patients` | user, bloodType, chronicDiseases, allergies, emergencyContact, insurance{insurer, insurerName, memberNumber, coveragePercent, validUntil} | user (unique), insurance.insurer (sparse) |
| `insurers` | name, nameKey, defaultCoveragePercent, phone, email, notes, active | nameKey (unique) |
| `doctors` | user, specialization, bio, slotMinutes, schedule[{dayOfWeek, start, end, branch}], consultationFee, active | user (unique), specialization, active, schedule.branch |
| `appointments` | patient, doctor, branch, branchChangedAt, startsAt, endsAt, status, reason, slotKey, reminderSentAt, reminderPhoneSentAt, checkedInAt, checkedInBy, createdBy, createdByRole, cancelledByRole, deletedAt | slotKey (unique, sparse), {doctor, startsAt}, {patient, startsAt}, {status, startsAt}, {branch, startsAt} |
| `doctortimeoffs` | doctor (null = a clinic-wide closure), startsAt, endsAt, reason, createdBy | {doctor, startsAt, endsAt} |
| `medicalvisits` | patient, doctor, appointment, appointmentKey (= appointment while active), complaint, diagnosis, notes, vitals{systolic, diastolic, heartRate, respiratoryRate, temperatureC, oxygenSaturation, weightKg, heightCm, bloodGlucoseMgDl}, deletedAt | {patient, createdAt}, {doctor, createdAt}, appointment (sparse), appointmentKey (unique, sparse) |
| `prescriptions` | visit, patient, doctor, medicationName, dosage, duration, instructions, deletedAt | visit, {patient, createdAt}, {doctor, createdAt} |
| `medicalfiles` | patient, visit, uploadedBy, kind, mimeType, sizeBytes, storage{…}, heldForOrder (a result file hidden from the patient until its order completes), deletedAt | {patient, createdAt}, visit, heldForOrder |
| `diagnostictests` | name, nameKey, code, type (lab · imaging), unit, referenceLow/High, referenceText, criticalLow/High, billingService, active | nameKey (unique) |
| `diagnosticorders` | patient, doctor, visit, items[{test, name, type, unit, ranges (snapshot), result{value, numericValue, flag, comment, report, files, resultedAt, resultedBy}}], priority, clinicalNotes, status (ordered · in_progress · completed · cancelled), completedAt, cancelledAt, resultsNotifiedAt | {patient, createdAt}, {doctor, createdAt}, visit, {patient, items.test}, status |
| `billingservices` | name, nameKey, price, taxable, active | nameKey (unique) |
| `invoices` | number, patient, appointment, appointmentKey, order, orderKey, doctor, branch, lines[{description, quantity, unitPrice, total, service, taxable}], subtotal, discount, taxRate, tax, total, coverage{insurer, insurerName, memberNumber, percent}, patientShare, claim{status, amount, approvedAmount, paidAmount, reference, note, submittedAt, decidedAt, paidAt, writtenOffAmount, writtenOffToPatient, writtenOffAt}, amountPaid, amountRefunded, amountCredited, refundLock, status, currency, payments[{kind, payer, amount, method, reference, note, at, by}], issuedAt, issuedBy, voided* | number (unique), appointmentKey (unique, sparse), orderKey (unique, sparse), {patient, issuedAt}, {doctor, issuedAt}, {branch, issuedAt}, {claim.status, issuedAt}, {coverage.insurer, issuedAt}, issuedAt, status, payments.at |
| `onlinepayments` | invoice, patient, provider, reference (`op_<id>`), providerOrderId, providerIntentionId, amount, currency, status (pending · succeeded · failed · needs_review · resolved), transactionId, reportedAmount/Currency, reviewedAt/By, reviewNote, expiresAt, completedAt, createdBy, createdByRole | reference (unique), providerOrderId (sparse), {invoice, createdAt}, {status, createdAt} |
| `counters` | `_id` = sequence name (`invoice:<year>`), seq | — |
| `auditlogs` | actor, actorRole, action, entity, entityId, patient, requestId, ip, at | at, {patient, at}, {actor, at}, {entity, entityId, at} |
| `migrations` | applied migration ids | — |

\* never returned by the API (`select: false` plus explicit response mappers).

## Key rules and where they live

| Rule | Where |
| --- | --- |
| Who may read a patient's clinical data (self, treating doctor, admin — never the front desk) | `appointments/clinical-access.service.ts`, explicit `@Roles` on clinical routes |
| No booking inside a doctor's time off, even when both happen at the same moment | `AppointmentsService.book/update` (check before and after the write), `TimeOffService.create` (saves, then reads conflicts) |
| Patients hear about bookings, clinic cancellations and reschedules | `NotificationsService` (called by `AppointmentsService`) |
| Two-factor codes accepted once, attempts capped atomically | `TwoFactorService`, `UsersService.claimTotpStep/claimTwoFactorAttempt` |
| One booking per doctor slot, atomically | `slotKey` unique index + `AppointmentsService.book` |
| Slots from weekly hours in the clinic timezone (DST-safe) | `appointments/slots.util.ts` (Luxon) |
| Appointment transitions and the patient cancellation cut-off | `AppointmentsService.update/cancel/complete/markNoShow` |
| Only a visit's author edits it, prescribes on it | `MedicalVisitsService.getAuthored`, `PrescriptionsService` |
| Files: content sniffing, private storage, cleanup on failure | `MedicalFilesService.upload`, `common/utils/file-signature.util.ts` |
| Clinical records are soft-deleted; admins restore or purge | `common/mongo/soft-delete.ts`, `admin/admin.service.ts` |
| Every read/change of patient data is audited | `AuditService.record` calls in the clinical services |
| Check-in only on the appointment's day; a checked-in patient is not a no-show | `AppointmentsService.checkIn/markNoShow` |
| Vitals within physiological ranges; BMI computed, never stored | `medical-visits/vitals.ts` |
| Record export: the patient or an admin, capped and audited | `PatientRecordsService.exportRecord`, `record-export.template.ts` |
| One invoice per appointment, even for simultaneous requests | `appointmentKey` unique sparse index + `InvoicesService.create` |
| Payments never exceed the balance; refunds never exceed what was paid; concurrent desks can't apply a stale balance | `InvoicesService.recordPayment/refund` (conditional update on `amountPaid`) |
| Money is integer minor units, formatted per language | `billing/invoice-math.ts`, `common/i18n/money.ts` |
| VAT on taxable lines after their share of the discount, rounded half up | `computeTotals` in `billing/invoice-math.ts` |
| Every write that computes an invoice's status guards on everything the status depends on | `InvoicesService.asRead` (amounts, patient share, claim status and paid amount) |
| A refund settles the invoice except the part returning an overpayment; fixed at refund time | `creditOfRefund`, `amountCredited` |
| An online refund is sent to the gateway once, under a lock, and recorded after it confirms | `InvoicesService.refundOnline` (`refundLock`, lapses after 15 minutes) |
| Insurer declines move to the patient's share; the patient is told what they owe | `InvoicesService.decideClaim` |
| Gateway callbacks are verified (HMAC) and recorded once per transaction | `PaymobGateway.verifyCallback`, `OnlinePaymentsService.handleCallback`, `InvoicesService.recordGatewayPayment` |
| One invoice per lab/imaging order | `orderKey` unique sparse index |
| Results flagged against the ranges of the test as ordered (snapshot), shown to patients only when the order is complete, and announced once | `diagnostics/result-flag.ts`, `DiagnosticOrdersService.recordResult/notifyOnce`, `toResponses` |
| A doctor's windows don't overlap, whatever the branch; slots and bookings take the window's branch | `schedule.util.ts`, `slots.util.ts` |
| Upcoming appointments follow a window moved to another branch; a branch in use can't be closed | `AppointmentsService.followScheduleBranches`, `BranchesController.update` |
| The live queue ends when its session is revoked, and after an hour | `AppointmentsController.queueStream` |
| Stream tickets open streams only; access tokens can't be used as tickets or vice versa | `StreamTicketService`, `JwtAuthGuard`, `@AllowStreamTicket()` |
| Notices carry no clinical content; each channel respects its opt-out | `NotificationsService` |
| Doctors' alerts (patient moved or cancelled, critical value, urgent results) carry no patient name and follow `scheduleAlerts` | `NotificationsService.alertDoctor`, `staffAlertTemplate` |
| Schedule changes never strand bookings silently: time off, closures, new weekly hours and blocking a doctor answer `409` with the conflicts, or cancel them when asked | `TimeOffService.settleConflicts`, `DoctorsService.update`, `AdminService.setBlocked` |
| One active visit per appointment; a trashed visit frees it, restoring checks it | `appointmentKey` unique sparse index, `MedicalVisitsService.softDelete/restore` |
| Result files stay hidden from the patient until the order is complete | `heldForOrder`, `MedicalFilesService.holdForOrder/releaseOrder`, patient filters in `list/getReadable/findByVisitIds` |
| Lab staff reach orders and results only | `Role.Lab` named on the order routes only, `DiagnosticOrdersService.getReadable/getEditable` |
| Roles that must use two-factor reach only the setup routes until it is on | `TwoFactorPolicy`, `JwtAuthGuard`, `@AllowWithoutTwoFactor()`, `sessions.twoFactorVerified` |
| Push devices end with their session | `SessionsService.ended$`, `DevicesService.forgetSessions` |
| A claim can be reopened, its insurer payments corrected and its remainder written off; revenue stays balanced (`billed + overpaid = collected + credited + outstanding + writtenOff`) | `InvoicesService.reopenClaim/correctClaimPayment/writeOffClaim`, `RevenueService.report` |
| An online payment with an unexpected amount is never recorded; it waits for an admin | `OnlinePaymentsService.handleCallback` (`needs_review`), `resolve` |

## Cross-cutting concerns

- **Configuration:** `config/env.validation.ts` validates every variable at boot; code reads
  typed values through `ConfigService<Env>`.
- **Errors:** `AllExceptionsFilter` maps CastError → 400, ValidationError → 400, duplicate
  key → 409, hides internal errors behind 500 and reports them to Sentry when configured.
- **Logging:** `nestjs-pino`, JSON in production, a request id on every line (taken from
  `X-Request-Id` or generated, and returned in the response), `Authorization` redacted,
  query strings dropped from logged URLs.
- **Security headers and CORS:** `helmet`; CORS only for `CORS_ORIGINS`.
- **Rate limiting:** 100 requests/min per IP globally, 10/min on credential and email routes.
- **Scheduling:** `@nestjs/schedule` cron for reminders, claimed per appointment so several
  instances never send twice; the phone and push copies are sent once
  (`reminderPhoneSentAt`), a retry after a failed email resends only the email.
- **Retention:** with `TRASH_RETENTION_DAYS` / `AUDIT_RETENTION_DAYS` set, a daily job
  (`RETENTION_CRON`) purges records left in the trash (through the admin purge, so visits
  take their prescriptions, files and orders along) and deletes old audit entries, recording
  the deletion itself as the system actor (`000000000000000000000000`). Off by default. Purges
  are idempotent, so two instances running the job at once only repeat a no-op.
- **Notifications:** recipients are looked up in the request; delivery (SMTP, Twilio,
  WhatsApp, FCM) is not awaited and never throws, so a slow provider can't hold up or fail
  a booking. The phone channel is the user's `phoneChannel` (or `DEFAULT_PHONE_CHANNEL`),
  falling back to the other one when it is off. Emails, texts and pushes use the
  recipient's `language` (`en`/`ar`, Arabic emails are right-to-left); WhatsApp uses the
  approved template of the event in that language. See
  [ADR 0013](adr/0013-whatsapp-and-push.md).
- **Live updates:** Server-Sent Events from an in-process event stream, plus a 30-second
  refresh so several API instances converge without a message broker
  ([ADR 0011](adr/0011-live-queue-sse.md)).
- **CSV:** streamed from a cursor in batches (`common/csv`), UTF-8 with BOM, CRLF,
  formula-injection guard, at most 100 000 rows, audited.
- **Secrets at rest:** passwords (bcrypt), tokens and codes (HMAC with `TOKEN_HASH_SECRET`),
  two-factor secrets (AES-256-GCM with a key derived from `DATA_ENCRYPTION_KEY`).
- **Money:** integers in the minor unit of `CURRENCY` (piastres for EGP); no floating
  point anywhere in billing. Amounts are formatted only in printouts and emails
  (`formatMoney`, Western digits in Arabic too). See [ADR 0010](adr/0010-billing.md),
  [ADR 0012](adr/0012-online-payments-paymob.md) and
  [ADR 0014](adr/0014-insurance-and-tax.md).
- **Indexes and migrations:** schemas declare indexes; `npm run db:indexes` creates them in
  production; `npm run db:migrate` applies data migrations once each, under a lock.

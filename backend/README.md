# Medical Records API

A REST API for a medical clinic with one or more branches, built with NestJS 11 and
MongoDB. It covers patient registration and sign-in (with optional two-factor
authentication), a public doctor directory with bookable time slots per branch, doctors'
time off and clinic closures, appointments run by patients and by the front desk, patient
check-in and a live waiting room (Server-Sent Events), notifications by email, SMS,
WhatsApp and push in English and Arabic, medical visits with structured vitals,
prescriptions (printable one by one or per visit, in English or Arabic), lab and imaging
orders worked by lab staff with flagged results, alerts and trends, private medical files,
a patient's full medical history and a printable export of it, billing (price list, VAT,
invoices with previews, payments, refunds, the desk's daily cash-up, insurance claims with
corrections and write-offs, online payment with Paymob, revenue report), CSV exports, an
access audit log with retention, required two-factor authentication per role and an admin
area.

| | |
| --- | --- |
| Runtime | Node.js 24 LTS (22.12+ supported) |
| Framework | NestJS 11 (Express) |
| Database | MongoDB 8 via Mongoose 8 |
| Auth | Short-lived JWT access tokens + rotating refresh tokens, server-side sessions, optional TOTP two-factor authentication |
| Notifications | Email (SMTP), SMS (Twilio), WhatsApp (Meta Cloud API, approved templates), push (Firebase Cloud Messaging); English and Arabic |
| Money | Integer amounts in the currency's minor unit (`CURRENCY`, default EGP); optional VAT; insurance split between insurer and patient |
| Online payment | Paymob (Intention API + Unified Checkout), HMAC-verified webhook, refunds through the gateway |
| Files | Cloudinary, authenticated delivery (no public URLs) with signed, expiring download links |
| Docs | OpenAPI / Swagger UI at `/api/docs` |
| Tests | Jest: 154 unit tests, 561 end-to-end tests (including a 336-case authorization matrix: 8 actors × 42 routes) |

## Contents

- [Quick start (Docker)](#quick-start-docker)
- [Local development](#local-development)
- [Configuration](#configuration)
- [Roles and main flows](#roles-and-main-flows)
- [API overview](#api-overview)
- [Scripts](#scripts)
- [Testing](#testing)
- [Project structure](#project-structure)
- [Deployment](#deployment)
- [Troubleshooting](#troubleshooting)
- [Further documentation](#further-documentation)

## Quick start (Docker)

```bash
npm run env:init                 # creates .env from .env.example and fills the three secrets
# then set MONGO_ROOT_PASSWORD in .env (URL-safe characters)

docker compose up --build        # development mode (compose.override.yml): emails are logged, not sent
```

- API: http://localhost:3000/api/v1
- Swagger UI: http://localhost:3000/api/docs
- Health: http://localhost:3000/api/health/ready

Create the first admin (public registration always creates patients):

```bash
docker compose exec api node dist/cli/seed-admin.js --email admin@clinic.com --password 'Choose-a-strong-1'
```

For a production-like stack use only the base file: `docker compose -f docker-compose.yml up -d`
(this requires SMTP and Cloudinary settings — see [Configuration](#configuration)).

## Local development

Prerequisites: Node.js 22.12+ (24 recommended, see `.nvmrc`) and a MongoDB 7 or 8 server
(or `docker compose up mongodb`, which publishes it on `127.0.0.1:27017`).

```bash
npm ci
npm run env:init                  # .env from .env.example, with random JWT_ACCESS_SECRET, TOKEN_HASH_SECRET, DATA_ENCRYPTION_KEY
# check MONGO_URI in .env, then:
npm run start:dev                 # watch mode, pretty logs
```

`npm run env:init` works the same on Windows, macOS and Linux, and never changes a value
that is already set (run it again after copying `.env.example` by hand: it fills only the
empty secrets — the cause of `"JWT_ACCESS_SECRET" is not allowed to be empty`).

Fill an empty database with demo accounts and data (every password is `Demo12345`):

```bash
npm run build
npm run seed:demo                 # admin@, reception@, lab@, doctor1..4@, patient1..12@demo.local
```

Outside production, emails are written to the log instead of being sent
(`MAIL_TRANSPORT=json`), so confirmation links and reset codes appear in the console. Set
`SMS_PROVIDER=log` to see text messages there too.

## Configuration

Every environment variable is validated at startup; the app refuses to start with a clear
message when something required is missing. All variables, with defaults and explanations,
are listed in [`.env.example`](.env.example). The ones you must set:

| Variable | Why |
| --- | --- |
| `MONGO_URI` | Database connection |
| `JWT_ACCESS_SECRET` | Signs access tokens (32+ characters) |
| `TOKEN_HASH_SECRET` | Keys the hashes of refresh tokens, confirmation tokens and reset codes (32+ characters) |
| `DATA_ENCRYPTION_KEY` | Encrypts two-factor secrets at rest (32+ characters; changing it turns everyone's 2FA off) |
| `MAIL_HOST`, `MAIL_USER`, `MAIL_PASSWORD`, `MAIL_FROM` | Required in production (`MAIL_TRANSPORT=smtp`) |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Required in production; without them uploads answer `503` |
| `CORS_ORIGINS` | The browser origins of your frontend |
| `DEFAULT_LANGUAGE` | `en` or `ar`: language of emails and texts for accounts that haven't chosen one |
| `SMS_PROVIDER`, `TWILIO_*` | Optional text messages (`none` by default; `twilio` needs the three `TWILIO_*` values) |
| `CURRENCY` | ISO 4217 code of the clinic's currency (default `EGP`). Set it once, before the first invoice |
| `WHATSAPP_PROVIDER`, `WHATSAPP_*` | Optional WhatsApp messages (`none` by default; `meta` needs the access token, the phone number id and approved templates — see the runbook) |
| `DEFAULT_PHONE_CHANNEL` | `sms` or `whatsapp`: the phone channel of accounts that haven't chosen one (the other one is the fallback) |
| `PUSH_PROVIDER`, `FCM_*` | Optional push notifications (`fcm` needs a Firebase service account) |
| `PAYMENT_PROVIDER`, `PAYMOB_*` | Optional online payment (`paymob` needs the secret, public and HMAC keys and the integration ids); `APP_URL` must be the public URL Paymob can reach |
| `TAX_RATE_PERCENT`, `CLINIC_TAX_ID` | Optional VAT on price-list items marked taxable (e.g. `14`), and the number printed on invoices |
| `REQUIRE_2FA_ROLES` | Optional: roles that must turn on two-factor authentication before using the API (e.g. `admin,doctor`) |
| `BOOKING_HORIZON_DAYS` | How far ahead appointments can be booked (default 90) |
| `AUDIT_RETENTION_DAYS`, `TRASH_RETENTION_DAYS`, `RETENTION_CRON` | Optional retention: delete audit entries older than N days (0 = keep, else ≥ 365) and purge records left in the trash N days (0 = only by hand, else ≥ 7), daily at `RETENTION_CRON` |

## Roles and main flows

| Role | Created by | Can |
| --- | --- | --- |
| Patient | Self-registration (`POST /auth/register`), or the front desk (`POST /reception/patients`, with or without an email) | Book, reschedule and cancel own appointments; read own history, vitals, prescriptions, files and lab/imaging results (once an order is complete); export the whole record; edit own medical profile; see, print and pay own invoices online; choose SMS or WhatsApp and register phones for push |
| Doctor | An admin (`POST /admin/doctors`) — the doctor sets a password with the emailed code | Manage own weekly hours (per branch) and time off; see own appointments and today's waiting room (live); record visits (with vitals), prescriptions and files; order lab and imaging tests and enter their results; read the records of patients they treat; get alerts when a patient moves or cancels (`scheduleAlerts`) and when the lab enters a critical value |
| Receptionist | An admin (`POST /admin/receptionists`), optionally attached to a branch | Run the appointment book for every doctor (book, reschedule, cancel, check in); watch the waiting room (their branch by default); find, register and correct patients (contact details and insurance card only); manage doctors' time off; preview and issue invoices (insured patients are split automatically), take payments, open online checkouts, close their till (`GET /billing/reports/desk`), export CSV. **No access to medical data** |
| Lab | An admin (`POST /admin/lab-staff`), optionally attached to a branch | Work the lab and imaging list (`GET /diagnostics/orders?open=true&sort=urgent_first`), enter results and upload result files. **Nothing else clinical** |
| Admin | `seed:admin` CLI, or another admin (`POST /admin/admins`, with their password) | Manage users, doctors, receptionists, lab staff and branches, correct accounts and sign users out, book for patients, read everything, close the clinic for a holiday, trash/restore, statistics, audit log; keep the price list, consultation fees, insurers and the test catalog; refund, void, handle insurance claims (reopen, correct, write off), review online payments, revenue report, CSV exports |

A doctor *treats* a patient while the patient has a scheduled or completed appointment with
them (a no-show doesn't count).
Everything outside the caller's scope answers `404`, so the existence of records is not
revealed. The full matrix is in [docs/authorization.md](docs/authorization.md).

**Booking:** `GET /doctors/:id/slots?date=YYYY-MM-DD` lists a day's slots in the clinic's
timezone → `POST /appointments { doctorId, startsAt }`. A unique index makes double
booking impossible, even for simultaneous requests.

**Front desk:** `GET /reception/patients?search=` (the start of a name, an email or a phone
number typed any way: `0100…`, `+20100…`) or `POST /reception/patients` for a new walk-in
— the email is optional: without one the patient is booked, billed and texted, and gets
the set-password email once the desk adds an address (`PATCH /reception/patients/:id`,
`POST /reception/patients/:id/invite`) → `POST /appointments { doctorId, patientId,
startsAt }`. The patient gets a confirmation by email (and text message when enabled), and
is told when the clinic reschedules, cancels or deletes the appointment.

**Time off and closures:** `POST /doctors/me/time-off { startsAt, endsAt, reason }`
(receptionists and admins use `/doctors/:id/time-off`; `PATCH …/:timeOffId` moves a
period). Admins close the whole clinic for a holiday with `POST /clinic/closures` (public
list at `GET /clinic/closures`). Slots in the period show `unavailableReason:
"time_off"`, and `GET /doctors/:id/slots` lists the day's `away` periods (`kind: doctor |
clinic`). If appointments are already booked in it, the answer is `409` listing them in
`details.conflicts`; repeat with `cancelAppointments: true` to cancel them and notify the
patients. The same rule applies when a doctor's new weekly hours leave bookings outside
them (`outsideHours: "keep" | "cancel"`) and when an admin blocks a doctor with upcoming
appointments (`cancelAppointments: true` with a `reason`).

**Two-factor sign-in:** `POST /users/me/2fa/setup { password }` → show `otpauthUri` as a QR
code → `POST /users/me/2fa/enable { code }` (returns ten recovery codes). From then on
`POST /auth/login` answers `{ twoFactorRequired: true, challengeToken }` and sign-in finishes
with `POST /auth/login/2fa { challengeToken, code }`. With `REQUIRE_2FA_ROLES=admin,doctor`,
those roles sign in with `twoFactorSetupRequired: true` and reach only the setup routes,
`GET /users/me` and sign-out until it is on; they can't turn it off.

**Arrival:** the patient arrives → `POST /appointments/:id/check-in` (front desk, on the
day of the appointment). `GET /appointments/queue` shows today's queue in the clinic's
timezone: `waiting` (checked in, with `waitingMinutes`), `expected` (not arrived yet,
`late` once the start time has passed) and `doneToday`. Doctors get their own queue; the
front desk every doctor's, or one with `?doctorId=`. A checked-in patient can't be marked
as a no-show.

**A consultation:** the doctor opens the appointment → `POST /appointments/:id/visit`
(complaint, diagnosis, notes and optional `vitals`: blood pressure, heart and breathing
rate, temperature, oxygen saturation, weight, height, blood glucose; the appointment
becomes *completed*) → `POST /prescriptions` → `POST /medical-files` (PDF or image). The
patient sees it all in `GET /patients/me/history`; vitals over time, with BMI, in
`GET /patients/me/vitals`. Out-of-range vitals are refused with the accepted range.
`GET /medical-visits/:id/prescriptions/print?lang=ar` prints every drug of the visit on one
page (default: the patient's language). A visit written by mistake goes to the trash and
the appointment can be documented again.

**Record export:** `GET /patients/me/export` returns the patient's complete record
(profile, appointments, visits with vitals, prescriptions, file list) as a printable page
in the patient's language — "Save as PDF" in the browser — or as JSON with `?format=json`.
Admins export any patient with `GET /patients/:id/export`. Every export is audited.

**Billing:** admins keep a price list (`POST /billing/services`) and each doctor's
consultation fee (`PATCH /doctors/:id { consultationFee }`). The front desk bills an
appointment with `POST /billing/invoices { patientId, appointmentId }` (one line at the
doctor's fee), or any list of price-list and free lines with an optional discount; an
appointment can be billed once. `POST /billing/invoices/:id/payments { amount, method }`
takes partial or full payments (cash, card, mobile wallet, bank transfer, online — with the
provider's transaction id, accepted once) and emails the patient a receipt;
`GET /billing/invoices/:id/print` is the printable invoice; `POST /billing/invoices/preview`
shows what an invoice would come to (VAT, insurance split) without issuing it, and a
second invoice for the same appointment or order answers `409` with
`details: { invoiceId, number }`. At closing time `GET /billing/reports/desk?date=` gives
each cashier's money by method. Admins refund (`…/refunds { amount, method, note }` —
money given back is not owed again; the patient is told), correct a payment recorded by
mistake (the same route with `correction: true` — the amount is owed again), void invoices
with nothing paid (`…/void`, the patient is told) and read
`GET /billing/reports/revenue?from=&to=`. Amounts are integers in the currency's minor
unit: `25000` is EGP 250.00. Plain dates in `from`/`to` filters mean the start of that day
in the clinic's timezone.

**Branches:** admins add branches (`POST /branches`); each weekly window of a doctor
names its branch (`schedule: [{ dayOfWeek, start, end, branchId }]`), so a doctor can work
mornings at one branch and evenings at another. Slots and appointments carry the branch;
`?branchId=` filters the doctor directory, the appointment book, the waiting room,
invoices, revenue and statistics. When a window moves to another branch, upcoming
appointments in it move too and their patients are told. A branch in use can't be closed.

**Notifications:** every notice goes by email, by phone — SMS or WhatsApp, as the patient
chooses in `PATCH /users/me { phoneChannel }` (the other one is used when the chosen one
is off) — and by push to the phones the patient signed in on (`POST /users/me/devices
{ token, platform }`; signing out stops them). `GET /clinic` says which channels are on.

**Live waiting room:** `GET /appointments/queue/stream` (Server-Sent Events) sends the
queue at once and again after every check-in, visit, booking or change. Browsers'
`EventSource` can't send headers: get a one-minute ticket with `POST /auth/stream-ticket`
and open `…/queue/stream?ticket=`. The stream ends with an `end` event (`signed_out`, or
`expired` after an hour — reconnect with a new ticket).

**Lab and imaging:** admins keep the test catalog (`POST /diagnostics/tests` with unit,
reference and critical limits, and the price-list item it bills). The doctor orders tests
on the visit they wrote (`POST /diagnostics/orders { visitId, testIds }`) and enters each
result (`PUT /diagnostics/orders/:id/items/:itemId/result { value | report }`); numeric
values are flagged low / high / critical. When every test has a result the order is
complete, the patient sees the results and the result files and is told (once, without the
results in the message). Lab staff work the list (`GET /diagnostics/orders?open=true&sort=urgent_first`,
filters by status, priority, test and dates), enter results and upload result files
(`POST /diagnostics/orders/:id/files`); a critical value, or a finished urgent order,
entered by someone other than the ordering doctor alerts the doctor.
`GET /patients/me/results?testId=` is the trend over time, with the limits for the chart. The front desk finds
a patient's unbilled orders with their prices (never their results) in
`GET /billing/billable-orders?patientId=` and bills one with
`POST /billing/invoices { patientId, orderId }`.

**Insurance and tax:** admins keep insurers (`POST /billing/insurers` with a default
coverage percentage); the front desk records a patient's card
(`PUT /reception/patients/:id/insurance`). A new invoice for an insured patient is split:
the patient pays their share, the rest becomes a claim (`pending → submitted → approved /
partially_approved / rejected → paid`, `POST /billing/invoices/:id/claim/submit·decision·
payments`, `GET /billing/claims`, `GET /billing/claims/summary`). What the insurer declines
moves to the patient, who is told what they now owe; `…/claim/reopen` takes it back when
the insurer reconsiders, `…/claim/payments { correction: true }` reverses an insurer
payment recorded by mistake, and `…/claim/write-off { note, chargePatient? }` closes what
the insurer won't pay (absorbed by the clinic, or moved to the patient). With `TAX_RATE_PERCENT` set, VAT applies to price-list items marked
`taxable`, after their share of any discount.

**Online payment:** `POST /billing/invoices/:id/checkout` (the patient, or the desk for
them) returns a Paymob `checkoutUrl` for the balance. Paymob calls
`POST /payments/paymob/webhook`; the HMAC-verified callback records the payment once, and
the patient's browser returns to `<FRONTEND_URL>/payments/result?paymentId=…` (poll
`GET /billing/online-payments/:id`; an invoice's attempts at
`GET /billing/invoices/:id/online-payments`). A callback with another amount than the
checkout asked for is not recorded: it waits as `needs_review`
(`GET /billing/online-payments?status=needs_review`) until an admin deals with it and closes
it (`…/resolve { note }`). Admins refund online payments through Paymob with the
transaction id as the reference.

**CSV exports:** `GET /billing/invoices/export.csv`, `/billing/claims/export.csv`,
`/billing/reports/revenue/export.csv?by=day|doctor|branch|method|insurer`,
`/appointments/export.csv` and `/admin/audit-logs/export.csv` take the same filters as
their lists; files open correctly in Excel (UTF-8 with BOM, Arabic names, clinic-local
times, amounts as decimals) and are audited.

## API overview

All routes are under `/api/v1` (health checks under `/api/health`). Send
`Authorization: Bearer <accessToken>` except on public routes. Lists return
`{ data, meta: { page, limit, total, totalPages } }` (`?page=&limit=`, limit ≤ 100). Errors
share one shape:

```json
{ "statusCode": 404, "error": "Not Found", "message": "Appointment not found",
  "path": "/api/v1/appointments/…", "requestId": "…", "timestamp": "…" }
```

| Area | Routes |
| --- | --- |
| Auth | `POST /auth/register`, `GET /auth/confirm-email?token=`, `POST /auth/resend-confirmation`, `POST /auth/login`, `POST /auth/login/2fa`, `POST /auth/refresh`, `POST /auth/logout`, `POST /auth/logout-all`, `POST /auth/forgot-password`, `POST /auth/reset-password`, `POST /auth/stream-ticket` |
| Account | `GET·PATCH /users/me` (incl. `language`, `appointmentReminders`, `smsNotifications`, `phoneChannel`, `pushNotifications`, `scheduleAlerts`), `PATCH /users/me/password`, `GET /users/me/sessions`, `DELETE /users/me/sessions/:id`, `POST /users/me/2fa/setup·enable·disable·recovery-codes`, `GET·POST·DELETE /users/me/devices` |
| Doctors | `GET /doctors`, `GET /doctors/specializations`, `GET /doctors/:id`, `GET /doctors/:id/slots`, `GET·PATCH /doctors/me`, `PATCH /doctors/:id` (admin), `GET·POST /doctors/me/time-off`, `PATCH·DELETE /doctors/me/time-off/:timeOffId`, `GET·POST /doctors/:id/time-off`, `PATCH·DELETE /doctors/:id/time-off/:timeOffId` (front desk) |
| Reception | `GET·POST /reception/patients`, `GET·PATCH /reception/patients/:id`, `POST /reception/patients/:id/invite`, `PUT·DELETE /reception/patients/:id/insurance` |
| Appointments | `POST·GET /appointments`, `GET /appointments/export.csv`, `GET /appointments/queue`, `GET /appointments/queue/stream` (SSE), `GET·PATCH·DELETE /appointments/:id`, `POST /appointments/:id/cancel`, `…/complete`, `…/no-show`, `…/visit`, `POST·DELETE /appointments/:id/check-in` |
| Branches | `GET /branches` (public), `GET /branches/all`, `POST /branches`, `PATCH /branches/:id` (admin) |
| Lab & imaging | `GET·POST /diagnostics/tests`, `PATCH /diagnostics/tests/:id`, `GET·POST /diagnostics/orders`, `GET /diagnostics/orders/:id`, `PUT /diagnostics/orders/:id/items/:itemId/result`, `POST /diagnostics/orders/:id/files`, `POST /diagnostics/orders/:id/cancel` |
| Visits | `POST·GET /medical-visits`, `GET·PATCH·DELETE /medical-visits/:id`, `GET /medical-visits/:id/prescriptions/print` |
| Prescriptions | `POST·GET /prescriptions`, `GET·PATCH·DELETE /prescriptions/:id`, `GET /prescriptions/:id/print` |
| Files | `POST·GET /medical-files`, `GET·DELETE /medical-files/:id`, `GET /medical-files/:id/download` |
| Patients | `GET /patients` (staff search), `GET·PATCH /patients/me`, `GET /patients/me/history`, `GET /patients/me/vitals`, `GET /patients/me/results`, `GET /patients/me/export`, `GET·PATCH /patients/:id`, `GET /patients/:id/history`, `GET /patients/:id/vitals`, `GET /patients/:id/results`, `GET /patients/:id/export` (admin) |
| Billing | `GET·POST /billing/services` (`?search=`), `PATCH /billing/services/:id`, `POST·GET /billing/invoices`, `POST /billing/invoices/preview`, `GET /billing/invoices/export.csv`, `GET /billing/invoices/:id`, `…/print`, `…/online-payments`, `POST /billing/invoices/:id/payments`, `…/refunds`, `…/void`, `…/checkout`, `…/claim/submit`, `…/claim/decision`, `…/claim/payments`, `…/claim/reopen`, `…/claim/write-off`, `GET /billing/billable-orders`, `GET /billing/claims`, `GET /billing/claims/summary`, `GET /billing/claims/export.csv`, `GET·POST /billing/insurers`, `PATCH /billing/insurers/:id`, `GET /billing/online-payments`, `GET /billing/online-payments/:id`, `POST /billing/online-payments/:id/resolve`, `GET /billing/reports/desk`, `GET /billing/reports/revenue`, `GET /billing/reports/revenue/export.csv` |
| Payments | `POST /payments/paymob/webhook` (public, HMAC-verified) |
| Clinic | `GET /clinic` (public: name, timezone, currency, languages, branches, notification channels, online payment and provider, tax rate, booking horizon), `GET /clinic/closures` (public), `POST /clinic/closures`, `PATCH·DELETE /clinic/closures/:closureId` (admin) |
| Admin | `GET·POST /admin/doctors`, `POST /admin/doctors/:id/invite`, `POST /admin/receptionists`, `POST /admin/lab-staff`, `POST /admin/admins`, `GET /admin/users`, `GET·PATCH /admin/users/:id`, `PATCH /admin/users/:id/block`, `PATCH /admin/users/:id/branch`, `POST /admin/users/:id/invite`, `POST /admin/users/:id/sessions/revoke`, `POST /admin/users/:id/2fa/reset`, `GET /admin/stats`, `GET /admin/audit-logs`, `GET /admin/audit-logs/export.csv`, `GET /admin/trash`, `POST /admin/trash/:entity/:id/restore`, `DELETE /admin/trash/:entity/:id` |
| Health | `GET /api/health/live`, `GET /api/health/ready` |

The request and response schemas of every route are in Swagger UI (`/api/docs`, JSON at
`/api/docs-json`); paginated lists are documented as `{ data: [...], meta: PageMeta }`.
Lists that filter by status accept several at once (`?status=scheduled,completed`).

## Scripts

| Script | What it does |
| --- | --- |
| `npm run env:init` | Create `.env` from `.env.example` if missing and fill empty secrets with random values |
| `npm run start:dev` | Development server with watch mode |
| `npm run build` / `npm run start:prod` | Compile to `dist/` / run the compiled app |
| `npm run lint` / `npm run lint:fix` | ESLint with type-checked rules |
| `npm run format` / `npm run format:check` | Prettier |
| `npm run typecheck` | `tsc --noEmit` over source and tests |
| `npm test` | Unit tests |
| `npm run test:e2e` | End-to-end tests (starts an in-memory MongoDB) |
| `npm run test:e2e:cov` | End-to-end tests with coverage thresholds |
| `npm run db:migrate` | Apply pending data migrations (after `build`) |
| `npm run db:indexes` | Create the indexes declared in the schemas (production runs with `MONGO_AUTO_INDEX=false`) |
| `npm run seed:admin -- --email … --password …` | Create an admin account |
| `npm run 2fa:reset -- --email …` | Turn off someone's two-factor authentication (any account, admins included) |
| `npm run seed:demo` | Fill an empty development database with demo data |
| `npm run db:explain` | Print query plans of the hot queries |
| `npm run bench` | Load-test the main endpoints of a running API |

## Testing

```bash
npm test               # unit
npm run test:e2e       # end-to-end, against an in-memory MongoDB (downloads a MongoDB binary on first run)
MONGO_TEST_URI=mongodb://localhost:27017 npm run test:e2e   # …or against a server you already run
```

Each end-to-end test file gets its own database. Email and Cloudinary are replaced with
in-memory fakes, and the app is configured exactly as in production (`configureApp`).
Set `TEST_LOG_LEVEL=error` to see server logs while debugging a failing test.
Against a MongoDB-compatible server that doesn't apply single-document updates atomically
(for example FerretDB), set `TEST_DB_NON_ATOMIC=1` to skip the four tests that rely on it.

## Project structure

```text
src/
  main.ts, app.module.ts, app.setup.ts   bootstrap; global guards, filter, pipes, Swagger
  config/                                env validation, typed env, logger options
  common/                                roles, decorators, guards, filters, pipes, i18n, utilities
  infrastructure/                        mail (SMTP/JSON, en/ar templates), sms (Twilio), whatsapp (Meta Cloud API), push (FCM), payments (Paymob), storage (Cloudinary), error reporting
  database/                              migration runner and data migrations
  cli/                                   migrate, sync-indexes, seed-admin, seed-demo, explain-queries
  modules/
    auth/          register, login, tokens, password reset, two-factor authentication, global JWT guard
    sessions/      server-side sessions and refresh-token rotation
    security/      password hashing, keyed secret hashing
    users/         accounts and the signed-in user's settings
    branches/      clinic locations (no HTTP; routes in clinic/)
    doctors/       directory, profiles, weekly schedules per branch
    patients/      patient profile data and insurance card (no HTTP)
    appointments/  slots, booking, lifecycle, check-in, waiting room (live stream), doctors' time off, care relationships (ClinicalAccessService)
    notifications/ notices by email, SMS or WhatsApp, and push; push devices
    reception/     front desk: patient search and registration (contact details, insurance card)
    medical-visits/  visits and structured vitals; prescriptions/, medical-files/
    diagnostics/   lab and imaging test catalog, orders, results and flags
    patient-records/  /patients routes: profiles, search, history, vitals, results, record export
    billing/       price list, VAT, invoices, payments and refunds, insurance claims, printable invoice, revenue report, CSV
    insurance/     insurers (no HTTP; routes in billing/)
    online-payments/  Paymob checkout and webhook
    clinic/        public clinic settings and branches
    audit/         access audit log
    admin/         staff onboarding, account fixes, statistics, trash, retention job
    reminders/     daily appointment reminders (email and text)
    health/        liveness and readiness
test/              end-to-end suites, factories and fakes
docs/              architecture, authorization matrix, ADRs, runbook, performance, baseline
```

## Deployment

The Docker image is multi-stage, runs as a non-root user, has a health check and shuts down
gracefully. With `RUN_MIGRATIONS=true` the entrypoint applies migrations and creates indexes
before starting. CI (GitHub Actions) lints, type-checks, runs all tests with coverage
thresholds, audits dependencies and builds the image; pushing a `v*.*.*` tag publishes the
image to GitHub Container Registry. Step-by-step instructions, backups and secret rotation
are in [docs/runbook.md](docs/runbook.md).

Put the API behind a reverse proxy that terminates TLS (and set `TRUST_PROXY=true`).

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| `Config validation error: "…" is required` at startup | A required variable is missing; compare with `.env.example` |
| `401 Session expired or revoked` right after login elsewhere | Password changed, account blocked, or signed out everywhere; sign in again |
| `403 Email address is not confirmed` | Use the link in the confirmation email or `POST /auth/resend-confirmation` |
| `503 File storage is not configured` | Set the three `CLOUDINARY_*` variables |
| Cloudinary refuses PDF downloads | Some accounts block PDF delivery by default: enable "Allow delivery of PDF and ZIP files" in Cloudinary → Settings → Security |
| `429 Too Many Requests` | Rate limits; tune `THROTTLE_*`/`AUTH_THROTTLE_LIMIT`, and set `TRUST_PROXY=true` behind a proxy so users aren't grouped under the proxy's IP |
| E2E tests hang on first run | mongodb-memory-server is downloading MongoDB; or set `MONGO_TEST_URI` to an existing server |
| Emails never arrive | `MAIL_TRANSPORT` is `json` (development default) — emails are only logged |
| No text messages | `SMS_PROVIDER` is `none` (default), the account has no phone number or turned texts off (`smsNotifications`) |
| `Config validation error: "DATA_ENCRYPTION_KEY" is required` after upgrading | New required secret: add it to `.env` |
| A user lost their phone and recovery codes | `POST /admin/users/:id/2fa/reset` (not for admins), or `npm run 2fa:reset -- --email …` |
| `"JWT_ACCESS_SECRET" is not allowed to be empty` (and the other two secrets) | `.env` was copied from `.env.example` without filling the secrets: run `npm run env:init` |
| `403 … must use two-factor authentication` (`details.reason: two_factor_required`) | The role is listed in `REQUIRE_2FA_ROLES`: turn two-factor on (`/users/me/2fa/setup`, then `/enable`) in that session |
| `400 The doctor's consultation fee is not set` when billing an appointment | An admin sets it with `PATCH /doctors/:id { consultationFee }`, or bill with explicit `lines` |
| `409 This appointment already has an invoice (INV-…)` | `details.invoiceId` is the existing invoice: open it; to re-issue, an admin voids it first |
| `409 … upcoming appointment(s) fall outside the new hours` / `This doctor has … upcoming appointment(s)` | `details.conflicts` lists them: move them, or repeat with `outsideHours: "keep"`/`"cancel"` (schedule) or `cancelAppointments: true` (blocking) |
| `409 Another visit now documents this appointment` on restore | The appointment was documented again after the visit was trashed; trash the newer visit first |
| An online payment shows `needs_review` | Paymob took another amount than the checkout asked for: check it in the Paymob dashboard, record the right amount at the desk or refund it there, then `POST /billing/online-payments/:id/resolve { note }` |
| `409 The invoice changed; reload and try again` | Another desk recorded a payment at the same moment; reload the invoice and repeat |
| A payment was recorded with the wrong amount or on the wrong invoice | An admin reverses it: `POST /billing/invoices/:id/refunds { amount, method, note, correction: true }`; the amount is owed again |
| `400 Patients can be checked in on the day of their appointment only` | Check-in follows the clinic's timezone (`APP_TIMEZONE`); reschedule the appointment to today first |
| WhatsApp messages never arrive | `WHATSAPP_PROVIDER=meta` needs approved templates named `<WHATSAPP_TEMPLATE_PREFIX><event>` in both languages with the exact parameters in the runbook; the log shows Meta's error |
| Pushes stop for one phone | FCM reported its token dead (it is deleted), or the session it was registered with signed out; the app registers again after sign-in |
| Paymob payments stay `pending` | Paymob can't reach `APP_URL/api/v1/payments/paymob/webhook`, or `PAYMOB_HMAC_SECRET` is wrong (the webhook answers `401`); check the callback URL in the Paymob dashboard |
| `502` on an online refund saying to check the dashboard | Paymob did not answer: the refund may have gone through. Check the transaction in Paymob: refunded → repeat the request with `doneAtProvider: true` (recorded without calling Paymob); not refunded → retry after 15 minutes |
| `409 An online refund of this invoice is in progress` | Another admin's online refund is being processed; wait for it (or 15 minutes after a timeout) |
| `409 … doctor(s) still work at this branch` / `… upcoming appointment(s) are still at this branch` | Move the doctors' weekly hours (their upcoming appointments move with them) or reschedule the appointments, then close the branch |
| `409 Results are already in for this order` | An order with results is finished, not cancelled: enter "Not performed" for the tests that won't be done |
| The live queue stops updating | The stream ended (`end` event) or the connection dropped: get a new ticket (`POST /auth/stream-ticket`) and reconnect |

## Further documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — modules, request flow, data model, diagrams
- [docs/authorization.md](docs/authorization.md) — who can do what
- [docs/adr/](docs/adr) — architecture decision records
- [docs/runbook.md](docs/runbook.md) — deploy, roll back, back up, rotate secrets
- [docs/performance.md](docs/performance.md) — indexes, query plans, load testing
- [docs/baseline.md](docs/baseline.md) — the API as inherited, before the upgrade

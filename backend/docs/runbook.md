# Operations runbook

How to deploy, check, roll back, back up and maintain the Medical Records API. Commands
assume the Docker Compose stack in this repository (`docker-compose.yml`) on one host;
the same steps apply to any container platform (the image, environment and health
endpoints are the contract).

## At a glance

| What | Where |
| --- | --- |
| Image | `ghcr.io/<owner>/<repo>:<version>` (pushed by `.github/workflows/release.yml` on `v*.*.*` tags) |
| Liveness | `GET /api/health/live` — the process is up |
| Readiness | `GET /api/health/ready` — MongoDB answers a ping; used by the image `HEALTHCHECK` |
| Logs | JSON on stdout (pino), one line per request with `req.id`, method, path (no query string) and status; no bodies, no `Authorization` header |
| Request id | `X-Request-Id` response header; the same id is in logs, error bodies (`requestId`) and audit entries |
| Data | MongoDB 8 database `medical-records` (volume `mongo-data`) |
| Files | Cloudinary, delivery type `authenticated` (no public URLs), under `CLOUDINARY_FOLDER` |
| Jobs | Appointment reminders, daily at `REMINDER_CRON`; retention (when configured), daily at `RETENTION_CRON` — both in `APP_TIMEZONE`, inside the API process |
| Webhook | `POST /api/v1/payments/paymob/webhook` — Paymob's transaction callbacks (public, HMAC-verified) |
| Live streams | `GET /api/v1/appointments/queue/stream` — long-lived Server-Sent Events connections; the proxy must not buffer them |

## 1. First deployment

1. **Host**: Docker Engine 24+ with Compose v2; a reverse proxy that terminates TLS
   (Caddy, Nginx, Traefik) in front of port `API_PORT`.
2. **Configuration**: `npm run env:init` (creates `.env` from `.env.example` and fills the
   three secrets with different random values; it never overwrites a value) and set at least:
   - `JWT_ACCESS_SECRET`, `TOKEN_HASH_SECRET`, `DATA_ENCRYPTION_KEY` — filled by `env:init`
     (or by hand: `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`)
   - `MONGO_ROOT_USERNAME`, `MONGO_ROOT_PASSWORD` (URL-safe characters)
   - `APP_URL` (public URL of the API, used in email links), `FRONTEND_URL`, `CORS_ORIGINS`
   - `MAIL_HOST`, `MAIL_PORT`, `MAIL_SECURE`, `MAIL_USER`, `MAIL_PASSWORD`, `MAIL_FROM`
   - `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`
   - `TRUST_PROXY=true` (behind the reverse proxy), `CLINIC_NAME`, `APP_TIMEZONE`,
     `DEFAULT_LANGUAGE` (`ar` for an Arabic-speaking clinic), `CURRENCY` (ISO code, default
     `EGP`; set it before the first invoice and don't change it afterwards)
   - optional text messages: `SMS_PROVIDER=twilio`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`,
     `TWILIO_FROM` (a Twilio number or a Messaging Service SID `MG…`),
     `SMS_DEFAULT_COUNTRY_CODE` (20 for Egypt)
   - optional WhatsApp, push, online payment and VAT: see section 10
   - recommended: `REQUIRE_2FA_ROLES=admin,doctor` (those roles must turn on two-factor
     authentication before they can use the API)
   - optional retention: `AUDIT_RETENTION_DAYS` (0 keeps the audit log forever; otherwise at
     least 365 — check the period your regulations require, often several years) and
     `TRASH_RETENTION_DAYS` (0 keeps trashed records until an admin purges them)
   - optional: `SENTRY_DSN`
3. **Start** (base file only — the override file is for development):

   ```bash
   docker compose -f docker-compose.yml up -d
   docker compose -f docker-compose.yml ps          # api becomes "healthy" after ~30 s
   ```

   The API container runs `db:migrate` and `db:indexes` before starting
   (`RUN_MIGRATIONS=true`), so a fresh database gets its indexes and an upgraded one its
   data migrations.
4. **First admin** (public registration only creates patients):

   ```bash
   docker compose -f docker-compose.yml exec api \
     node dist/cli/seed-admin.js --email admin@clinic.com --password 'Choose-a-strong-1'
   ```

5. **Staff accounts**: as the admin, create doctors (`POST /admin/doctors`), receptionists
   (`POST /admin/receptionists`), lab staff (`POST /admin/lab-staff`) and other admins
   (`POST /admin/admins`, confirmed with your password); each gets an email with a code to
   choose a password. Holidays: `POST /clinic/closures` (clinic-wide, every doctor).
   Ask every admin and doctor to turn on two-factor authentication
   (`POST /users/me/2fa/setup` → `enable`).
6. **Branches** (skip for a single location): `POST /branches { name, address, phone,
   mapUrl }` for each location; then each doctor's weekly windows name their branch
   (`PATCH /doctors/:id` or the doctor's `PATCH /doctors/me`, `schedule[].branchId`) and
   each receptionist gets a default branch (`PATCH /admin/users/:id/branch`).
7. **Billing set-up** (before the front desk issues invoices): set each doctor's
   consultation fee (`PATCH /doctors/:id { "consultationFee": 30000 }` — amounts are in
   the currency's minor unit, so 30000 is EGP 300.00) and enter the price list
   (`POST /billing/services { "name": "ECG", "price": 15000, "taxable": false }`). With
   insurance: the insurers (`POST /billing/insurers { name, defaultCoveragePercent }`).
   With lab/imaging: the test catalog (`POST /diagnostics/tests`, linked to price-list
   items with `billingServiceId`).

8. **Smoke test**:

   ```bash
   curl -fsS https://api.example.com/api/health/ready
   curl -fsS https://api.example.com/api/v1/doctors
   ```

   Swagger UI is off in production (`SWAGGER_ENABLED=false`); enable it only behind
   access control.

## 2. Upgrading from the original code (one-time)

The migrations under `src/database/migrations` change the data model. On an existing database:

1. **Back up first** (section 5).
2. Deploy the new image. Its entrypoint runs, in order:
   - `20260925-01` — copies accounts from `auths` into `users` (same `_id`s, so references
     stay valid), renames `password` → `passwordHash`, drops the raw-token collection
     `tokens`. **Everyone must sign in again.**
   - `20260925-02` — `appointments.date` → `startsAt`/`endsAt`/`slotKey`; doctor profiles
     lose free-text `availableTimes` and get an empty weekly schedule.
   - `20260925-03` — merges duplicate patient profiles of the same account (extras are
     kept in `patients_duplicates`) and normalizes blood types (unrecognized values are
     kept in `bloodTypeLegacy`). It **stops** if one account has two doctor profiles;
     resolve those by hand and redeploy.
   - `20260926-04` — gives every account a language (`DEFAULT_LANGUAGE`), turns text
     notifications on and two-factor authentication off.
   - `20260927-05` — sets new fields on existing documents: doctors' `consultationFee` (0,
     meaning "not set"), appointments' `checkedInAt`/`checkedInBy` and visits' `vitals`
     (none). Billing collections start empty.
   - `20260928-06` — branches, channels, insurance and tax, without changing what existing
     data means: every weekly window and appointment gets `branch: null` (no branch),
     users `branch: null`, `phoneChannel: null` (the clinic default) and
     `pushNotifications: true`, patients `insurance: null`, price-list items
     `taxable: false`, and existing invoices `taxRate`/`tax` 0, `patientShare` = total, no
     coverage, claim or order, lines not taxable, payments from the patient, and
     `amountCredited` — the part of past refunds that settled the invoice, computed
     exactly as the previous release did.
   - `db:indexes` — creates all declared indexes, including the unique ones.

   The release also **requires a new secret**, `DATA_ENCRYPTION_KEY`: add it to `.env` before
   deploying, or the app refuses to start.
3. After the upgrade:
   - Each doctor sets a weekly schedule (`PATCH /doctors/me`) — until then they have no
     bookable slots.
   - Existing doctor accounts that never had a usable password: send an invitation
     (`POST /admin/doctors/:id/invite`).
   - Verify, then drop the old collection manually: `db.auths.drop()`.
   - Billing set-up as in section 1, step 6.

Migrations are recorded in the `migrations` collection and never run twice. A lock in
`migration_locks` stops two containers from migrating at the same time; a lock older
than 10 minutes is taken over.

## 3. Routine deployment

```bash
git tag v1.4.0 && git push --tags            # CI publishes ghcr.io/<owner>/<repo>:1.4.0
```

On the host, pin the version in `docker-compose.yml` (`image: ghcr.io/<owner>/<repo>:1.4.0`,
remove `build: .`) and:

```bash
docker compose -f docker-compose.yml pull api
docker compose -f docker-compose.yml up -d api
docker compose -f docker-compose.yml logs -f api   # watch migrations and startup
```

On `SIGTERM` the API stops accepting connections, finishes in-flight requests and closes
MongoDB (graceful shutdown); Compose waits 10 s by default (`stop_grace_period`).

Migrations are additive and written to be backward compatible with the previous release
wherever possible; a migration that is not is called out in the release notes and needs
a backup before deploying.

**Release with migration 07 (`20261003-07-accounts-results-claims`).** Take a backup first.
The migration drops two indexes whose options change — `users.email_1` (becomes unique
**and sparse**, so patients registered without an email can exist) and
`medicalvisits.appointment_1` (no longer unique; `appointmentKey` now allows one active
visit per appointment) — and `db:indexes` recreates them. Run them in this order (the
entrypoint does, with `RUN_MIGRATIONS=true`): `db:migrate`, then `db:indexes`. Until
`db:indexes` has run, two accounts could in theory be given the same email; deploy at a
quiet time. Rolling back to the previous release after this migration works (the fields
it adds are ignored by older code), but the previous release expects the old unique
`appointment_1` index: recreate it with `db.medicalvisits.createIndex({ appointment: 1 },
{ unique: true, sparse: true })` only if no appointment has two visits (one in the trash).

## 4. Rolling back

1. Redeploy the previous tag: set the image back to the previous version and
   `docker compose -f docker-compose.yml up -d api`.
2. Data migrations are not reversed automatically. If the release you are leaving applied
   a migration the previous version can't read, restore the backup taken before the
   deploy (section 5). The three initial migrations are **not** readable by the original
   code — rolling back past them means restoring the pre-upgrade backup.
3. Indexes added by a newer release are harmless to older ones; `db:indexes` reports
   (does not drop) indexes that are no longer declared.

## 5. Backups and restore

MongoDB holds all data except file contents, which live in Cloudinary.

**Back up** (daily, and before every deploy that contains a migration):

```bash
docker compose -f docker-compose.yml exec -T mongodb sh -c \
  'mongodump --archive --gzip -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" \
   --authenticationDatabase admin --db medical-records' > backup-$(date +%F).archive.gz
```

Store backups encrypted and off the host; they contain medical data. Keep at least 30
daily copies (or what your data-protection rules require).

**Restore** (into an empty or replaced database):

```bash
docker compose -f docker-compose.yml stop api
docker compose -f docker-compose.yml exec -T mongodb sh -c \
  'mongorestore --archive --gzip --drop -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" \
   --authenticationDatabase admin --nsInclude "medical-records.*"' < backup-2026-09-24.archive.gz
docker compose -f docker-compose.yml start api
```

Test a restore at least once a quarter on a separate machine.

**Files**: Cloudinary keeps assets until they are purged from the trash
(`DELETE /admin/trash/medical-files/:id`). Use Cloudinary's backup feature if you need
point-in-time copies of files.

## 6. Rotating secrets

| Secret | Effect of rotating | Steps |
| --- | --- | --- |
| `JWT_ACCESS_SECRET` | Current access tokens stop working; clients refresh silently (refresh tokens are unaffected) | Change in `.env`, `up -d api` |
| `TOKEN_HASH_SECRET` | All refresh tokens, pending email confirmations, reset codes, invitations and **recovery codes** become invalid, and pending two-factor sign-ins fail: **everyone signs in again** | Change in `.env`, `up -d api`; tell users; users with 2FA create new recovery codes |
| `DATA_ENCRYPTION_KEY` | Stored two-factor secrets can no longer be read: sign-in with 2FA fails with 503 until each account is reset | Avoid. If it leaked: set a new key, then `npm run 2fa:reset -- --email …` for every account with 2FA and ask them to set it up again |
| `MONGO_ROOT_PASSWORD` | Database credentials | `db.changeUserPassword("<user>", "<new>")` in `mongosh` as that user, then update `.env` and `up -d` |
| SMTP password | Emails fail until updated (failures are logged; requests still succeed) | Update `MAIL_PASSWORD`, `up -d api` |
| Cloudinary API secret | Uploads and download links fail until updated | Rotate in Cloudinary, update `CLOUDINARY_API_SECRET`, `up -d api` |
| Twilio auth token | Texts fail until updated (failures are logged; requests still succeed) | Rotate in Twilio, update `TWILIO_AUTH_TOKEN`, `up -d api` |
| WhatsApp access token | WhatsApp messages fail (logged); with SMS enabled they are **not** re-sent by SMS | Generate a new system-user token in Meta Business, update `WHATSAPP_ACCESS_TOKEN`, `up -d api` |
| FCM service-account key | Pushes fail (logged) | Create a new key in Google Cloud → IAM → Service accounts, update `FCM_CLIENT_EMAIL`/`FCM_PRIVATE_KEY`, `up -d api`, then delete the old key |
| Paymob secret key | Checkouts and online refunds fail until updated | Rotate in Paymob → Developers → API keys, update `PAYMOB_SECRET_KEY` (and `PAYMOB_PUBLIC_KEY`), `up -d api` |
| Paymob HMAC secret | Callbacks answer `401` until updated: online payments stay pending | Rotate in Paymob, update `PAYMOB_HMAC_SECRET` **at the same moment**, `up -d api`; Paymob retries callbacks, and payments that stayed pending can be recorded at the desk with the transaction id |

To sign out one user everywhere (for example a lost phone), block and unblock the
account (`PATCH /admin/users/:id/block`) or ask them to use "sign out everywhere"
(`POST /auth/logout-all`). A password reset also revokes all of the user's sessions.

## 7. Monitoring and logs

- **Health**: point your uptime monitor at `/api/health/ready`. `503` means MongoDB is
  unreachable; the response body names the failing check.
- **Logs**: `docker compose -f docker-compose.yml logs -f --since 1h api`. Each line is
  JSON; filter with `jq`:

  ```bash
  docker compose logs --no-log-prefix api | jq 'select(.level >= 50)'        # errors
  docker compose logs --no-log-prefix api | jq 'select(.req.id == "<id>")'   # one request
  ```

  A user reporting an error can quote the `requestId` from the error body.
- **Errors**: with `SENTRY_DSN` set, unexpected errors (HTTP 500) are sent to Sentry with
  the request id and route only — no bodies, headers, user data or patient data.
- **Reminders**: each run logs `Appointment reminders: {"sent":…,"failed":…,"skipped":…}`; a failed send is released and retried by the next run that covers the same day. The default `REMINDER_CRON` runs once (18:00); to get retries, run it several times a day, for example `0 9-20 * * *` — each appointment is still emailed once. Set
  `REMINDERS_ENABLED=false` on all but one instance if you run several replicas (sends
  are also de-duplicated per appointment in the database).
- **Text messages**: failures are logged as `Text message to +2010*****567 failed: HTTP …,
  Twilio error …` (numbers are masked in production). Look the error code up in Twilio's
  console; 21211 = invalid number, 21610 = the recipient opted out.
- **Audit**: who read or changed patient data — `GET /admin/audit-logs?patientId=&actorId=&from=&to=`.
  Record exports are logged with action `export`; billing actions with `create`,
  `payment`, `refund` and `void` on entity `invoice`.
- **Money**: `GET /billing/reports/revenue?from=&to=` (admin) — compare `received` per
  method with the cash drawer and the card terminal's end-of-day report every evening;
  `online` with Paymob's transactions report. `overpaid` > 0 means an online payment
  arrived after the patient paid at the desk: refund it (online, with its transaction id).
  `…/export.csv?by=` gives each table as a spreadsheet.
- **WhatsApp / push**: failures are logged per message (`WhatsApp message … failed`,
  `Push to … failed`); dead FCM tokens are deleted automatically.
- **Live streams**: each open waiting-room screen is one long HTTP connection; they end on
  their own after an hour and on sign-out, and are closed at shutdown.

## 8. Common incidents

| Symptom | Check | Fix |
| --- | --- | --- |
| Container restarts, `Config validation error` in logs | A required variable is missing or invalid | Fix `.env`, `up -d api` |
| Readiness `503` | `docker compose ps mongodb`, disk space (`df -h`) | Restart MongoDB; free disk; restore if the volume is damaged |
| `Another migration run holds the lock` | Two containers started at once | Wait 10 minutes or delete the lock: `db.migration_locks.deleteMany({})` once no migration is running |
| Migration `Duplicate doctor profiles…` | Listed profile ids | Keep one profile per account (move references by hand), redeploy |
| Many `429` responses | Everyone shares the proxy's IP | Set `TRUST_PROXY=true`; tune `THROTTLE_LIMIT` / `AUTH_THROTTLE_LIMIT` |
| Emails not delivered | Logs show `Failed to send "…" to …`, or `[json transport, not delivered]` | Check SMTP settings and provider limits; `MAIL_TRANSPORT` must be `smtp` |
| Uploads answer `503` | `CLOUDINARY_*` unset | Set the three variables |
| PDF download links refused by Cloudinary | Account setting | Cloudinary → Settings → Security → "Allow delivery of PDF and ZIP files" |
| A user is locked out of password reset | 5 wrong codes lock the code | They request a new code (`POST /auth/forgot-password`, at most one per minute) |
| `429 Too many wrong codes` at the two-factor step | Five attempts without a valid code | Wait 15 minutes; check the phone's clock is automatic |
| A user lost the phone and the recovery codes | Verify who is asking | Admin: `POST /admin/users/:id/2fa/reset` with the admin's password; for an admin account: `docker compose exec api node dist/cli/reset-two-factor.js --email …` |
| `503 Two-factor authentication is unavailable` | `DATA_ENCRYPTION_KEY` changed | Restore the previous key, or reset 2FA for the affected accounts |
| No text messages | `SMS_PROVIDER`, account phone number, `smsNotifications` | Set Twilio variables; numbers are converted with `SMS_DEFAULT_COUNTRY_CODE` |
| A doctor's time off is refused with 409 | Appointments already booked in the period | Move them, or repeat with `cancelAppointments: true` (patients are notified) |
| `400 The doctor's consultation fee is not set` | `GET /doctors/:id` shows `consultationFee: 0` | Admin: `PATCH /doctors/:id { consultationFee }`, or bill with explicit `lines` |
| An invoice was issued by mistake | Nothing paid on it? | Admin: `POST /billing/invoices/:id/void { reason }` (refund payments first); the appointment can then be billed again |
| A payment was recorded with the wrong amount or on the wrong invoice | The invoice's `payments` list | Admin: `POST /billing/invoices/:id/refunds { amount, method, note, correction: true }` for the amount recorded by mistake — it is owed again and leaves the day's money received. Payments are never edited or deleted |
| Money was given back to a patient | Reason | Admin: `POST /billing/invoices/:id/refunds { amount, method, note }` — not owed again; to cancel the invoice altogether, refund everything, then void |
| An online payment was refused with `409 already recorded` | The gateway retried its webhook | Nothing to do: the first delivery was recorded |
| `409 The invoice changed; reload and try again` | Two desks on the same invoice | Reload the invoice; the other desk's payment is already there |
| A patient can't be checked in (`400 … on the day of their appointment only`) | `APP_TIMEZONE`, the appointment date | Reschedule it to today first; check the server's timezone setting, not the clock |
| WhatsApp messages rejected (`132001` template does not exist, `132000` wrong number of parameters) | The template's name, language and body in WhatsApp Manager | Create and get approved `<prefix><event>` in `en` and `ar` with exactly the parameters in section 10 |
| Online payments stay `pending` | The webhook's logs (`401` = wrong HMAC secret; nothing = Paymob can't reach `APP_URL`) | Fix `PAYMOB_HMAC_SECRET` / the callback URL; record a paid transaction at the desk with its id (`method: online, reference`) if needed |
| Online refund answered `502` "check the transaction in the payment provider's dashboard" | Paymob didn't answer in time | Look the transaction up in Paymob (section 10, "Refunds") before doing anything else |
| `409 An online refund of this invoice is in progress` | Another online refund is being processed (or one timed out less than 15 minutes ago) | Wait; see the row above |
| Closing a branch refused with `409` | `details.doctors` / `details.appointments` | Move those doctors' weekly hours (their upcoming appointments move with them and the patients are told), or reschedule/cancel the listed appointments |
| A patient says the reminder sent them to the wrong branch | The appointment's `branch`, the doctor's weekly hours | Upcoming appointments follow the hours automatically; an appointment outside the new hours keeps its branch: reschedule it |
| Waiting-room screens freeze | Browser console: the stream ended or the connection dropped | The screen must fetch a new ticket (`POST /auth/stream-ticket`) and reconnect; check the proxy doesn't buffer `text/event-stream` |
| A lab order can't be cancelled (`409 Results are already in`) | Some tests have results | Enter "Not performed" (with a comment) for the remaining tests: the order completes and keeps its results |
| Staff get `403 … must use two-factor authentication` | `REQUIRE_2FA_ROLES` names their role | They turn it on (`POST /users/me/2fa/setup`, then `/enable`) in that session; a lost phone: `POST /admin/users/:id/2fa/reset`, after which they set it up again at the next sign-in |
| A doctor is leaving | Upcoming appointments | `PATCH /admin/users/:id/block { blocked: true }` lists them (`409`); move them to another doctor, or repeat with `cancelAppointments: true, reason` (the patients are told) |
| A doctor's new hours are refused with `409` | `details.conflicts` | Move those appointments, or repeat with `outsideHours: "keep"` (they stay as booked) or `"cancel"` (cancelled, patients told) |
| A holiday must be added after bookings were made | `POST /clinic/closures` answers `409` with the bookings | Repeat with `cancelAppointments: true` (patients told), or move them first |
| A user lost a phone (still signed in there) | `GET /admin/users/:id` | `POST /admin/users/:id/sessions/revoke` signs them out everywhere and forgets the phone's push registration |
| A patient's email was typed wrong | Activated? (`accountActivated`) | Not yet: the desk fixes it (`PATCH /reception/patients/:id { email }`, a new invitation goes out). Already in use: an admin (`PATCH /admin/users/:id { email }`); the old address is told and the user signs in again |
| An online payment shows `needs_review` | `GET /billing/online-payments?status=needs_review`: `amount` vs `reportedAmount` | Look it up in the Paymob dashboard; record what was really paid at the desk (`method: online`, the transaction id) or refund it there; then `POST /billing/online-payments/:id/resolve { note }` |
| An insurer payment was entered on the wrong claim | The invoice's `payments` (payer `insurer`) | `POST /billing/invoices/:id/claim/payments { amount, method, correction: true, note }`, then record it on the right invoice |
| An insurer reconsiders a rejected claim | | `POST …/claim/reopen { note }` (the declined part comes off the patient; anything they paid for it shows as `overpaid`), then decide again |
| An insurer will never pay the rest | | `POST …/claim/write-off { note }` (absorbed by the clinic, shown as `writtenOff` in revenue) or with `chargePatient: true` (moved to the patient, who is told) |
| A visit was written on the wrong appointment | | Trash it (`DELETE /medical-visits/:id`); the appointment can be documented again. Restoring the trashed one later is refused while another visit documents the appointment |
| The till doesn't match at closing | `GET /billing/reports/desk?date=` (per cashier and method, with every entry) | Compare `cash` net with the drawer; a wrong entry is reversed by an admin with a `correction` |

## 9. Data protection notes

- Patient data is readable only by the patient, doctors who treat them and admins; the
  front desk sees contact details and the appointment book only. Every read and change is
  written to `auditlogs`.
- Require two-factor authentication for admins and doctors: `REQUIRE_2FA_ROLES=admin,doctor`.
- Lab staff see orders (tests, patient name, the doctor's notes) and enter results; they
  can't read visits, prescriptions or the rest of the record. Result files stay hidden from
  the patient until the order is complete, like the results.
- Emails, texts, WhatsApp messages and pushes contain the doctor's name, the appointment
  time and place (payment receipts: the invoice number and amounts), never diagnoses,
  prescriptions or results — "your results are ready" says only that.
- WhatsApp messages go through Meta and pushes through Google (FCM); both are processors
  of the phone number / device token and the message text. Mention them in the clinic's
  privacy notice. Paymob receives the patient's name, email and phone for the checkout,
  never medical data.
- A patient can download their whole record (`GET /patients/me/export`); a request made at
  the desk or in writing is handled by an admin with `GET /patients/:id/export`. Both are
  audited. The printable page contains medical data: hand it only to the patient. Keep the
  audit collection for as long as your regulations require; it is append-only from the API.
  `AUDIT_RETENTION_DAYS` (0 by default: forever) deletes older entries daily and records
  each deletion in the log itself.
- Deleted appointments, visits, prescriptions and files go to the trash
  (`GET /admin/trash`) and can be restored; purging a file also deletes it from
  Cloudinary, and purging a visit deletes its prescriptions, files and lab orders.
  `TRASH_RETENTION_DAYS` (0 by default) purges records left in the trash that long.
- Sessions expire and are removed automatically (TTL index) after
  `REFRESH_TOKEN_TTL_DAYS`.
- Never enable `LOG_LEVEL=debug` or `trace` in production for long: debug logs are still
  redacted, but volume grows quickly.

## 10. Integrations: WhatsApp, push, online payment, VAT

### WhatsApp (Meta Cloud API)

1. In Meta Business: a WhatsApp Business Account, a verified phone number (its **phone
   number id**) and a system user with the `whatsapp_business_messaging` permission and a
   permanent **access token**.
2. In WhatsApp Manager, create one **Utility** template per event, named
   `<WHATSAPP_TEMPLATE_PREFIX><event>` (default prefix `clinic_`), in **English (`en`)
   and Arabic (`ar`)**, with exactly these body parameters, in this order:

   | Event (template `clinic_…`) | Parameters | English body (suggested) |
   | --- | --- | --- |
   | `appointment_booked` | {{1}} clinic, {{2}} doctor, {{3}} date and time, {{4}} place | {{1}}: your appointment with Dr. {{2}} is confirmed for {{3}} at {{4}}. |
   | `appointment_cancelled` | {{1}} clinic, {{2}} doctor, {{3}} date and time | {{1}}: your appointment with Dr. {{2}} on {{3}} was cancelled. |
   | `appointment_rescheduled` | {{1}} clinic, {{2}} doctor, {{3}} new date and time, {{4}} place | {{1}}: your appointment with Dr. {{2}} moved to {{3}} at {{4}}. |
   | `appointment_place_changed` | {{1}} clinic, {{2}} doctor, {{3}} date and time, {{4}} new place | {{1}}: your appointment with Dr. {{2}} on {{3}} keeps its time and is now at {{4}}. |
   | `appointment_reminder` | {{1}} clinic, {{2}} doctor, {{3}} date and time, {{4}} place | {{1}}: reminder of your appointment with Dr. {{2}} on {{3}} at {{4}}. |
   | `payment_received` | {{1}} clinic, {{2}} amount, {{3}} invoice number, {{4}} balance | {{1}}: we received {{2}} for invoice {{3}}. Balance: {{4}}. |
   | `balance_due` | {{1}} clinic, {{2}} amount now owed, {{3}} invoice number | {{1}}: your insurer did not cover part of invoice {{3}}; {{2}} is now due. |
   | `results_ready` | {{1}} clinic | {{1}}: your test results are ready. Sign in to your account to see them. |
   | `payment_refunded` | {{1}} clinic, {{2}} amount, {{3}} invoice number | {{1}}: we refunded {{2}} from invoice {{3}}. |
   | `invoice_voided` | {{1}} clinic, {{2}} invoice number | {{1}}: invoice {{2}} was cancelled; nothing is owed on it. |

   Arabic bodies take the same parameters (for example `{{1}}: تم تأكيد موعدك مع د. {{2}}
   يوم {{3}} في {{4}}.`). "Place" is `Branch — address`, or the clinic name without
   branches. A template must be **approved** before it can be sent; until then Meta
   answers error 132001 and the message is only logged as failed.
3. Set `WHATSAPP_PROVIDER=meta`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`
   (`WHATSAPP_API_VERSION`, `WHATSAPP_TEMPLATE_PREFIX` if different) and choose
   `DEFAULT_PHONE_CHANNEL` (`sms` or `whatsapp`). Users choose their own channel with
   `PATCH /users/me { phoneChannel }`; when their channel is off, the other one is used.
4. Test in development with `WHATSAPP_PROVIDER=log` (messages are written to the log).

### Push notifications (Firebase Cloud Messaging)

1. Firebase project → the mobile/web apps registered; Google Cloud → IAM → Service
   accounts → a key (JSON) for a service account with the **Firebase Cloud Messaging API
   Admin** role.
2. Set `PUSH_PROVIDER=fcm`, `FCM_PROJECT_ID`, `FCM_CLIENT_EMAIL`, `FCM_PRIVATE_KEY` (the
   key's `private_key`, on one line with `\n` escapes).
3. The apps call `POST /users/me/devices { token, platform }` after every sign-in and
   `DELETE /users/me/devices?token=` on sign-out. Pushes carry `data.type`
   (`appointment`, `invoice`, `results`) and `data.id` for deep links.

### Online payment (Paymob)

1. Paymob dashboard → Developers: the **secret key**, **public key** and **HMAC secret**;
   the **integration ids** to offer (card, mobile wallet…).
2. Set `PAYMENT_PROVIDER=paymob`, `PAYMOB_SECRET_KEY`, `PAYMOB_PUBLIC_KEY`,
   `PAYMOB_HMAC_SECRET`, `PAYMOB_INTEGRATION_IDS` (comma-separated),
   `PAYMOB_API_URL` (default `https://accept.paymob.com`; Paymob gives another base URL for
   some regions) and `PAYMENT_CHECKOUT_TTL_MINUTES`.
3. `APP_URL` must be the API's public HTTPS URL: checkouts tell Paymob to call
   `APP_URL/api/v1/payments/paymob/webhook` (set the same URL as the transaction
   processed callback in the integration if Paymob asks for one). The patient comes back
   to `FRONTEND_URL/payments/result?paymentId=<id>`; that page polls
   `GET /billing/online-payments/:id` until it is `succeeded` or `failed`.
4. Test with Paymob's test integration and test cards before switching to live keys.

**Refunds.** An admin refunds an online payment with
`POST /billing/invoices/:id/refunds { amount, method: "online", reference: <transaction id>, note }`.
The invoice is locked, Paymob is asked, and the refund is recorded when Paymob confirms.
If Paymob refuses, nothing changes. If Paymob **does not answer**, the API answers `502`
and keeps the lock for 15 minutes: open the transaction in the Paymob dashboard.
- Refunded there: record it without calling Paymob again — the same request with
  `"doneAtProvider": true` (allowed at once; it clears the hold).
- Not refunded: try again after the 15 minutes.

A refund made directly in the Paymob dashboard (not through the API) is recorded the same
way, with `doneAtProvider: true`.

**Mistakes.** An online payment recorded on the wrong invoice is reversed with
`correction: true`, `method: "online"` and its transaction id as `reference` (no money
moves); the transaction can then be recorded on the right invoice.

### VAT

`TAX_RATE_PERCENT` (for example `14`) applies to price-list items marked
`taxable: true`, after their share of any discount; consultations and free lines are not
taxed unless marked. `CLINIC_TAX_ID` is printed on invoices. Invoices keep the rate they
were issued with, so changing the rate affects new invoices only.

### Insurance claims (daily routine)

1. `GET /billing/claims?status=pending` → send them to the insurer →
   `POST /billing/invoices/:id/claim/submit { reference }`.
2. The insurer's answer → `POST …/claim/decision { approvedAmount, note }` (what it
   declines moves to the patient, who is told what they now owe). An appeal accepted for
   review → `POST …/claim/reopen { note }`, then a new decision.
3. The insurer's transfer → `POST …/claim/payments { amount, method, reference }`; a
   transfer entered on the wrong claim → the same route with `correction: true`.
4. What the insurer will never pay → `POST …/claim/write-off { note }` (absorbed) or with
   `chargePatient: true` (the patient owes it and is told).
5. `GET /billing/claims/summary?insurerId=` gives the totals by claim status;
   `GET /billing/claims/export.csv?insurerId=` the insurer's statement as a spreadsheet;
   `GET /billing/insurers` (as an admin) each insurer's insured patients, open claims and
   amount due; `GET /billing/reports/revenue` claimed, approved, paid, due, declined and
   written off per insurer.

### Closing the till (daily routine)

Each receptionist opens `GET /billing/reports/desk` at the end of the day: the money they
took, refunded and corrected, per method, with every entry. An admin sees every cashier
(or one, with `cashierId`) and any day (`date=YYYY-MM-DD`, clinic timezone).

### Retention

With `TRASH_RETENTION_DAYS` and/or `AUDIT_RETENTION_DAYS` set, the API purges trashed
records and old audit entries every day at `RETENTION_CRON` (up to 500 records of each kind
per run; the next run continues). The log shows `Retention: purged … deleted …`, and the
audit log keeps an entry for each deletion of audit entries (actor
`000000000000000000000000`). Take backups before turning it on: purged data is gone.


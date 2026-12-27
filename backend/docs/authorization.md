# Authorization

Who can do what, route by route. The rules are enforced in three places:

1. **`JwtAuthGuard`** (global): every route needs a valid access token whose session is
   still active, unless the route is marked `@Public()`. Failure → **401**. For roles
   listed in `REQUIRE_2FA_ROLES`, a session signed in without a second factor reaches only
   the routes marked `@AllowWithoutTwoFactor()` (two-factor setup, `GET /users/me`,
   sign-out) until two-factor authentication is on. Failure → **403** with
   `details: { reason: "two_factor_required" }`.
2. **`RolesGuard`** (global): routes marked `@Roles(...)` reject other roles. Failure → **403**.
   Every route that returns clinical data names its roles explicitly, so a new role can't
   reach it by accident (lab staff, added after the others, get 403 everywhere they aren't
   named).
3. **Services**: scope rules below. A resource outside the caller's scope answers **404**
   (not 403), so ids cannot be probed to learn that a record exists. List endpoints also
   refuse any role other than patient, doctor and admin (`assertClinicalRole`); the lab's
   order routes are the one exception. Invoices follow the same rule: outside the caller's
   scope answers 404.

The core rule for clinical data lives in `ClinicalAccessService`:

> A patient's record (profile, history, visits, prescriptions, files, lab and imaging
> orders and results) can be read by
> **the patient**, by **a doctor who treats them** — who has a *scheduled* or *completed*
> appointment with them — and by **admins**. A no-show does not count: the doctor never saw
> the patient. **Receptionists never read clinical data. Lab staff see lab and imaging
> orders and nothing else.**

One exception: **a doctor keeps access to the visits and prescriptions they wrote, and
anyone keeps access to the files they uploaded**, even after the care relationship ends
(for example when the patient cancels their only appointment). Clinicians must be able to
review and correct their own entries.

Records in the trash are invisible to everyone except admins (`/admin/trash`). Trashing a
visit also hides its prescriptions, files and lab orders; restoring it brings them back;
purging it deletes them for good, stored files included. A trashed visit no longer holds
its appointment, so the doctor can document the appointment again; restoring the old
visit is then refused (`409`) until the new one is trashed.

Patients see the results of a lab or imaging order only once the whole order is complete
(every test has a result); until then they see the order without results — in the order
itself, their history, the results trend and any record export, including one an admin
produces for them. **Result files** uploaded for an order (`POST /diagnostics/orders/:id/files`)
or attached to a result are held back the same way: they don't appear in the patient's file
list, history or export and `GET`/download answer 404 for the patient until the order is
complete (or cancelled).

It is verified by `test/authorization.e2e-spec.ts` (8 actors × 42 routes = 336 cases).

## Roles

| Role | Created by | In short |
| --- | --- | --- |
| Patient | Self-registration, or the front desk (with or without an email) | Own appointments, own record (with vitals, completed results and export), own invoices (and paying them online), own notification channels and push devices |
| Doctor | An admin | Own weekly hours (per branch), time off and waiting room; records of the patients they treat, including vitals; lab and imaging orders on the visits they wrote, and their results; alerts when a patient moves or cancels, or the lab enters a critical value. No billing |
| Receptionist | An admin, optionally attached to a branch | The appointment book of every doctor, check-in and the waiting room, patients' contact details and insurance cards, doctors' time off, invoices, payments, online checkouts, their own till (desk report) and CSV exports of invoices and appointments |
| Lab | An admin (`POST /admin/lab-staff`), optionally attached to a branch | The lab and imaging work list (orders with the test names, the patient's name and the doctor's notes), the test catalog, entering results and uploading result files. Can't cancel orders and reads nothing else clinical |
| Admin | CLI (`seed:admin`), or another admin (with their password) | Everything, including users, branches, closures, trash, statistics, the audit log, the price list, consultation fees, insurers and claims, the test catalog, refunds, voids, online payments needing review, the revenue report and every CSV export |

## Public routes

| Route | Notes |
| --- | --- |
| `POST /auth/register` | Always creates a **patient** (a `role` field is rejected). An email that already has an account gets the same answer; the owner is emailed instead |
| `GET /auth/confirm-email`, `POST /auth/resend-confirmation` | Identical answers for known and unknown emails |
| `POST /auth/login`, `POST /auth/refresh` | Strict rate limit. A wrong refresh secret is refused without touching the session; only replaying the token that was just rotated out revokes it. The answer says `twoFactorSetupRequired` when the role must use two-factor and it isn't on |
| `POST /auth/login/2fa` | Second sign-in step: a challenge token from `/auth/login` plus an authenticator or recovery code |
| `POST /auth/forgot-password`, `POST /auth/reset-password` | Identical answers for known and unknown emails; one new code per minute per account; 5 attempts per code, counted atomically |
| `GET /doctors`, `GET /doctors/specializations`, `GET /doctors/:id`, `GET /doctors/:id/slots` | Directory data only: name, specialty, bio, schedule, slot availability, away periods (doctor leave or clinic closure, without the reason). No email or phone |
| `GET /clinic` | Clinic name, timezone, currency, languages, active branches, which notification channels are on, whether online payment is available and through which provider, the VAT rate and the booking horizon |
| `GET /clinic/closures` | Upcoming clinic-wide closures (holidays) |
| `GET /branches` | Active branches: name, address, phone, map link |
| `POST /payments/paymob/webhook` | Paymob's transaction callback. No token: the HMAC-SHA512 signature (`PAYMOB_HMAC_SECRET`) is checked, `401` when wrong. Only the amount and currency of a checkout the clinic opened are recorded, once per transaction; any other amount is kept as `needs_review` for an admin |
| `GET /api/health/live`, `GET /api/health/ready` | |

## Signed-in routes

P = patient, D = doctor, R = receptionist, L = lab, A = admin. "Own" means the caller's own record.

| Route | P | D | R | L | A | Scope rules |
| --- | --- | --- | --- | --- | --- | --- |
| `GET·PATCH /users/me`, `PATCH /users/me/password`, sessions | ✓ | ✓ | ✓ | ✓ | ✓ | Own account; role and email cannot be changed. `GET` also works while two-factor setup is required; profile changes are audited |
| `POST /users/me/2fa/setup·enable·disable·recovery-codes` | ✓ | ✓ | ✓ | ✓ | ✓ | Own account; setup and disable ask for the password again. Roles in `REQUIRE_2FA_ROLES` can't disable it |
| `POST /auth/logout`, `POST /auth/logout-all` | ✓ | ✓ | ✓ | ✓ | ✓ | Own sessions; the devices registered on them are forgotten |
| `POST /auth/stream-ticket` | ✓ | ✓ | ✓ | ✓ | ✓ | A one-minute ticket for opening a live stream with `?ticket=` (browsers' EventSource can't send headers). Signed with its own key, bound to the session, accepted **only** on routes marked for it (the live queue); an access token isn't a ticket and a ticket isn't an access token |
| `GET·POST·DELETE /users/me/devices` | ✓ | ✓ | ✓ | ✓ | ✓ | Own push devices. A token registered by another account moves to the new one; a device is removed as soon as its session ends |
| `GET·PATCH /doctors/me` | | ✓ | | | | Own profile and weekly schedule. New hours that leave upcoming appointments outside them answer `409` (`details.conflicts`) unless `outsideHours` is `keep` or `cancel` |
| `GET·POST /doctors/me/time-off`, `PATCH·DELETE …/:timeOffId` | | ✓ | | | | Own time off; a period (new or moved) over booked appointments answers `409` unless `cancelAppointments` |
| `GET·POST /doctors/:id/time-off`, `PATCH·DELETE …/:timeOffId` | | | ✓ | | ✓ | Any doctor, same rule |
| `POST /clinic/closures`, `PATCH·DELETE /clinic/closures/:closureId` | | | | | ✓ | Clinic-wide closures, for every doctor; same conflict rule |
| `PATCH /doctors/:id` | | | | | ✓ | Includes the consultation fee and the weekly hours (same `outsideHours` rule) |
| `POST /appointments` | ✓ | | ✓ | | ✓ | Patients book for themselves; staff must pass `patientId`. Up to `BOOKING_HORIZON_DAYS` ahead |
| `GET /appointments` | ✓ | ✓ | ✓ | | ✓ | P: own. D: own (day view with `from`/`to`). R, A: all, filter by doctor/patient/branch and one or more statuses |
| `GET /appointments/queue` | | ✓ | ✓ | | ✓ | Today's waiting room (clinic timezone). D: own. R: their branch by default, or `branchId` (an id or `all`) and `doctorId`. A: all, or filtered |
| `GET /appointments/queue/stream` | | ✓ | ✓ | | ✓ | The same, live (Server-Sent Events), with an access token or a stream ticket. The session is re-checked at every refresh: the stream ends (`end` / `signed_out`) once it is revoked, and after an hour in any case |
| `GET /appointments/export.csv` | | | ✓ | | ✓ | The appointment book with the list's filters; audited |
| `GET /appointments/:id` | ✓ | ✓ | ✓ | | ✓ | P: own. D: own. R, A: any. Shows `cancelledBy` (`patient` or `clinic`) |
| `PATCH /appointments/:id` (reschedule) | ✓ | | ✓ | | ✓ | P: own, scheduled, not within `CANCELLATION_CUTOFF_HOURS`; the doctor is alerted |
| `POST /appointments/:id/cancel` | ✓ | ✓ | ✓ | | ✓ | P: own, before the cut-off (the doctor is alerted). D: own. R, A: any. The patient is notified unless they cancelled it themselves |
| `POST /appointments/:id/complete`, `…/no-show` | | ✓ | | | ✓ | D: own. Only once the appointment has started |
| `POST·DELETE /appointments/:id/check-in` | | | ✓ | | ✓ | Scheduled appointments of today (clinic timezone) only; undo is refused once the appointment is no longer scheduled |
| `DELETE /appointments/:id` | | | | | ✓ | Soft delete (trash); an upcoming scheduled appointment's patient is told |
| `POST /appointments/:id/visit` | | ✓ | | | | The appointment's doctor, once it has started; again after the first visit was trashed |
| `POST /medical-visits` | | ✓ | | | | For a patient the doctor treats |
| `GET /medical-visits` | ✓ | ✓ | | | ✓ | P: own. D: `patientId` of a patient they treat, otherwise visits they wrote. A: all. Every listing is audited |
| `GET /medical-visits/:id` | ✓ | ✓ | | | ✓ | Clinical read rule |
| `GET /medical-visits/:id/prescriptions/print` | ✓ | ✓ | | | ✓ | Every prescription of the visit on one page (`?lang=en|ar`, default the patient's language); clinical read rule |
| `PATCH /medical-visits/:id` | | ✓ | | | | Author only |
| `DELETE /medical-visits/:id` | | ✓ | | | ✓ | D: author. A: any. Soft delete |
| `POST /prescriptions` | | ✓ | | | | On a visit the doctor wrote; doctor and patient are taken from the visit |
| `GET /prescriptions`, `GET /prescriptions/:id`, `…/print` | ✓ | ✓ | | | ✓ | Clinical read rule (`…/print?lang=en|ar`) |
| `PATCH /prescriptions/:id` | | ✓ | | | | Prescribing doctor only |
| `DELETE /prescriptions/:id` | | ✓ | | | ✓ | D: prescribing doctor. A: any. Checked **before** anything changes |
| `POST /medical-files` | | ✓ | | | ✓ | D: on a visit they wrote. A: any visit |
| `GET /medical-files`, `GET /medical-files/:id`, `…/download` | ✓ | ✓ | | | ✓ | Clinical read rule (uploaders can always read their uploads); P: not result files of an order still in progress |
| `DELETE /medical-files/:id` | | ✓ | | | ✓ | D: uploader. A: any. Soft delete |
| `GET /patients` | | ✓ | | | ✓ | D: only patients they treat. A: all. With last visit and next appointment |
| `GET·PATCH /patients/me`, `GET /patients/me/history`, `GET /patients/me/vitals`, `GET /patients/me/results` | ✓ | | | | | Own (results of completed orders only) |
| `GET /patients/me/export` | ✓ | | | | | Own complete record, as a printable page or JSON (`format=json`); audited |
| `GET /patients/:id`, `GET /patients/:id/history`, `GET /patients/:id/vitals`, `GET /patients/:id/results` | ✓ | ✓ | | | ✓ | Clinical read rule |
| `GET /patients/:id/export` | | | | | ✓ | Any patient (for a request made at the desk or by post); audited |
| `PATCH /patients/:id` | | ✓ | | | ✓ | D: patients they treat. A: any |
| `GET·POST /reception/patients`, `GET·PATCH /reception/patients/:id` | | | ✓ | | ✓ | Contact details and insurance card only (name, email, phone, gender, date of birth, insurer, member number). Search matches the start of a name, an email or a phone number in any format. The email can be added or changed only until the patient activates the account |
| `POST /reception/patients/:id/invite` | | | ✓ | | ✓ | A fresh set-password email for a patient who hasn't activated the account (`400` without an email, `409` once activated) |
| `PUT·DELETE /reception/patients/:id/insurance` | | | ✓ | | ✓ | The patient's insurance card (an active insurer, member number, optional coverage and end date) |
| `GET /diagnostics/tests` | | ✓ | | ✓ | ✓ | The test catalog (`includeInactive` for admins) |
| `POST /diagnostics/tests`, `PATCH /diagnostics/tests/:id` | | | | | ✓ | Tests are retired, not deleted; a price-list link must be an active item |
| `POST /diagnostics/orders` | | ✓ | | | | On a visit the doctor wrote |
| `GET /diagnostics/orders`, `GET /diagnostics/orders/:id` | ✓ | ✓ | | ✓ | ✓ | Clinical read rule; L: every order of an active visit. P: results only once the order is complete. Filters: one or more statuses, `open`, `priority`, `testId`, `from`/`to`; `sort=urgent_first` for the work list |
| `PUT /diagnostics/orders/:id/items/:itemId/result`, `POST /diagnostics/orders/:id/files` | | ✓ | | ✓ | ✓ | D: the ordering doctor only (another doctor who can read the order gets `403`, one who can't gets `404`). A critical value, or the completion of an urgent order, entered by someone else alerts the ordering doctor (no patient name in the alert) |
| `POST /diagnostics/orders/:id/cancel` | | ✓ | | | ✓ | The ordering doctor or an admin; refused once any result is in |
| `GET /billing/services` | | | ✓ | | ✓ | The price list (`active=false` to include retired items, `search` by name) |
| `POST /billing/services`, `PATCH /billing/services/:id` | | | | | ✓ | Prices are never deleted, only retired, so old invoices keep their meaning |
| `POST /billing/invoices`, `POST /billing/invoices/preview` | | | ✓ | | ✓ | From an appointment (the doctor's consultation fee), a lab/imaging order of an active visit (its tests' prices) or lines; one invoice per appointment and per order (`409` with `details: { invoiceId, number }`); insured patients are split between insurer and patient. The preview saves nothing and takes no number |
| `GET /billing/invoices`, `GET /billing/invoices/:id`, `…/print` | ✓ | | ✓ | | ✓ | P: own. R, A: all, filter by patient, doctor, branch, status, dates. Staff see who issued it and who took each payment |
| `GET /billing/invoices/export.csv` | | | ✓ | | ✓ | The list's filters; audited |
| `GET /billing/billable-orders?patientId=` | | | ✓ | | ✓ | A patient's lab/imaging orders not billed yet: test names and prices only — never results or clinical notes; audited |
| `POST /billing/invoices/:id/payments` | | | ✓ | | ✓ | Up to the balance; the patient is told (receipt). `online` needs the gateway's transaction id, accepted once |
| `POST /billing/invoices/:id/checkout`, `GET /billing/invoices/:id/online-payments`, `GET /billing/online-payments/:id` | ✓ | | ✓ | | ✓ | P: own invoices and checkouts. Opens a Paymob checkout for the balance; lists an invoice's attempts (what the gateway reported on a mismatch: staff only) |
| `GET /billing/online-payments`, `POST /billing/online-payments/:id/resolve` | | | | | ✓ | Online payments by status (`needs_review`: taken with an unexpected amount), and closing one with a note of what was done |
| `POST /billing/invoices/:id/refunds`, `…/void` | | | | | ✓ | Refund (or `correction`) needs a reason and is capped at what the clinic holds (online: at what is left of that transaction, refunded through Paymob under a lock); void only with nothing held and nothing paid by the insurer. The patient is told about a refund (not a correction) and a void |
| `POST /billing/invoices/:id/claim/submit·decision·payments·reopen·write-off`, `GET /billing/claims`, `…/summary`, `…/export.csv` | | | | | ✓ | Insurance claims. What the insurer declines moves to the patient, who is told; a reopened claim takes it back; `payments` with `correction` reverses an insurer payment; a write-off absorbs what is left or moves it to the patient (`chargePatient`) |
| `GET /billing/insurers` | | | ✓ | | ✓ | For the desk to pick a patient's insurer; admins also see each insurer's insured patients, open claims and amount due |
| `POST /billing/insurers`, `PATCH /billing/insurers/:id` | | | | | ✓ | Renaming updates patients' cards; insurers are retired, not deleted |
| `GET /billing/reports/desk` | | | ✓ | | ✓ | One day's patient money by cashier and method (the till). R: their own entries only. A: everyone, or `cashierId` |
| `GET /billing/reports/revenue`, `…/export.csv` | | | | | ✓ | Billed, VAT, collected, credited, outstanding, written off and overpaid for a period, per day, doctor, branch, method and insurer |
| `GET /branches/all`, `POST /branches`, `PATCH /branches/:id` | | | | | ✓ | Closing a branch is refused while doctors' hours or upcoming appointments use it |
| `PATCH /admin/users/:id/branch` | | | | | ✓ | A receptionist's or lab account's branch (their default view and invoice branch) |
| `PATCH /admin/users/:id` | | | | | ✓ | Corrects an account; a new email for an account in use tells the old address and signs the user out, one not activated yet gets a fresh invitation |
| `POST /admin/users/:id/sessions/revoke` | | | | | ✓ | Signs someone out everywhere (a lost phone); not for the admin's own account |
| `PATCH /admin/users/:id/block` | | | | | ✓ | A doctor with upcoming appointments: `409` listing them, or `cancelAppointments: true` (with a `reason`) cancels them and tells the patients |
| `POST /admin/admins`, `POST /admin/lab-staff`, `POST /admin/receptionists`, `POST /admin/doctors` | | | | | ✓ | New staff accounts get a set-password email; a new admin needs the acting admin's password |
| `GET /admin/audit-logs/export.csv` | | | | | ✓ | The log's filters; audited |
| `/admin/*` (users, invitations, 2FA reset, stats, audit logs, trash) | | | | | ✓ | Admins cannot block themselves; the 2FA reset asks for the admin's password and is refused for admin accounts (use the CLI). Trash listings are audited |

## What the front desk sees

Receptionists work with the appointment book: patient name and contact details, doctor,
time, status, the reason the patient gave when booking and a cancellation reason. They
never see diagnoses, notes, prescriptions, files, blood type, allergies or chronic
conditions. A booking made by the front desk makes the booked doctor a treating doctor
(the doctor can prepare for the visit), exactly like a booking made by the patient; every
booking records the receptionist as the actor in the audit log.

## What the lab sees

Lab staff work from the order list: the tests ordered (with units and reference and
critical limits), the patient's name, the ordering doctor, the priority and the doctor's
clinical notes for the lab — what they need to run the tests and nothing more. They
can't read visits, diagnoses, prescriptions, the patient's other files or history, the
appointment book or billing, and they can't cancel an order. Everything they read or enter
is audited.

## Billing and doctors

Doctors have no billing routes. The consultation fee is set by an admin, and money is
handled at the desk, which keeps clinical and financial duties apart. Every billing
action is audited (`create`, `payment`, `refund`, `void`, `claim`, `export`, reads and
prints of an invoice, the desk report). Patients see their own invoices with every payment
and refund, the insurer's share and the claim's status, but not the staff's notes on
payments, who recorded them or the insurer's reasons. Billing a lab/imaging order reads
only its tests' price-list items, never its results.

## Notifications

Messages never contain clinical content: a "results are ready" notice says only that, and
the results are shown after signing in. Alerts to doctors (a patient moved or cancelled, a
critical value, urgent results ready) carry no patient name: the doctor signs in to see
who. Opting out is respected per channel (`smsNotifications` covers SMS and WhatsApp,
`pushNotifications` covers push, `scheduleAlerts` covers a doctor's schedule alerts;
reminders follow `appointmentReminders`); blocked accounts get nothing.

## What the matrix test checks

| Route | Anonymous | Owner patient | Other patient | Treating doctor | Other doctor | Admin | Receptionist | Lab |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Read patient profile / history | 401 | 200 | 404 | 200 | 404 | 200 | 403 | 403 |
| Update patient medical info (`PATCH /patients/:id`) | 401 | 403 | 403 | 200 | 404 | 200 | 403 | 403 |
| Read appointment | 401 | 200 | 404 | 200 | 404 | 200 | 200 | 403 |
| List appointments (scoped) | 401 | 200 | 200 | 200 | 200 | 200 | 200 | 403 |
| Read visit, prescription, printout, file, download URL | 401 | 200 | 404 | 200 | 404 | 200 | 403 | 403 |
| List a patient's visits | 401 | 200 | 404 | 200 | 404 | 200 | 403 | 403 |
| Read a patient's vitals | 401 | 200 | 404 | 200 | 404 | 200 | 403 | 403 |
| Export a patient record (`/patients/:id/export`) | 401 | 403 | 403 | 403 | 403 | 200 | 403 | 403 |
| Waiting queue | 401 | 403 | 403 | 200 | 200 | 200 | 200 | 403 |
| Read or print an invoice | 401 | 200 | 404 | 403 | 403 | 200 | 200 | 403 |
| List invoices (scoped) | 401 | 200 | 200 | 403 | 403 | 200 | 200 | 403 |
| Price list | 401 | 403 | 403 | 403 | 403 | 200 | 200 | 403 |
| Revenue report, insurance claims, audit log as CSV | 401 | 403 | 403 | 403 | 403 | 200 | 403 | 403 |
| Read a lab/imaging order | 401 | 200 | 404 | 200 | 404 | 200 | 403 | 200 |
| A patient's results over time | 401 | 200 | 404 | 200 | 404 | 200 | 403 | 403 |
| The test catalog | 401 | 403 | 403 | 200 | 200 | 200 | 403 | 200 |
| Insurers, lab orders to bill, invoices as CSV, appointment book as CSV | 401 | 403 | 403 | 403 | 403 | 200 | 200 | 403 |
| Own push devices, stream ticket | 401 | 200 | 200 | 200 | 200 | 200 | 200 | 200 |
| Search patients (medical list) | 401 | 403 | 403 | 200 | 200 | 200 | 403 | 403 |
| Front-desk patient search, doctors' time off | 401 | 403 | 403 | 403 | 403 | 200 | 200 | 403 |
| Admin routes | 401 | 403 | 403 | 403 | 403 | 200 | 403 | 403 |
| Own account | 401 | 200 | 200 | 200 | 200 | 200 | 200 | 200 |
| Doctor directory, clinic settings, branches | 200 | 200 | 200 | 200 | 200 | 200 | 200 | 200 |

## Session revocation

An access token stops working as soon as its session is revoked, without waiting for the
token to expire: on logout, logout-all, password change (other devices), password reset
(all devices), turning two-factor authentication on (other devices), an admin 2FA reset
(all devices), an admin signing the user out (`/admin/users/:id/sessions/revoke`), an
admin changing the email of an account in use, when an admin blocks the account, and when
an old refresh token is replayed. Push devices registered on a revoked session are deleted
at the same moment.

## Two-factor authentication

Optional for every account, required for the roles in `REQUIRE_2FA_ROLES` (for example
`admin,doctor`). Secrets are encrypted at rest; each code is accepted once; five attempts
without success lock the second step for 15 minutes; recovery codes are stored as keyed
hashes and work once each. The sign-in challenge token is signed with a different key from
access tokens, so it can't be used as one.

For a required role, a session counts as verified when it was signed in with the second
factor, or when two-factor was turned on in it. An unverified session reaches only the
setup routes, `GET /users/me` (which says `twoFactorSetupRequired`) and sign-out; the
answer to everything else is `403` with `details.reason = "two_factor_required"`.

## Audit

Reads and changes of patient data are recorded in `auditlogs` with the actor, role, action,
entity, patient, request id and IP — including every visit listing, trash listings,
profile changes (`PATCH /users/me`, with the fields sent), the desk report and the lab's
work. Admins query it with `GET /admin/audit-logs` (the patient's name is included). With
`AUDIT_RETENTION_DAYS` set, the retention job deletes older entries and records that it
did (`entity: audit_log`, actor `000000000000000000000000`, the system).

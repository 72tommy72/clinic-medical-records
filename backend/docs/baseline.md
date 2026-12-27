# Baseline — the API as inherited (T0.7)

This file freezes what the original code did and what it was meant to do, so that
"preserve behaviour" has a reference while the codebase is upgraded. It describes the
snapshot imported in the first commit of this repository, after the Phase 0 fixes that
made it build and boot (T0.1–T0.3).

## Endpoint inventory and intended behaviour

| Route | Guard | Intended behaviour (from code, names and README) | Actual behaviour at baseline |
| --- | --- | --- | --- |
| `GET /` | — | Scaffold route | Returns `Hello World!` |
| `POST /auth/register` | — | Create an account, email a confirmation link | Accepts any `role` (including `admin`); returns the activation code in the response |
| `PATCH /auth/confirm-email/:activationCode` | — | Confirm the email address | Uses `findOne` with an update object as projection — never confirms; the emailed link points to `/auth/confirmEmail/...`, which doesn't exist |
| `POST /auth/login` | — | Exchange email + password for a token | Never checks the password; stores the token with `isValid: false`, so the guard rejects it |
| `POST /auth/forget-password` | — | Email a 6-digit reset code | Code stored in plain text, no expiry, no attempt limit; "User not found" for unknown emails |
| `PATCH /auth/reset-password` | — | Reset the password with the code | Works, but brute-forceable |
| `POST /auth/logout` | JWT | Revoke the token | Updates a token by the *user* id — matches nothing |
| `GET /users`, `GET /users/:id` | JWT | Admin user management | Reads the `users` collection, which nothing writes (accounts live in `auths`); returns password hashes |
| `PATCH /users/:id`, `DELETE /users/:id` | JWT | Admin user management | Any authenticated user can change any role or delete anyone |
| `PATCH /users/:id/password` | JWT | Change password | Writes the DTO fields into the document — no verification, no hashing (and strict mode drops them) |
| `POST /doctors` | — | Create a doctor profile for the logged-in doctor | No guard, so `req.user` is undefined; duplicate check matches any doctor, so only the first doctor can ever be created |
| `GET /doctors`, `GET /doctors/:id` | — | Doctor directory | Promise not awaited: returns `{}`; an empty list crashes the process |
| `PATCH /doctors/:id` | JWT + admin/doctor | Update a doctor profile (admin or owner) | Checks `'Admin'` (wrong case) and compares the Doctor id with the account id — nobody passes |
| `DELETE /doctors/:id` | JWT + admin/doctor | Delete a doctor | Any doctor can delete any doctor; a second handler on the same route is unreachable |
| `POST /patients` | JWT | Create a patient profile | `user` comes from the body |
| `GET /patients`, `GET /patients/:id` | — | Staff read patient profiles | Public |
| `PATCH /patients/:id` | JWT + admin/patient | Owner updates own profile | Admin blocked by the ownership check |
| `DELETE /patients/:id` | JWT + admin/patient | Owner deletes own profile | Any patient can delete any patient |
| `POST /appointments` | JWT | Book an appointment | `patient`/`doctor` from the body; no conflict check |
| `GET /appointments`, `GET /appointments/:id` | — | List/read appointments | Public; not awaited (returns `{}`) |
| `PATCH`/`DELETE /appointments/:id` | JWT + admin/patient | Owner updates/cancels | Compares a Patient id with an account id — nobody passes |
| `POST /medical-visits` | JWT | Doctor records a visit | Any authenticated user can create any visit |
| `GET /medical-visits`, `GET /medical-visits/:id` | JWT | Read visits | Any authenticated user reads every diagnosis |
| `PATCH`/`DELETE /medical-visits/:id` | JWT | Author doctor edits/deletes | Compares a Doctor id with an account id — nobody passes |
| `POST /prescriptions` | JWT + doctor/admin | Doctor writes a prescription | Always fails: required `doctor` never set |
| `GET /prescriptions`, `GET /prescriptions/:id` | JWT + doctor/admin | Read prescriptions | Any doctor reads every prescription |
| `PATCH /prescriptions/:id` | JWT + doctor/admin | Author edits | Id mismatch — nobody passes |
| `DELETE /prescriptions/:id` | JWT + doctor/admin | Author deletes | Deletes first, checks ownership after |
| `POST /medical-files` | — | Upload a file for a visit | Public; every save fails the `fileType` enum after the upload; the Cloudinary id is never stored |
| `GET /medical-files`, `GET /medical-files/:id` | — | Read file metadata | Public |
| `DELETE /medical-files/:id` | — | Delete a file | Public; the Cloudinary asset is never removed |

## Data model at baseline

- Accounts: `auths` (model `Auth`). A second model `User` (`users`) is referenced by
  tokens, patients and doctors but never written.
- Profiles: `patients` (blood type, chronic diseases, allergies) and `doctors`
  (specialization, free-text `availableTimes`), each referencing a user.
- Clinical: `appointments` (patient, doctor, date, status), `medicalvisits`
  (patient, doctor, complaint, diagnosis, notes), `prescriptions` (visit, doctor,
  medication, dosage, duration), `medicalfiles` (patient, visit, URL, type).
- Indexes: only unique `email` on the two user schemas.

## Behaviour that is preserved by the upgrade

- The same domain: admin / doctor / patient roles; doctors and patients have
  profiles; appointments → visits → prescriptions and files.
- Registration by email with confirmation; password reset by a 6-digit emailed code.
- Files stored on Cloudinary; accepted types JPEG, PNG, WebP and PDF; 5 MB limit.
- Appointment statuses `scheduled`, `completed`, `cancelled` (plus `no_show`).

Everything in the "Actual behaviour" column that contradicts the "Intended behaviour"
column is treated as a bug and fixed in Phase 1 with a regression test.

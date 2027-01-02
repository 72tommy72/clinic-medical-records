> **Started September 2025 as an API-only project** ([medical-records-system](https://github.com/72tommy72/medical-records-system)), rebuilt as a full stack app in December 2026: the same API carried forward, with the patient app, the doctor workspace and the staff console.

# MedRecords Clinic

A clinic management system with a patient app, a doctor workspace and a staff console.
Patients book appointments, see their visits, results, prescriptions and bills; doctors
run their day from a clinical workspace; the front desk and administrators manage
doctors, branches, services, invoices and the audit log. Prescriptions print as A4
documents with a QR code that resolves to a public verification page.

The whole interface works in Arabic (right-to-left, the default) and English, including
the clinical data itself.

## Stack

| Part | Technology |
| --- | --- |
| API | NestJS 11, MongoDB + Mongoose, JWT access tokens with rotating refresh tokens, role-based access control, Swagger, Pino logging |
| App | React 18, TypeScript, Vite, Tailwind CSS, React Router |
| Files | Cloudinary (private delivery type) for medical documents and images |
| Tests | Jest unit tests and supertest e2e tests against an in-memory MongoDB |

## Features

- **Patients**: sign up and sign in with email confirmation, find a doctor by speciality
  and branch, book a real time slot, reschedule or cancel, view visits, lab and imaging
  results, prescriptions, medical history and bills, and pay online when a payment
  provider is configured.
- **Doctors**: a clinical workspace with today's list, the patient file, medical record
  entries, prescriptions with printable documents, lab and imaging orders, and the
  invoices of their own patients.
- **Front desk and administration**: appointments across branches, doctor directory and
  invites, staff and roles, services and pricing, insurance, invoices and payments,
  branches, lab test catalogue, reschedule settings and an append-only audit log.
- **Documents**: A4 prescription and patient-record printing, bilingual, with a QR code
  that resolves to `/verify/rx/<code>` and confirms the prescription is valid.
- **Two-factor authentication** (TOTP) available for staff accounts, with the roles that
  must use it set by configuration.

## Layout

```
backend/    NestJS API (src/modules/*), CLI scripts in src/cli, tests in test/
frontend/   React app (src/pages: patient app, doctor workspace, admin console)
scripts/    one-step setup, dev and reset scripts for local work
tools/      a Paymob mock so the payment screens can be exercised without an account
```

## Run it locally

Node 22+ and Docker (for the local MongoDB) are required.

```bash
npm run setup     # installs both projects, writes backend/.env with random secrets, starts MongoDB
npm run dev       # API on :3105, app on :5205
npm run reset     # wipes the local database and reseeds the demo data
```

Seed the demo data (doctors, patients, appointments, invoices, prescriptions):

```bash
cd backend && npm run seed:demo
```

Demo accounts, all with the password `Demo12345`:

| Account | Role |
| --- | --- |
| `admin@demo.local` | administrator |
| `reception@demo.local` | front desk |
| `lab@demo.local` | lab staff |
| `doctor1@demo.local` … | doctors |
| `patient1@demo.local` … | patients |

## Configuration

Every variable is declared and validated in `backend/src/config/env.validation.ts`, and
`backend/.env.example` documents them. The ones a deployment must set:

| Variable | Purpose |
| --- | --- |
| `MONGO_URI` | MongoDB connection string |
| `JWT_ACCESS_SECRET`, `TOKEN_HASH_SECRET`, `DATA_ENCRYPTION_KEY` | secrets, at least 32 characters each |
| `CLINIC_NAME` | printed on prescriptions and exported records |
| `APP_URL`, `FRONTEND_URL`, `CORS_ORIGINS` | public addresses; `FRONTEND_URL` is what prescription QR codes point at |
| `MAIL_TRANSPORT` | `smtp` to send email, `json` to log it instead |
| `PAYMENT_PROVIDER` | `none`, or `paymob` with the five Paymob values |

The app front end reads `VITE_API_URL` at build time: the API base URL including
`/api/v1`, with no trailing slash.

## Deploying

The frontend is a static build (Vercel, Netlify, any static host) and the API is a Node
service. On Vercel, `backend/vercel.json` mounts the Nest application as one serverless
function; `frontend/vercel.json` rewrites every path to `index.html` so deep links and
the prescription verification page load directly.

Set `CORS_ORIGINS` to the frontend's origin and `FRONTEND_URL` to the same address before
printing any prescription, so the QR codes point at the live site.

## Tests

```bash
cd backend
npm test          # unit tests
npm run test:e2e  # API end-to-end tests against an in-memory MongoDB
```

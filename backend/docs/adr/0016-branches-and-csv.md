# ADR 0016 — Branches, and CSV exports

- Status: accepted
- Date: 2026-09-28

## Context

The clinic opened a second location; doctors work mornings at one and evenings at the
other. The accountant and the insurers wanted spreadsheets rather than JSON.

## Decision

### Branches

- A `branches` collection (name, address, phone, map link, active). The **weekly window** of
  a doctor names its branch — a doctor can be at two branches on the same day, never at
  the same time (windows don't overlap, whatever the branch).
- A slot takes the branch of its window; an appointment stores it (moving the appointment
  moves it). Reminders and confirmations say where ("Place: …"); the waiting room, the
  appointment book, invoices (the appointment's branch, else the receptionist's), revenue
  and statistics filter and group by branch. A receptionist has a default branch.
- When a window moves to another branch, **upcoming appointments follow** and their
  patients get a "new location" notice. `doctors` emits an in-process event that
  `appointments` handles, so doctors don't depend on appointments.
- A branch in use (doctors' hours or upcoming appointments) can't be closed; branches are
  deactivated, never deleted.
- Without any branch everything works as before (`branch: null`).

### CSV

- `export.csv` routes for invoices, claims, the revenue tables, the appointment book and
  the audit log, with the same filters as their lists, **streamed** from a cursor in
  batches (never held in memory), at most 100,000 rows, audited.
- For Excel: UTF-8 with a BOM (Arabic names), CRLF, amounts as decimals (`250.00`),
  clinic-local times. Cells starting with `=`, `+`, `-`, `@`, tab or CR get a leading
  apostrophe (formula injection), except plain negative numbers.

## Rejected alternatives

- **One database per branch**: patients visit both; one record is the point.
- **XLSX**: a heavy dependency; CSV opens everywhere.

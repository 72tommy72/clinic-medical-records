# ADR 0017 — Lab staff, held result files and re-documented visits

- Status: accepted
- Date: 2026-10-03

## Context

ADR 0015 let only the ordering doctor (or an admin) enter results, so in practice the
doctor typed what the lab sent. Files attached to a result were ordinary visit files: the
patient could open a scan before the panel was complete, which ADR 0015 forbids for the
results themselves. A visit moved to the trash kept its appointment's unique key, so an
appointment documented by mistake could never be documented again, and purging a visit
left its orders behind.

## Decision

- A **`lab` role** (created by an admin, optionally attached to a branch). It is named on
  the order routes only: the order list and an order (every order of an active visit), the
  test catalog, entering results and uploading result files. It is in no other `@Roles`
  list and fails `assertClinicalRole`, so it can't read visits, prescriptions, other files,
  history, the appointment book or billing. It can't cancel orders. Everything it reads or
  writes is audited.
- The lab's **work list**: `GET /diagnostics/orders?open=true&sort=urgent_first` (urgent
  first, then oldest), with several statuses, priority, test and date filters.
- **Result files are held**: a file uploaded for an order (`POST
  /diagnostics/orders/:id/files`) or attached to a result of an order that isn't complete
  gets `heldForOrder`; the patient's views (file list, file, download, history, export)
  skip it; completion — or cancellation — releases every file held for the order. A
  re-check after holding releases files when a concurrent request completed the order in
  between.
- **Alerts to the ordering doctor** when someone else enters a critical value or completes
  an urgent order: email and push, without the patient's name (the doctor signs in to see
  it). The doctor's own entries don't alert them.
- **One active visit per appointment**: `appointmentKey` copies `appointment` while the
  visit is active (unique sparse index), is removed when the visit goes to the trash and
  set back on restore — refused with `409` when another visit documents the appointment by
  then. The old unique index on `appointment` becomes a plain one (migration 07).
- Purging a visit purges its orders with its prescriptions and files.

## Rejected alternatives

- **Letting lab staff read the visit** for context: the doctor's clinical notes on the
  order are written for the lab; the visit holds the diagnosis and everything else.
- **A separate "results files" collection**: files are already private, sniffed and
  audited; a flag on the existing record keeps one download path.
- **Hard-deleting the trashed visit's key by a partial unique index** (`deletedAt: null`):
  FerretDB and older MongoDB tooling handle sparse indexes more predictably than partial
  filter expressions; a copied key is explicit.

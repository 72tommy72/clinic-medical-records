# ADR 0014 — Insurance claims and VAT

- Status: accepted
- Date: 2026-09-28

## Context

Many patients are covered by an insurer or a company medical plan that pays part of each
bill; the desk split invoices by hand and tracked claims in a spreadsheet. Some services
(cosmetic procedures, products) are subject to VAT; consultations usually are not.

## Decision

- **Insurers** (admin) with a default coverage percentage; a patient's **card** on the
  patient document (insurer, member number, optional own percentage and end date, the
  insurer's name denormalized and kept in step on rename).
- A new invoice for a patient with a valid card at an active insurer (unless the desk says
  `useInsurance: false`) stores a **coverage snapshot** and a **claim** for the insurer's
  share (`round(total × percent / 100)`); the patient's share is the rest.
- **Claim lifecycle** (admin): `pending → submitted → approved | partially_approved |
  rejected → paid`, `cancelled` when the invoice is voided. What the insurer declines is
  added to `patientShare` and the patient is told what they now owe. Insurer payments are
  payments with `payer: insurer`, kept apart from the patient's `amountPaid`.
- Invoice status adds `awaiting_insurer`: the patient's part is settled, the insurer's
  isn't. `balance` is always what the **patient** owes; `claim.due` what the insurer owes.
- **Refunds**: the part of a refund that settles the invoice is fixed when it is made
  (`amountCredited`); the part returning an overpayment settles nothing. Recomputing it
  from the current share would turn a returned overpayment into a write-off after a
  decline.
- **VAT**: `TAX_RATE_PERCENT` (up to two decimals) on lines marked `taxable` (price-list
  items carry the flag), after their proportional share of the discount, rounded half up
  to the minor unit. The invoice stores its rate, so changing the setting affects new
  invoices only. `CLINIC_TAX_ID` is printed.
- **Revenue**: for invoices issued in the range, billed + overpaid = collected + credited +
  outstanding, with the insurers' payments in `collected` and their dues in
  `outstanding`; a per-insurer table (claimed, approved, paid, due).

## Consequences

- Every status-computing write guards on all the amounts it read (patient's and
  insurer's), so concurrent desk and insurer payments can't leave a stale status.

## Rejected alternatives

- **Separate invoices for the insurer and the patient**: two numbers for one visit, and
  discounts and refunds split across them.
- **Per-line coverage rules** (co-pays, exclusions, ceilings): insurers' rules vary too
  much; the desk records the insurer's actual decision instead.
- **E-invoicing (Egyptian Tax Authority)**: needs a signed submission service; out of scope.

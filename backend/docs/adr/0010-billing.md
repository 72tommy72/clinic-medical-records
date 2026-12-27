# ADR 0010 — Billing: invoices and payments at the front desk

- Status: accepted (extended by [ADR 0012](0012-online-payments-paymob.md) and [ADR 0014](0014-insurance-and-tax.md))
- Date: 2026-09-27

## Context

The clinic had no record of what a visit cost or what the patient paid, so the front
desk kept a paper ledger next to the appointment book, and the owner could not see
revenue per doctor. Most payments are taken at the desk (cash, card terminal, mobile
wallets such as Vodafone Cash or InstaPay transfers). Online payment would be welcome
later but needs a merchant account and a provider contract first.

## Decision

- **Amounts are integers in the currency's minor unit** (`CURRENCY`, ISO 4217, default
  `EGP`; `25000` is EGP 250.00). No floating point is used anywhere in billing, so totals
  and balances never drift by a piastre. Amounts are formatted only for people (printouts
  and emails), with `Intl` and Western digits in Arabic, as elsewhere in the API.
- **A price list** (`billingservices`) kept by admins, and a **consultation fee per
  doctor**. Entries are retired, never deleted, and every invoice line copies its
  description and price, so later price changes never rewrite old invoices.
- **Invoices** are issued by the front desk (or an admin): from an appointment (one line
  at the doctor's fee) or from any mix of price-list and free lines, with an optional
  discount. Numbers are `INV-<year>-<6 digits>`, from one counter document per year
  incremented atomically (`$inc`), so several API instances never hand out the same
  number. The duplicate check runs before a number is taken, so gaps appear only when two
  desks bill the same appointment at the same instant.
- **One invoice per appointment**: a unique sparse index on `appointmentKey` (the
  appointment id, removed when the invoice is voided). This holds even for simultaneous
  requests, without a transaction ([ADR 0003](0003-no-multi-document-transactions.md)).
- **Payments, refunds and corrections are appended, never edited.** Each is a conditional
  update on the amounts as read (`findOneAndUpdate({ _id, amountPaid, amountRefunded })`):
  if two desks record a payment on the same balance at once, one succeeds and the other
  gets `409` and reloads. Payments are capped at the balance.
- **Refund or correction** (admin only, reason required, capped at what the clinic holds):
  - a **refund** gives money back, and that amount is **not owed again** (the service was
    not given, or the patient was overcharged). The invoice keeps `amountRefunded`, and the
    balance is `total − amountPaid − amountRefunded`;
  - a **correction** (`correction: true`) reverses a payment recorded by mistake (wrong
    amount, wrong invoice): no money goes back, the amount **is owed again**, and the
    revenue report takes it off the money received.
- **Void** is admin-only and needs nothing held (refund first), which keeps the money trail
  complete; it frees the appointment for a new invoice.
- **Status is derived** from the amounts: `unpaid`, `partially_paid`, `paid` (nothing owed;
  part may have been refunded), `refunded` (nothing owed and everything paid was given
  back — closed, no further payments), and `void`.
- **Online payments are idempotent per transaction**: method `online` needs the provider's
  transaction id as `reference`, and the same id is refused a second time (`409`), so a
  retried webhook can't record the money twice.
- **Payment notes are staff notes.** Patients see their payments and refunds (amounts,
  methods, references) but not the notes, which hold the reasons admins give.
- **Doctors have no billing access.** Clinical and financial duties stay apart, and the
  front desk (which never reads clinical data) can bill without it.
- **Receipts**: the patient is emailed a receipt on every payment (in their language), and
  `GET /billing/invoices/:id/print` is a printable A4 invoice/receipt — HTML like the
  prescription printout ([ADR 0006](0006-printable-prescription-html.md)), for the same
  reason: correct Arabic shaping in every browser without a PDF engine on the server.
- **Revenue report** (admin): for invoices issued in the range — billed, discounts,
  collected (held: payments minus refunds), credited (refunded, not owed) and outstanding,
  with `billed = collected + credited + outstanding`; money received and refunded in the
  range per method; per doctor and per clinic-local day. Plain dates (`from=2026-09-01`)
  mean the start of that day at the clinic. Ranges are capped at 366 days.

## Online payments (extension point)

`InvoicesService.recordPayment` accepts method `online` with the provider's transaction id
as `reference`. A payment provider (Paymob, Fawry, Stripe…) plugs in as a new module: it
creates a checkout for the invoice's balance, and its **verified** webhook calls
`recordPayment` with `online`. Nothing else in billing changes. It is not wired now
because it needs the clinic's merchant credentials and the provider's webhook signing
keys.

## Rejected alternatives

- **Decimal amounts (`Decimal128` or floats)**: floats round; `Decimal128` needs
  conversions at every boundary. Integers in the minor unit are exact and simple.
- **Payments as their own collection**: one invoice has a handful of payments; keeping
  them inside the invoice makes a payment one atomic update with the balance, without a
  transaction.
- **Numbering by counting existing invoices**: two simultaneous invoices would get the
  same number.
- **Server-side PDF invoices**: see ADR 0006; the browser's "Save as PDF" produces the file.
- **Insurance claims and tax (VAT)**: out of scope for an outpatient clinic that bills
  patients directly. Both can be added as line types and a tax field without changing
  the payment model.

## Consequences

- `CURRENCY` should be set once, before the first invoice: existing invoices keep the
  currency they were issued in, and the revenue report adds amounts without converting.
- Admins set each doctor's consultation fee (`PATCH /doctors/:id`) before appointments
  can be billed without explicit lines; migration 05 sets it to 0 (not set) for existing
  doctors.

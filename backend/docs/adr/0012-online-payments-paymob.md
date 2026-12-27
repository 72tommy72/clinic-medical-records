# ADR 0012 — Online payment with Paymob

- Status: accepted
- Date: 2026-09-28

## Context

Patients wanted to pay invoices from their phones (cards and mobile wallets are common in
Egypt), and the desk wanted to send a payment link instead of taking cash. ADR 0010 left
`recordPayment` with method `online` as the extension point.

## Decision

- An abstract `PaymentGateway` (create a checkout, verify a callback, refund) with a Paymob
  implementation and a disabled one (`PAYMENT_PROVIDER=none`). Another provider (Fawry,
  Stripe…) is another implementation.
- **Checkout**: `POST /billing/invoices/:id/checkout` (the patient or the desk) creates an
  `onlinepayments` record (`op_<id>`, amount = the balance, expiry) and a Paymob
  **Intention** (`POST /v1/intention/`, secret key) with our reference, the webhook URL and
  the return URL; the answer's client secret builds the **Unified Checkout** link.
- **Webhook**: `POST /payments/paymob/webhook` is public. The HMAC-SHA512 of the 20 fields
  Paymob signs, in Paymob's order, is compared in constant time with `?hmac=`; a mismatch is
  `401`. Only a captured, successful, non-refund transaction of a checkout we opened, with
  its amount and currency, counts. It is recorded through `recordGatewayPayment`, once per
  transaction id, **even if the patient paid at the desk meanwhile** — the money was taken,
  so the invoice shows `overpaid` for an admin to refund.
- **Refunds** go back through Paymob (`void_refund/refund`) with the transaction id as the
  reference, capped at what is left of that payment. The invoice is **locked**
  (`refundLock`) before Paymob is asked and the refund is recorded after Paymob confirms, so
  two admins or a retry can't refund twice. A refusal releases the lock; no answer keeps it
  for 15 minutes, while someone checks the dashboard; `doneAtProvider: true` records a
  refund made there without asking Paymob again.

## Consequences

- `APP_URL` must be reachable by Paymob; payments stay pending otherwise.
- Paymob's credentials (secret, public, HMAC, integration ids) are the clinic's.
- Paymob receives the patient's name, email and phone for its checkout, never medical data.

## Rejected alternatives

- **Trusting the redirect**: the browser's return is not proof of payment; only the signed
  callback is.
- **Refusing a callback that exceeds the balance**: the money has already been taken;
  refusing it would lose track of it.
- **Paymob's legacy three-step API** (auth token → order → payment key): replaced by the
  Intention API and Unified Checkout.

# ADR 0008 — Notifications by email and SMS, in English and Arabic

- Status: accepted (WhatsApp and push added by [ADR 0013](0013-whatsapp-and-push.md))
- Date: 2026-09-25

## Context

Patients only heard from the clinic through the evening-before reminder email. They were
not told when the clinic cancelled or moved an appointment, and in Egypt text messages are
read far more reliably than email. Emails were English only.

## Decision

- A `NotificationsService` sends a booking confirmation, a notice when the clinic (doctor,
  receptionist, admin, or the doctor's time off) cancels, a notice on every reschedule, and
  the reminder.
- Channels: email always; a text message when `SMS_PROVIDER=twilio`, the account has a
  phone number and the patient hasn't turned texts off. Twilio is called with `fetch` (no
  SDK); numbers are normalized to E.164 with `SMS_DEFAULT_COUNTRY_CODE`.
- Every account has a `language` (`en`/`ar`, default `DEFAULT_LANGUAGE`). All templates
  exist in both; Arabic emails are right-to-left and dates use Western digits.
- Recipients are looked up inside the request, but delivery is not awaited and never
  throws: a slow provider can't delay or fail the booking. Messages carry the doctor's name
  and the time — never diagnoses or prescriptions. Bodies, subjects, emails and phone numbers
  are kept out of production logs.

## Rejected alternatives

- **WhatsApp first**: business-initiated WhatsApp messages need pre-approved templates and
  a different sending call; SMS works immediately. WhatsApp can be added as another
  provider behind the same service.
- **A queue (BullMQ + Redis)**: retries across instances, but a second piece of
  infrastructure for a handful of messages per booking; the reminder job already retries.

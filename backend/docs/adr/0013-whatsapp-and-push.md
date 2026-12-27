# ADR 0013 — WhatsApp and push notifications

- Status: accepted
- Date: 2026-09-28

## Context

ADR 0008 chose SMS first and noted WhatsApp as a later provider. In Egypt WhatsApp is read
more than SMS, and the clinic's mobile app wants push notifications.

## Decision

- **Phone channel**: each user has `phoneChannel` (`sms`, `whatsapp` or null = the clinic's
  `DEFAULT_PHONE_CHANNEL`). A notice goes by the chosen channel, or the other one when the
  chosen one is off. `smsNotifications: false` turns both off.
- **WhatsApp**: Meta's Cloud API (`POST /{version}/{phoneNumberId}/messages`) with
  **template** messages — business-initiated messages must use templates approved by Meta.
  One template per event, named `<WHATSAPP_TEMPLATE_PREFIX><event>`, in `en` and `ar`, with
  positional body parameters (listed in the runbook). No SDK: `fetch`.
- **Push**: Firebase Cloud Messaging HTTP v1. A service-account JWT (RS256) is exchanged for
  an access token (cached; concurrent sends share one sign-in). Devices are registered per
  **session** (`POST /users/me/devices`); a push goes only to devices whose session is still
  signed in, and devices of signed-out sessions are deleted. A token FCM reports dead
  (`UNREGISTERED`, `SENDER_ID_MISMATCH`) is deleted. Pushes carry `data.type` and `data.id`
  for deep links. `pushNotifications: false` turns them off.
- As before: delivery is not awaited and never throws, and no message carries clinical
  content ("your results are ready" only).

## Consequences

- WhatsApp works only once the templates are approved; until then sends fail and are logged.
- A failure on one channel is not retried on the other.

## Rejected alternatives

- **WhatsApp session messages** (free text): only allowed within 24 hours of the patient's
  last message; notices are business-initiated.
- **Firebase Admin SDK**: a large dependency for one HTTP call and a token exchange.
- **Pushing to every device of the account**: a phone that signed out (or changed hands)
  would still receive the patient's notices.

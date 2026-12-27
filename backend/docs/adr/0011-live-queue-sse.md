# ADR 0011 — Live waiting room over Server-Sent Events, with stream tickets

- Status: accepted
- Date: 2026-09-28

## Context

Waiting-room screens and the doctors' "who's next" view polled `GET /appointments/queue`.
Polling every few seconds is wasteful and still late; the front desk wanted the screen to
change the moment a patient is checked in. Browsers' `EventSource` cannot send an
`Authorization` header, and the API has no cookies.

## Decision

- `GET /appointments/queue/stream` answers with **Server-Sent Events**: a `queue` event at
  once, then after every change to that day's queue (debounced 250 ms), and every 30
  seconds (waiting minutes grow; other API instances converge).
- Changes travel through an in-process rxjs subject (`QueueEventsService`), filtered by the
  stream's scope (a doctor, a branch or everyone) and by the clinic-local day. **No message
  broker**: with several instances, a screen connected to another instance is at most 30
  seconds late.
- **Stream tickets**: `POST /auth/stream-ticket` returns a JWT valid for one minute, signed
  with its own key (derived from `TOKEN_HASH_SECRET`), typed `stream`, carrying the user and
  session. The JWT guard accepts `?ticket=` only on routes marked `@AllowStreamTicket()`; an
  access token is not a ticket and a ticket is not an access token. Query strings are kept
  out of logs.
- The session is re-checked at every refresh: when it is revoked (sign-out, blocking,
  password change) the stream sends `end` (`signed_out`) and closes. Every stream closes
  after an hour (`end` / `expired`), so a changed branch or role, or a leaked ticket, can't
  outlive that. A failed refresh is skipped, not fatal. Shutdown force-closes streams.

## Consequences

- Clients: fetch a ticket, open `EventSource(url + '?ticket=')`, and on `end` or `onerror`
  fetch a new ticket before reconnecting (`EventSource`'s automatic retry would reuse the
  expired ticket).
- Reverse proxies must not buffer `text/event-stream` (Nginx: `proxy_buffering off` and a
  long `proxy_read_timeout` for this path; Caddy and Traefik stream it as is).

## Rejected alternatives

- **WebSockets** (Socket.IO): two-way, but a second protocol, sticky sessions and its own
  auth handshake for a one-way feed.
- **Access token in the query string**: long-lived and reusable on every route; tickets are
  one minute and one route.
- **MongoDB change streams / Redis pub-sub**: exact across instances, but need a replica set
  or Redis; revisit with many screens (see `docs/performance.md`).

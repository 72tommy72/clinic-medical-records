import { SetMetadata } from '@nestjs/common';

export const ALLOW_STREAM_TICKET_KEY = 'allowStreamTicket';

/**
 * The route (an event stream) also accepts a short-lived `?ticket=` from
 * POST /auth/stream-ticket, for browsers' EventSource, which can't send headers.
 */
export const AllowStreamTicket = () =>
  SetMetadata(ALLOW_STREAM_TICKET_KEY, true);

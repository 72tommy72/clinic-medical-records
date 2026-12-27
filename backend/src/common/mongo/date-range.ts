import { DateTime } from 'luxon';

/**
 * A query bound as an instant. Values without an offset are read in the clinic's
 * timezone, so a plain date ("2026-09-01") means the start of that day at the clinic,
 * not midnight UTC. Values with an offset or "Z" are taken as given.
 */
export function parseInstant(value: string, zone: string): Date {
  const parsed = DateTime.fromISO(value, { zone });
  return parsed.isValid ? parsed.toJSDate() : new Date(value);
}

/**
 * `{ $gte: from, $lt: to }` for optional ISO bounds (from inclusive, to exclusive),
 * read in the clinic's timezone (see `parseInstant`).
 */
export function dateRange(
  from: string | undefined,
  to: string | undefined,
  zone: string,
): { $gte?: Date; $lt?: Date } {
  const range: { $gte?: Date; $lt?: Date } = {};
  if (from) range.$gte = parseInstant(from, zone);
  if (to) range.$lt = parseInstant(to, zone);
  return range;
}

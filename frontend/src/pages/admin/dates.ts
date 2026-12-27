/** One date format for the whole console: a written month, never 12/16/2026. */
type Formatter = { date: (iso: string, options: Record<string, unknown>) => string };

export const dayMonthYear = (f: Formatter, iso: string) =>
  f.date(iso, { day: '2-digit', month: 'short', year: 'numeric' });

export const dayMonthYearTime = (f: Formatter, iso: string) =>
  f.date(iso, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });

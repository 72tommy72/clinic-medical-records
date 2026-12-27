import { dateRange, parseInstant } from './date-range';

describe('date bounds', () => {
  const zone = 'Africa/Cairo';

  it('reads a plain date as the start of that day in the clinic timezone', () => {
    // Cairo is UTC+3 in September 2026 (daylight saving time).
    expect(parseInstant('2026-09-01', zone).toISOString()).toBe(
      '2026-08-31T21:00:00.000Z',
    );
    // …and UTC+2 in January.
    expect(parseInstant('2026-01-15', zone).toISOString()).toBe(
      '2026-01-14T22:00:00.000Z',
    );
  });

  it('reads a local date-time in the clinic timezone and keeps explicit offsets', () => {
    expect(parseInstant('2026-09-01T10:00', zone).toISOString()).toBe(
      '2026-09-01T07:00:00.000Z',
    );
    expect(parseInstant('2026-09-01T10:00:00Z', zone).toISOString()).toBe(
      '2026-09-01T10:00:00.000Z',
    );
    expect(parseInstant('2026-09-01T10:00:00+02:00', zone).toISOString()).toBe(
      '2026-09-01T08:00:00.000Z',
    );
  });

  it('builds an inclusive-from, exclusive-to range', () => {
    expect(dateRange('2026-09-01', '2026-09-02', zone)).toEqual({
      $gte: new Date('2026-08-31T21:00:00.000Z'),
      $lt: new Date('2026-09-01T21:00:00.000Z'),
    });
    expect(dateRange(undefined, undefined, zone)).toEqual({});
  });
});

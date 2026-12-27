import { findSlot, formatLocal, slotsForDate, windowAt } from './slots.util';

const ZONE = 'Africa/Cairo';
const SUNDAY_MORNING = [{ dayOfWeek: 0, start: '09:00', end: '11:00' }];

describe('slotsForDate', () => {
  it('produces slots in the clinic timezone (winter, UTC+2)', () => {
    const slots = slotsForDate('2026-03-01', ZONE, SUNDAY_MORNING, 30); // a Sunday
    expect(slots.map((s) => s.startsAt.toISOString())).toEqual([
      '2026-03-01T07:00:00.000Z',
      '2026-03-01T07:30:00.000Z',
      '2026-03-01T08:00:00.000Z',
      '2026-03-01T08:30:00.000Z',
    ]);
    expect(slots[3].endsAt.toISOString()).toBe('2026-03-01T09:00:00.000Z');
  });

  it('follows daylight saving time (summer, UTC+3)', () => {
    const slots = slotsForDate('2026-07-05', ZONE, SUNDAY_MORNING, 30); // a Sunday in DST
    expect(slots[0].startsAt.toISOString()).toBe('2026-07-05T06:00:00.000Z');
  });

  it('never produces a slot that runs past the end of the window', () => {
    const slots = slotsForDate(
      '2026-03-01',
      ZONE,
      [{ dayOfWeek: 0, start: '09:00', end: '10:10' }],
      30,
    );
    expect(slots).toHaveLength(2);
  });

  it('merges several windows in order and ignores other weekdays', () => {
    const schedule = [
      { dayOfWeek: 0, start: '17:00', end: '18:00' },
      { dayOfWeek: 0, start: '09:00', end: '10:00' },
      { dayOfWeek: 1, start: '09:00', end: '12:00' },
    ];
    const slots = slotsForDate('2026-03-01', ZONE, schedule, 60);
    expect(slots.map((s) => formatLocal(s.startsAt, ZONE))).toEqual([
      'Sun 1 Mar 2026, 09:00',
      'Sun 1 Mar 2026, 17:00',
    ]);
  });

  it('keeps clock times on a daylight-saving day', () => {
    // Cairo moves its clocks forward at midnight on Friday 24 April 2026.
    const friday = [
      { dayOfWeek: 5, start: '00:00', end: '02:00' },
      { dayOfWeek: 5, start: '09:00', end: '10:00' },
    ];
    const slots = slotsForDate('2026-04-24', ZONE, friday, 60);
    expect(slots.map((s) => formatLocal(s.startsAt, ZONE))).toEqual([
      // 00:00 did not exist that night: no slot, and no duplicate 01:00.
      'Fri 24 Apr 2026, 01:00',
      'Fri 24 Apr 2026, 09:00',
    ]);
    expect(slots[1].startsAt.toISOString()).toBe('2026-04-24T06:00:00.000Z');
  });

  it('returns nothing for an invalid date', () => {
    expect(slotsForDate('2026-13-45', ZONE, SUNDAY_MORNING, 30)).toEqual([]);
  });
});

describe('findSlot', () => {
  it('accepts exactly a slot start and nothing else', () => {
    expect(
      findSlot(new Date('2026-03-01T07:30:00Z'), ZONE, SUNDAY_MORNING, 30),
    ).not.toBeNull();
    expect(
      findSlot(new Date('2026-03-01T07:40:00Z'), ZONE, SUNDAY_MORNING, 30),
    ).toBeNull();
    expect(
      findSlot(new Date('2026-03-02T07:30:00Z'), ZONE, SUNDAY_MORNING, 30),
    ).toBeNull();
  });
});

describe('windowAt', () => {
  it('finds the window an appointment falls in, in clinic time', () => {
    const schedule = [
      { dayOfWeek: 0, start: '09:00', end: '13:00', branch: null },
      { dayOfWeek: 0, start: '17:00', end: '20:00', branch: null },
    ];
    // Sunday 1 March 2026, 12:30 and 17:00 in Cairo (UTC+2); 13:00 is outside.
    expect(
      windowAt(new Date('2026-03-01T10:30:00Z'), ZONE, schedule)?.start,
    ).toBe('09:00');
    expect(
      windowAt(new Date('2026-03-01T15:00:00Z'), ZONE, schedule)?.start,
    ).toBe('17:00');
    expect(windowAt(new Date('2026-03-01T11:00:00Z'), ZONE, schedule)).toBe(
      null,
    );
  });
});

import { BadRequestException } from '@nestjs/common';
import { assertValidSchedule, minutesOf } from './schedule.util';

describe('schedule validation', () => {
  it('converts HH:mm to minutes', () => {
    expect(minutesOf('00:00')).toBe(0);
    expect(minutesOf('13:45')).toBe(825);
  });

  it('accepts adjacent, non-overlapping windows', () => {
    expect(() =>
      assertValidSchedule(
        [
          { dayOfWeek: 0, start: '09:00', end: '12:00' },
          { dayOfWeek: 0, start: '12:00', end: '14:00' },
          { dayOfWeek: 1, start: '09:00', end: '12:00' },
        ],
        30,
      ),
    ).not.toThrow();
  });

  it.each([
    ['ends before it starts', [{ dayOfWeek: 0, start: '12:00', end: '09:00' }]],
    [
      'is shorter than one slot',
      [{ dayOfWeek: 0, start: '09:00', end: '09:20' }],
    ],
    [
      'overlaps another window on the same day',
      [
        { dayOfWeek: 2, start: '09:00', end: '12:00' },
        { dayOfWeek: 2, start: '11:30', end: '13:00' },
      ],
    ],
  ])('rejects a window that %s', (_name, schedule) => {
    expect(() => assertValidSchedule(schedule, 30)).toThrow(
      BadRequestException,
    );
  });
});

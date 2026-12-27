import { DateTime } from 'luxon';
import type { Types } from 'mongoose';
import { minutesOf, ScheduleWindow } from '../doctors/schedule.util';

export interface Slot {
  startsAt: Date;
  endsAt: Date;
  /** The branch of the working window the slot belongs to. */
  branch: Types.ObjectId | null;
}

/** "YYYY-MM-DD" in the clinic timezone → the day's slots, in UTC instants. */
export function slotsForDate(
  date: string,
  zone: string,
  schedule: ScheduleWindow[],
  slotMinutes: number,
): Slot[] {
  const day = DateTime.fromISO(date, { zone }).startOf('day');
  if (!day.isValid) return [];
  const dayOfWeek = day.weekday % 7; // luxon: 1 = Monday … 7 = Sunday → 0 = Sunday
  const slots: Slot[] = [];
  for (const window of schedule.filter((w) => w.dayOfWeek === dayOfWeek)) {
    const end = minutesOf(window.end);
    for (
      let start = minutesOf(window.start);
      start + slotMinutes <= end;
      start += slotMinutes
    ) {
      // Clock time, not elapsed time: on a daylight-saving day, 09:00 is still 09:00.
      const startsAt = day.set({
        hour: Math.floor(start / 60),
        minute: start % 60,
      });
      // A time that doesn't exist that day (the hour skipped in spring) has no slot.
      if (startsAt.hour * 60 + startsAt.minute !== start) continue;
      slots.push({
        startsAt: startsAt.toUTC().toJSDate(),
        endsAt: startsAt.plus({ minutes: slotMinutes }).toUTC().toJSDate(),
        branch: window.branch ?? null,
      });
    }
  }
  return slots.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}

/** The slot that starts exactly at `startsAt`, if the doctor works then. */
export function findSlot(
  startsAt: Date,
  zone: string,
  schedule: ScheduleWindow[],
  slotMinutes: number,
): Slot | null {
  const localDate = DateTime.fromJSDate(startsAt, { zone }).toISODate();
  if (!localDate) return null;
  return (
    slotsForDate(localDate, zone, schedule, slotMinutes).find(
      (s) => s.startsAt.getTime() === startsAt.getTime(),
    ) ?? null
  );
}

export { windowAt } from '../doctors/schedule.util';

/** Formats an instant for people, in the clinic timezone ("Tue 3 Mar 2026, 10:30"). */
export function formatLocal(date: Date, zone: string): string {
  return DateTime.fromJSDate(date, { zone }).toFormat('ccc d LLL yyyy, HH:mm');
}

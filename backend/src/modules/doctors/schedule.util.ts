import { DateTime } from 'luxon';
import { BadRequestException } from '@nestjs/common';
import type { WorkingHours } from './schemas/doctor.schema';

/** A weekly window; `branch` is optional for callers that don't care where. */
export type ScheduleWindow = Pick<WorkingHours, 'dayOfWeek' | 'start' | 'end'> &
  Partial<Pick<WorkingHours, 'branch'>>;

export function minutesOf(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

/** Rejects windows that end before they start or overlap another window on the same day. */
export function assertValidSchedule(
  schedule: ScheduleWindow[],
  slotMinutes: number,
): void {
  const byDay = new Map<number, ScheduleWindow[]>();
  for (const entry of schedule) {
    const start = minutesOf(entry.start);
    const end = minutesOf(entry.end);
    if (end <= start) {
      throw new BadRequestException(
        `Working hours on day ${entry.dayOfWeek} end before they start`,
      );
    }
    if (end - start < slotMinutes) {
      throw new BadRequestException(
        `Working hours on day ${entry.dayOfWeek} are shorter than one ${slotMinutes}-minute slot`,
      );
    }
    byDay.set(entry.dayOfWeek, [...(byDay.get(entry.dayOfWeek) ?? []), entry]);
  }
  for (const [day, entries] of byDay) {
    const sorted = [...entries].sort(
      (a, b) => minutesOf(a.start) - minutesOf(b.start),
    );
    for (let i = 1; i < sorted.length; i++) {
      if (minutesOf(sorted[i].start) < minutesOf(sorted[i - 1].end)) {
        throw new BadRequestException(`Working hours overlap on day ${day}`);
      }
    }
  }
}

/** The weekly window that an instant falls in (clinic time), if any. */
export function windowAt<W extends ScheduleWindow>(
  instant: Date,
  zone: string,
  schedule: W[],
): W | null {
  const local = DateTime.fromJSDate(instant, { zone });
  const dayOfWeek = local.weekday % 7;
  const minutes = local.hour * 60 + local.minute;
  return (
    schedule.find(
      (w) =>
        w.dayOfWeek === dayOfWeek &&
        minutesOf(w.start) <= minutes &&
        minutes < minutesOf(w.end),
    ) ?? null
  );
}

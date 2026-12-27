import { Injectable } from '@nestjs/common';
import { DateTime } from 'luxon';
import { ConfigService } from '@nestjs/config';
import { Types } from 'mongoose';
import { Observable, Subject, filter } from 'rxjs';
import type { Env } from '../../config/env';

/** Something changed in a doctor's day (at a branch). */
export interface QueueChange {
  doctor: string;
  branch: string | null;
  /** The clinic-local day of the appointment ("2026-10-16"). */
  day: string;
}

/**
 * Tells live waiting-room screens that a queue changed, inside this API instance.
 * Screens connected to another instance catch up with the stream's periodic refresh,
 * so no shared message broker is needed.
 */
@Injectable()
export class QueueEventsService {
  private readonly changes = new Subject<QueueChange>();
  private readonly zone: string;

  constructor(config: ConfigService<Env, true>) {
    this.zone = config.get('APP_TIMEZONE', { infer: true });
  }

  changed(
    ...appointments: Array<{
      doctor: Types.ObjectId;
      branch?: Types.ObjectId | null;
      startsAt: Date;
    }>
  ): void {
    for (const a of appointments)
      this.changes.next({
        doctor: a.doctor.toString(),
        branch: a.branch?.toString() ?? null,
        day: DateTime.fromJSDate(a.startsAt, { zone: this.zone }).toISODate()!,
      });
  }

  /** Changes to today's queue of one doctor / branch (or of everyone). */
  forScope(scope: {
    doctor: Types.ObjectId | null;
    branch: Types.ObjectId | null;
  }): Observable<QueueChange> {
    return this.changes.pipe(
      filter(
        (c) =>
          c.day === DateTime.now().setZone(this.zone).toISODate() &&
          (!scope.doctor || c.doctor === scope.doctor.toString()) &&
          (!scope.branch || c.branch === scope.branch.toString()),
      ),
    );
  }
}

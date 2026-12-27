import { Injectable } from '@nestjs/common';
import { Types } from 'mongoose';
import { Observable, Subject } from 'rxjs';
import type { Actor } from '../../common/types/authenticated-user';

/** A doctor's weekly hours changed. */
export interface ScheduleChange {
  doctorId: Types.ObjectId;
  /** Cancel (and tell the patients of) upcoming appointments outside the new hours. */
  cancelOutside: boolean;
  actor: Actor;
}

/**
 * Tells the appointment book that a doctor's weekly hours changed, so upcoming
 * appointments follow their window to its branch (and, when asked, the ones left
 * outside the hours are cancelled). Doctors don't depend on appointments;
 * appointments listen.
 */
@Injectable()
export class ScheduleEventsService {
  private readonly changes = new Subject<ScheduleChange>();

  get changed(): Observable<ScheduleChange> {
    return this.changes.asObservable();
  }

  emit(change: ScheduleChange): void {
    this.changes.next(change);
  }
}

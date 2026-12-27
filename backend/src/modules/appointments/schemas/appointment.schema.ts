import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types, SchemaTypes } from 'mongoose';
import { Role } from '../../../common/constants/role.enum';
import { SoftDeletable } from '../../../common/mongo/soft-delete';

export type AppointmentDocument = HydratedDocument<Appointment>;

export enum AppointmentStatus {
  Scheduled = 'scheduled',
  Completed = 'completed',
  Cancelled = 'cancelled',
  NoShow = 'no_show',
}

/** Statuses that occupy the doctor's slot. */
export const ACTIVE_STATUSES = [
  AppointmentStatus.Scheduled,
  AppointmentStatus.Completed,
  AppointmentStatus.NoShow,
] as const;

/**
 * Statuses that make a doctor the patient's treating doctor: an upcoming (or
 * unclosed) appointment, or one that took place. A no-show doesn't: the doctor never
 * saw the patient, so marking one can't be used to keep access to the record.
 */
export const CARE_STATUSES = [
  AppointmentStatus.Scheduled,
  AppointmentStatus.Completed,
] as const;

@Schema({ timestamps: true, collection: 'appointments' })
export class Appointment extends SoftDeletable {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Patient', required: true })
  patient!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Doctor', required: true })
  doctor!: Types.ObjectId;

  @Prop({ type: Date, required: true })
  startsAt!: Date;

  /** Booked again after a reschedule in the priority mode: taken first on arrival. */
  @Prop({ default: false })
  priority!: boolean;

  /** The appointment this one replaced, when a reschedule issued a new booking. */
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Appointment', default: null })
  rescheduledFrom!: Types.ObjectId | null;

  @Prop({ type: Date, required: true })
  endsAt!: Date;

  @Prop({
    type: String,
    enum: Object.values(AppointmentStatus),
    default: AppointmentStatus.Scheduled,
  })
  status!: AppointmentStatus;

  /** Why the patient is coming, written by the patient. */
  @Prop({ type: String, trim: true, maxlength: 500, default: null })
  reason!: string | null;

  /**
   * `<doctorId>:<startsAt ISO>` while the appointment holds its slot, removed when it is
   * cancelled or deleted. A unique sparse index on it makes double booking impossible,
   * even for two requests arriving at the same instant.
   */
  @Prop({ type: String, default: undefined })
  slotKey?: string;

  @Prop({ type: Date, default: null })
  cancelledAt!: Date | null;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  cancelledBy!: Types.ObjectId | null;

  /** patient: they cancelled it themselves; otherwise the clinic did (null for old records). */
  @Prop({ type: String, enum: [...Object.values(Role), null], default: null })
  cancelledByRole!: Role | null;

  @Prop({ type: String, trim: true, maxlength: 500, default: null })
  cancellationReason!: string | null;

  @Prop({ type: Date, default: null })
  completedAt!: Date | null;

  /** Set by the front desk when the patient arrives; the doctor's queue is ordered by it. */
  @Prop({ type: Date, default: null })
  checkedInAt!: Date | null;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  checkedInBy!: Types.ObjectId | null;

  @Prop({ type: Date, default: null })
  reminderSentAt!: Date | null;

  /**
   * When the reminder's text/WhatsApp and push copies went out. A retry after a failed
   * email doesn't send them again.
   */
  @Prop({ type: Date, default: null })
  reminderPhoneSentAt!: Date | null;

  /** Set when the appointment moved to another branch with the doctor's hours. */
  @Prop({ type: Date, default: null })
  branchChangedAt!: Date | null;

  /** Where it takes place: the branch of the doctor's working window (null without branches). */
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Branch', default: null })
  branch!: Types.ObjectId | null;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  createdBy!: Types.ObjectId;

  /** Role of whoever booked it (patient, receptionist, admin); null for old records. */
  @Prop({ type: String, default: null })
  createdByRole!: string | null;

  createdAt!: Date;
  updatedAt!: Date;
}

export const AppointmentSchema = SchemaFactory.createForClass(Appointment);
AppointmentSchema.index({ slotKey: 1 }, { unique: true, sparse: true });
AppointmentSchema.index({ doctor: 1, startsAt: 1 });
AppointmentSchema.index({ patient: 1, startsAt: -1 });
AppointmentSchema.index({ status: 1, startsAt: 1 });
AppointmentSchema.index({ branch: 1, startsAt: 1 });

export function slotKeyFor(
  doctorId: Types.ObjectId | string,
  startsAt: Date,
): string {
  return `${doctorId.toString()}:${startsAt.toISOString()}`;
}

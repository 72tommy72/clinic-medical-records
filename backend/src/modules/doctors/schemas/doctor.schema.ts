import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types, SchemaTypes } from 'mongoose';

export type DoctorDocument = HydratedDocument<Doctor>;

/** A working window on one weekday, in the clinic's timezone (APP_TIMEZONE). */
@Schema({ _id: false })
export class WorkingHours {
  /** 0 = Sunday … 6 = Saturday. */
  @Prop({ required: true, min: 0, max: 6 })
  dayOfWeek!: number;

  /** "HH:mm", 24-hour. */
  @Prop({ required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ })
  start!: string;

  /** "HH:mm", 24-hour, after start. */
  @Prop({ required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ })
  end!: string;

  /** Where the doctor works in this window (null for a clinic without branches). */
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Branch', default: null })
  branch!: Types.ObjectId | null;
}

export const WorkingHoursSchema = SchemaFactory.createForClass(WorkingHours);

@Schema({ timestamps: true, collection: 'doctors' })
export class Doctor {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
    unique: true,
  })
  user!: Types.ObjectId;

  @Prop({ required: true, trim: true, maxlength: 100, index: true })
  specialization!: string;

  @Prop({ type: String, trim: true, maxlength: 1000, default: null })
  bio!: string | null;

  /** Licence / medical registration number, as printed on the doctor's credential (MRN-EG-88219). */
  @Prop({ type: String, trim: true, maxlength: 40, default: null })
  licenseNumber!: string | null;

  /** Egyptian Medical Syndicate registration; printed beside the licence. */
  @Prop({ type: String, trim: true, maxlength: 40, default: null })
  syndicateNumber!: string | null;

  /** Length of one bookable slot, in minutes. */
  @Prop({ default: 30, min: 10, max: 120 })
  slotMinutes!: number;

  @Prop({ type: [WorkingHoursSchema], default: [] })
  schedule!: WorkingHours[];

  /** Price of one consultation, in the currency's minor unit (piasters for EGP). Set by admins. */
  @Prop({ default: 0, min: 0 })
  consultationFee!: number;

  /** How a reschedule of this doctor's appointments behaves; inherit = the clinic setting. */
  @Prop({
    enum: ['inherit', 'same_booking', 'rebook', 'priority_new_booking'],
    default: 'inherit',
  })
  rescheduleMode!:
    | 'inherit'
    | 'same_booking'
    | 'rebook'
    | 'priority_new_booking';

  /** False while the doctor's account is blocked: hidden from the directory, not bookable. */
  @Prop({ default: true, index: true })
  active!: boolean;

  createdAt!: Date;
  updatedAt!: Date;
}

export const DoctorSchema = SchemaFactory.createForClass(Doctor);
DoctorSchema.index({ 'schedule.branch': 1 });

import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import { DEFAULT_RESCHEDULE_MODE, RescheduleMode } from './reschedule-mode';

/** One document holds the clinic-wide settings an admin can change at runtime. */
@Schema({ timestamps: true, collection: 'clinicconfig' })
export class ClinicSettings {
  @Prop({ required: true, unique: true, default: 'default' })
  key!: string;

  @Prop({ enum: ['same_booking', 'rebook', 'priority_new_booking'], default: DEFAULT_RESCHEDULE_MODE })
  rescheduleMode!: RescheduleMode;

  /** Ministry of health facility licence, printed on prescriptions and record exports. */
  @Prop({ type: String, trim: true, maxlength: 60, default: null })
  licenseNumber!: string | null;

  /** Commercial / tax registration number, printed beside the licence. */
  @Prop({ type: String, trim: true, maxlength: 60, default: null })
  taxRegistrationNumber!: string | null;

  /** The compliance line at the foot of an English document. */
  @Prop({ type: String, trim: true, maxlength: 200, default: null })
  complianceStatementEn!: string | null;

  /** The same line for an Arabic document. */
  @Prop({ type: String, trim: true, maxlength: 200, default: null })
  complianceStatementAr!: string | null;

  @Prop({ type: Types.ObjectId, ref: 'User', default: null })
  updatedBy!: Types.ObjectId | null;

  createdAt!: Date;
  updatedAt!: Date;
}

export const ClinicSettingsSchema = SchemaFactory.createForClass(ClinicSettings);

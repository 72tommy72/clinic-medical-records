import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types, SchemaTypes } from 'mongoose';
import { SoftDeletable } from '../../../common/mongo/soft-delete';

export type MedicalVisitDocument = HydratedDocument<MedicalVisit>;

/** Vital signs measured during the visit (all optional; limits in vitals.ts). */
@Schema({ _id: false })
export class Vitals {
  @Prop({ type: Number, min: 50, max: 260 }) systolic?: number;
  @Prop({ type: Number, min: 30, max: 160 }) diastolic?: number;
  @Prop({ type: Number, min: 20, max: 250 }) heartRate?: number;
  @Prop({ type: Number, min: 5, max: 80 }) respiratoryRate?: number;
  @Prop({ type: Number, min: 30, max: 45 }) temperatureC?: number;
  @Prop({ type: Number, min: 50, max: 100 }) oxygenSaturation?: number;
  @Prop({ type: Number, min: 0.5, max: 400 }) weightKg?: number;
  @Prop({ type: Number, min: 30, max: 250 }) heightCm?: number;
  @Prop({ type: Number, min: 20, max: 800 }) bloodGlucoseMgDl?: number;
}

/** A doctor's record of one consultation. Prescriptions and files hang off a visit. */
@Schema({ timestamps: true, collection: 'medicalvisits' })
export class MedicalVisit extends SoftDeletable {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Patient', required: true })
  patient!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Doctor', required: true })
  doctor!: Types.ObjectId;

  /** The appointment this visit documents, when it was created from one. */
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Appointment', default: undefined })
  appointment?: Types.ObjectId;

  /**
   * Same as `appointment` while the visit is active (unique: one active visit per
   * appointment). Cleared when the visit goes to the trash, so the appointment can be
   * documented again; set back on restore.
   */
  @Prop({ type: SchemaTypes.ObjectId, default: undefined })
  appointmentKey?: Types.ObjectId;

  @Prop({ required: true, trim: true, maxlength: 2000 })
  complaint!: string;

  @Prop({ required: true, trim: true, maxlength: 2000 })
  diagnosis!: string;

  @Prop({ type: String, trim: true, maxlength: 5000, default: null })
  notes!: string | null;

  @Prop({ type: Vitals, default: null })
  vitals!: Vitals | null;

  createdAt!: Date;
  updatedAt!: Date;
}

export const MedicalVisitSchema = SchemaFactory.createForClass(MedicalVisit);
MedicalVisitSchema.index({ patient: 1, createdAt: -1 });
MedicalVisitSchema.index({ doctor: 1, createdAt: -1 });
MedicalVisitSchema.index({ appointment: 1 }, { sparse: true });
MedicalVisitSchema.index({ appointmentKey: 1 }, { unique: true, sparse: true });

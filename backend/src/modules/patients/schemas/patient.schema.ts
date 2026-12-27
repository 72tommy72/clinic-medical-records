import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types, SchemaTypes } from 'mongoose';

export type PatientDocument = HydratedDocument<Patient>;

export const BLOOD_TYPES = [
  'A+',
  'A-',
  'B+',
  'B-',
  'AB+',
  'AB-',
  'O+',
  'O-',
] as const;
export type BloodType = (typeof BLOOD_TYPES)[number];

@Schema({ _id: false })
export class EmergencyContact {
  @Prop({ required: true, trim: true, maxlength: 100 })
  name!: string;

  @Prop({ required: true, trim: true, maxlength: 30 })
  phone!: string;

  @Prop({ type: String, trim: true, maxlength: 50, default: null })
  relation!: string | null;
}

/** The patient's insurance card, as checked at the front desk. */
@Schema({ _id: false })
export class PatientInsurance {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Insurer', required: true })
  insurer!: Types.ObjectId;

  /** Kept in step with the insurer's name when it changes. */
  @Prop({ required: true, trim: true, maxlength: 120 })
  insurerName!: string;

  @Prop({ required: true, trim: true, maxlength: 50 })
  memberNumber!: string;

  /** This plan's coverage; null = the insurer's usual percentage. */
  @Prop({ type: Number, min: 0, max: 100, default: null })
  coveragePercent!: number | null;

  /** Last day the card is valid (null: no end date). */
  @Prop({ type: Date, default: null })
  validUntil!: Date | null;
}

/** Medical profile of a patient account; created automatically at registration. */
@Schema({ timestamps: true, collection: 'patients' })
export class Patient {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
    unique: true,
  })
  user!: Types.ObjectId;

  /**
   * The clinic's medical record number (MRN-001042). Issued once by the server at
   * registration and never reused; not editable by any client.
   */
  @Prop({ type: String, trim: true, uppercase: true, default: null })
  medicalRecordNumber!: string | null;

  @Prop({ type: String, enum: [...BLOOD_TYPES, null], default: null })
  bloodType!: BloodType | null;

  @Prop({ type: [String], default: [] })
  chronicDiseases!: string[];

  @Prop({ type: [String], default: [] })
  allergies!: string[];

  @Prop({ type: EmergencyContact, default: null })
  emergencyContact!: EmergencyContact | null;

  @Prop({ type: PatientInsurance, default: null })
  insurance!: PatientInsurance | null;

  createdAt!: Date;
  updatedAt!: Date;
}

export const PatientSchema = SchemaFactory.createForClass(Patient);
PatientSchema.index({ 'insurance.insurer': 1 }, { sparse: true });
/** Two patients can never share a number; rows from before the field existed are null. */
PatientSchema.index(
  { medicalRecordNumber: 1 },
  {
    unique: true,
    partialFilterExpression: { medicalRecordNumber: { $type: 'string' } },
  },
);

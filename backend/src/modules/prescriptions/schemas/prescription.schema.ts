import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types, SchemaTypes } from 'mongoose';
import { SoftDeletable } from '../../../common/mongo/soft-delete';

export type PrescriptionDocument = HydratedDocument<Prescription>;

@Schema({ timestamps: true, collection: 'prescriptions' })
export class Prescription extends SoftDeletable {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'MedicalVisit', required: true })
  visit!: Types.ObjectId;

  /** Copied from the visit so a patient's prescriptions can be listed without a join. */
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Patient', required: true })
  patient!: Types.ObjectId;

  /** The prescribing doctor: always the doctor who wrote the visit. */
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Doctor', required: true })
  doctor!: Types.ObjectId;

  @Prop({ required: true, trim: true, maxlength: 200 })
  medicationName!: string;

  @Prop({ required: true, trim: true, maxlength: 200 })
  dosage!: string;

  @Prop({ required: true, trim: true, maxlength: 200 })
  duration!: string;

  @Prop({ type: String, trim: true, maxlength: 1000, default: null })
  instructions!: string | null;

  /** The form the medicine comes in: "Film-coated tablet", "Capsule", "Cream". */
  @Prop({ type: String, trim: true, maxlength: 60, default: null })
  dosageForm!: string | null;

  /** One dispensed pack: "1 strip (10 tablets)", "1 bottle (120 ml)". */
  @Prop({ type: String, trim: true, maxlength: 80, default: null })
  packSize!: string | null;

  /** Further dispensings allowed; 0 is a single, non-repeatable order. */
  @Prop({ type: Number, min: 0, max: 12, default: 0 })
  refills!: number;

  /**
   * The number printed on the document ("RX-2026-000042"): one per visit, from a
   * sequence that runs per year, so a page can be read out and filed by it. Rows
   * written before numbering existed get theirs the first time they are read or
   * printed (see `withNumbers` in the service, and `backfill-rx-numbers.js`).
   */
  @Prop({ type: String, trim: true, default: null })
  documentNumber!: string | null;

  /** The public identifier the printed QR carries (8 hex characters). */
  @Prop({ type: String, trim: true, uppercase: true, default: null })
  verificationCode!: string | null;

  /** sha256 over the prescription's printed content, so a printout can be checked. */
  @Prop({ type: String, default: null })
  contentHash!: string | null;

  createdAt!: Date;
  updatedAt!: Date;
}

export const PrescriptionSchema = SchemaFactory.createForClass(Prescription);
PrescriptionSchema.index({ visit: 1 });
PrescriptionSchema.index({ patient: 1, createdAt: -1 });
PrescriptionSchema.index({ doctor: 1, createdAt: -1 });
PrescriptionSchema.index(
  { verificationCode: 1 },
  { unique: true, partialFilterExpression: { verificationCode: { $type: 'string' } } },
);

import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export type DiagnosticTestDocument = HydratedDocument<DiagnosticTest>;

export const TEST_TYPES = ['lab', 'imaging'] as const;
export type TestType = (typeof TEST_TYPES)[number];

/**
 * A test doctors can order: a lab test (with a unit and reference range, so results
 * can be flagged) or an imaging study (a written report). Kept by admins.
 */
@Schema({ timestamps: true, collection: 'diagnostictests' })
export class DiagnosticTest {
  @Prop({ required: true, trim: true, maxlength: 120 })
  name!: string;

  /** Lower-cased name: one test per name. */
  @Prop({ required: true, unique: true })
  nameKey!: string;

  /** Short code (LOINC or the lab's own), optional. */
  @Prop({ type: String, trim: true, maxlength: 30, default: null })
  code!: string | null;

  @Prop({ type: String, enum: TEST_TYPES, required: true })
  type!: TestType;

  /** mg/dL, g/dL, %, … (lab tests with numeric results). */
  @Prop({ type: String, trim: true, maxlength: 30, default: null })
  unit!: string | null;

  @Prop({ type: Number, default: null })
  referenceLow!: number | null;

  @Prop({ type: Number, default: null })
  referenceHigh!: number | null;

  /** For results that aren't a number: "Negative", "Not detected"… */
  @Prop({ type: String, trim: true, maxlength: 120, default: null })
  referenceText!: string | null;

  /** Values beyond these are flagged critical. */
  @Prop({ type: Number, default: null })
  criticalLow!: number | null;

  @Prop({ type: Number, default: null })
  criticalHigh!: number | null;

  /** The price-list item used when an order is billed. */
  @Prop({ type: SchemaTypes.ObjectId, ref: 'BillingService', default: null })
  billingService!: Types.ObjectId | null;

  @Prop({ default: true })
  active!: boolean;

  createdAt!: Date;
  updatedAt!: Date;
}

export const DiagnosticTestSchema =
  SchemaFactory.createForClass(DiagnosticTest);

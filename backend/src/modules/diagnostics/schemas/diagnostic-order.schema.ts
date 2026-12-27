import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { TEST_TYPES, type TestType } from './diagnostic-test.schema';

export type DiagnosticOrderDocument = HydratedDocument<DiagnosticOrder>;

export enum OrderStatus {
  /** Nothing resulted yet. */
  Ordered = 'ordered',
  /** Some results are in. */
  InProgress = 'in_progress',
  /** Every test has a result; the patient can see them. */
  Completed = 'completed',
  Cancelled = 'cancelled',
}

export const RESULT_FLAGS = [
  'normal',
  'low',
  'high',
  'critical_low',
  'critical_high',
  'abnormal',
] as const;
export type ResultFlag = (typeof RESULT_FLAGS)[number];

@Schema({ _id: false })
export class TestResult {
  /** As reported: "7.2", "Negative", … */
  @Prop({ required: true, trim: true, maxlength: 200 })
  value!: string;

  /** The value as a number, when it is one (for trends and flags). */
  @Prop({ type: Number, default: null })
  numericValue!: number | null;

  @Prop({ type: String, enum: [...RESULT_FLAGS, null], default: null })
  flag!: ResultFlag | null;

  @Prop({ type: String, trim: true, maxlength: 1000, default: null })
  comment!: string | null;

  /** Imaging: the radiologist's report. */
  @Prop({ type: String, trim: true, maxlength: 10000, default: null })
  report!: string | null;

  /** Scans or lab sheets uploaded to the visit (medical files). */
  @Prop({ type: [SchemaTypes.ObjectId], ref: 'MedicalFile', default: [] })
  files!: Types.ObjectId[];

  @Prop({ type: Date, required: true })
  resultedAt!: Date;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  resultedBy!: Types.ObjectId;
}

/** One test in an order, with the test's details as they were when ordered. */
@Schema()
export class OrderItem {
  _id!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'DiagnosticTest', required: true })
  test!: Types.ObjectId;

  @Prop({ required: true })
  name!: string;

  @Prop({ type: String, enum: TEST_TYPES, required: true })
  type!: TestType;

  @Prop({ type: String, default: null })
  unit!: string | null;

  @Prop({ type: Number, default: null })
  referenceLow!: number | null;

  @Prop({ type: Number, default: null })
  referenceHigh!: number | null;

  @Prop({ type: String, default: null })
  referenceText!: string | null;

  @Prop({ type: Number, default: null })
  criticalLow!: number | null;

  @Prop({ type: Number, default: null })
  criticalHigh!: number | null;

  @Prop({ type: TestResult, default: null })
  result!: TestResult | null;
}

export const OrderItemSchema = SchemaFactory.createForClass(OrderItem);

/** Tests a doctor orders during a visit, and their results. */
@Schema({ timestamps: true, collection: 'diagnosticorders' })
export class DiagnosticOrder {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Patient', required: true })
  patient!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Doctor', required: true })
  doctor!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'MedicalVisit', required: true })
  visit!: Types.ObjectId;

  @Prop({ type: [OrderItemSchema], required: true })
  items!: OrderItem[];

  @Prop({ type: String, enum: ['routine', 'urgent'], default: 'routine' })
  priority!: 'routine' | 'urgent';

  /** Why the tests are ordered (for the lab / radiologist). */
  @Prop({ type: String, trim: true, maxlength: 1000, default: null })
  clinicalNotes!: string | null;

  @Prop({
    type: String,
    enum: Object.values(OrderStatus),
    default: OrderStatus.Ordered,
    index: true,
  })
  status!: OrderStatus;

  @Prop({ type: Date, default: null })
  completedAt!: Date | null;

  @Prop({ type: Date, default: null })
  cancelledAt!: Date | null;

  @Prop({ type: String, trim: true, maxlength: 300, default: null })
  cancelReason!: string | null;

  /** When the patient was told the results are ready (once). */
  @Prop({ type: Date, default: null })
  resultsNotifiedAt!: Date | null;

  createdAt!: Date;
  updatedAt!: Date;
}

export const DiagnosticOrderSchema =
  SchemaFactory.createForClass(DiagnosticOrder);
DiagnosticOrderSchema.index({ patient: 1, createdAt: -1 });
DiagnosticOrderSchema.index({ doctor: 1, createdAt: -1 });
DiagnosticOrderSchema.index({ visit: 1 });
DiagnosticOrderSchema.index({ patient: 1, 'items.test': 1 });

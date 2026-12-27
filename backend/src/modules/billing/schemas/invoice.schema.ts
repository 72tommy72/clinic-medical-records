import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export type InvoiceDocument = HydratedDocument<Invoice>;

/**
 * Where the invoice stands. unpaid / partially_paid: the patient owes money.
 * awaiting_insurer: the patient's part is settled, the insurer's isn't yet.
 * paid: nothing is owed by anyone (some of it may have been refunded).
 * refunded: nothing is owed and everything the patient paid was given back.
 */
export enum InvoiceStatus {
  Unpaid = 'unpaid',
  PartiallyPaid = 'partially_paid',
  AwaitingInsurer = 'awaiting_insurer',
  Paid = 'paid',
  Refunded = 'refunded',
  Void = 'void',
}

/**
 * pending: to be sent to the insurer. submitted: sent. approved / partially_approved /
 * rejected: the insurer decided (what it declined moves to the patient). paid: the
 * insurer paid what it approved. cancelled: the invoice was voided.
 */
export enum ClaimStatus {
  Pending = 'pending',
  Submitted = 'submitted',
  Approved = 'approved',
  PartiallyApproved = 'partially_approved',
  Rejected = 'rejected',
  Paid = 'paid',
  /** The insurer won't pay the rest: written off by the clinic, or moved to the patient. */
  WrittenOff = 'written_off',
  Cancelled = 'cancelled',
}

export const PAYMENT_METHODS = [
  'cash',
  'card',
  'wallet',
  'bank_transfer',
  'online',
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export type PaymentKind = 'payment' | 'refund' | 'correction';
/** Who the money came from (or went back to). */
export type Payer = 'patient' | 'insurer';

@Schema({ _id: false })
export class InvoiceLine {
  @Prop({ required: true, trim: true, maxlength: 200 })
  description!: string;

  @Prop({ required: true, min: 1, max: 100 })
  quantity!: number;

  /** In the currency's minor unit. */
  @Prop({ required: true, min: 0 })
  unitPrice!: number;

  @Prop({ required: true, min: 0 })
  total!: number;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'BillingService', default: null })
  service!: Types.ObjectId | null;

  /** VAT applies to this line (see the invoice's taxRate). */
  @Prop({ default: false })
  taxable!: boolean;
}

/** The patient's insurance as it was when the invoice was issued. */
@Schema({ _id: false })
export class InvoiceCoverage {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Insurer', required: true })
  insurer!: Types.ObjectId;

  @Prop({ required: true })
  insurerName!: string;

  @Prop({ required: true })
  memberNumber!: string;

  @Prop({ required: true, min: 0, max: 100 })
  percent!: number;
}

/** The insurer's part of the invoice and where its claim stands. */
@Schema({ _id: false })
export class InvoiceClaim {
  @Prop({
    type: String,
    enum: Object.values(ClaimStatus),
    required: true,
  })
  status!: ClaimStatus;

  /** Claimed from the insurer, in minor units. */
  @Prop({ required: true, min: 0 })
  amount!: number;

  /** What the insurer accepted to pay (null until it decides). */
  @Prop({ type: Number, min: 0, default: null })
  approvedAmount!: number | null;

  @Prop({ required: true, min: 0, default: 0 })
  paidAmount!: number;

  /** The insurer's claim or approval number. */
  @Prop({ type: String, trim: true, maxlength: 100, default: null })
  reference!: string | null;

  @Prop({ type: String, trim: true, maxlength: 300, default: null })
  note!: string | null;

  @Prop({ type: Date, default: null })
  submittedAt!: Date | null;

  @Prop({ type: Date, default: null })
  decidedAt!: Date | null;

  @Prop({ type: Date, default: null })
  paidAt!: Date | null;

  /** What was left unpaid when the claim was written off. */
  @Prop({ type: Number, min: 0, default: 0 })
  writtenOffAmount!: number;

  /** The written-off amount was moved to the patient's share instead of absorbed. */
  @Prop({ type: Boolean, default: false })
  writtenOffToPatient!: boolean;

  @Prop({ type: Date, default: null })
  writtenOffAt!: Date | null;
}

/**
 * Taken before an online refund is sent to the gateway and cleared when it is
 * recorded, so the same money is never refunded twice (two admins, a retry after a
 * timeout). Other refunds wait while it is held; it lapses after a while in case
 * the process stopped in between.
 */
@Schema({ _id: false })
export class InvoiceRefundLock {
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  id!: Types.ObjectId;

  @Prop({ required: true, min: 1 })
  amount!: number;

  @Prop({ required: true })
  reference!: string;

  @Prop({ type: Date, required: true })
  at!: Date;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  by!: Types.ObjectId;
}

@Schema()
export class InvoicePayment {
  _id!: Types.ObjectId;

  /**
   * payment: money received. refund: money given back, not owed again.
   * correction: a payment recorded by mistake, reversed; owed again.
   */
  @Prop({
    type: String,
    enum: ['payment', 'refund', 'correction'],
    required: true,
  })
  kind!: PaymentKind;

  /** Positive, in the currency's minor unit. */
  @Prop({ required: true, min: 1 })
  amount!: number;

  @Prop({ type: String, enum: ['patient', 'insurer'], default: 'patient' })
  payer!: Payer;

  @Prop({ type: String, enum: PAYMENT_METHODS, required: true })
  method!: PaymentMethod;

  /** Card slip, wallet transaction or gateway id. */
  @Prop({ type: String, trim: true, maxlength: 100, default: null })
  reference!: string | null;

  @Prop({ type: String, trim: true, maxlength: 300, default: null })
  note!: string | null;

  @Prop({ type: Date, required: true })
  at!: Date;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  by!: Types.ObjectId;
}

export const InvoicePaymentSchema =
  SchemaFactory.createForClass(InvoicePayment);

/**
 * A bill to a patient. Amounts are integers in the currency's minor unit, so no
 * rounding ever happens. Payments and refunds are appended, never edited.
 */
@Schema({ timestamps: true, collection: 'invoices' })
export class Invoice {
  /** "INV-2026-000123": sequential per year. */
  @Prop({ required: true, unique: true })
  number!: string;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Patient', required: true })
  patient!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Appointment', default: null })
  appointment!: Types.ObjectId | null;

  /**
   * The appointment id while the invoice is not void; a unique sparse index on it
   * stops an appointment from being billed twice, even by two desks at once.
   */
  @Prop({ type: String, default: undefined })
  appointmentKey?: string;

  /** A lab/imaging order this invoice bills. */
  @Prop({ type: SchemaTypes.ObjectId, ref: 'DiagnosticOrder', default: null })
  order!: Types.ObjectId | null;

  /** The order id while the invoice is not void (one invoice per order). */
  @Prop({ type: String, default: undefined })
  orderKey?: string;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Doctor', default: null })
  doctor!: Types.ObjectId | null;

  /** The branch that issued it (null for a clinic without branches). */
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Branch', default: null })
  branch!: Types.ObjectId | null;

  @Prop({ type: [InvoiceLine], required: true })
  lines!: InvoiceLine[];

  @Prop({ required: true, min: 0 })
  subtotal!: number;

  @Prop({ required: true, min: 0, default: 0 })
  discount!: number;

  /** VAT rate applied to taxable lines, in percent (0 when the clinic charges none). */
  @Prop({ required: true, min: 0, max: 100, default: 0 })
  taxRate!: number;

  @Prop({ required: true, min: 0, default: 0 })
  tax!: number;

  /** subtotal − discount + tax. */
  @Prop({ required: true, min: 0 })
  total!: number;

  @Prop({ type: InvoiceCoverage, default: null })
  coverage!: InvoiceCoverage | null;

  /**
   * The patient's part of the total (all of it without insurance). Grows when an
   * insurer declines part of the claim.
   */
  @Prop({ required: true, min: 0 })
  patientShare!: number;

  @Prop({ type: InvoiceClaim, default: null })
  claim!: InvoiceClaim | null;

  /** The patient's payments minus refunds (insurer payments are on the claim). */
  @Prop({ required: true, min: 0, default: 0 })
  amountPaid!: number;

  /** Money given back to the patient (refunds; corrections are not money given back). */
  @Prop({ required: true, min: 0, default: 0 })
  amountRefunded!: number;

  /**
   * The part of the refunds that settled the invoice (is not owed again); the rest
   * returned an overpayment. Fixed at each refund. The patient's balance is
   * patientShare − amountPaid − amountCredited.
   */
  @Prop({ required: true, min: 0, default: 0 })
  amountCredited!: number;

  /** An online refund sent to the payment gateway and not yet recorded. */
  @Prop({ type: InvoiceRefundLock, default: null })
  refundLock!: InvoiceRefundLock | null;

  @Prop({
    type: String,
    enum: Object.values(InvoiceStatus),
    required: true,
    index: true,
  })
  status!: InvoiceStatus;

  @Prop({ required: true })
  currency!: string;

  @Prop({ type: [InvoicePaymentSchema], default: [] })
  payments!: InvoicePayment[];

  @Prop({ type: String, trim: true, maxlength: 500, default: null })
  notes!: string | null;

  @Prop({ type: Date, required: true })
  issuedAt!: Date;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  issuedBy!: Types.ObjectId;

  @Prop({ type: Date, default: null })
  voidedAt!: Date | null;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  voidedBy!: Types.ObjectId | null;

  @Prop({ type: String, trim: true, maxlength: 300, default: null })
  voidReason!: string | null;

  createdAt!: Date;
  updatedAt!: Date;
}

export const InvoiceSchema = SchemaFactory.createForClass(Invoice);
InvoiceSchema.index({ appointmentKey: 1 }, { unique: true, sparse: true });
InvoiceSchema.index({ orderKey: 1 }, { unique: true, sparse: true });
InvoiceSchema.index({ patient: 1, issuedAt: -1 });
InvoiceSchema.index({ issuedAt: -1 });
InvoiceSchema.index({ doctor: 1, issuedAt: -1 });
InvoiceSchema.index({ 'payments.at': 1 });
InvoiceSchema.index({ branch: 1, issuedAt: -1 });
InvoiceSchema.index({ 'claim.status': 1, issuedAt: -1 });
InvoiceSchema.index({ 'coverage.insurer': 1, issuedAt: -1 });

import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { Role } from '../../../common/constants/role.enum';

export type OnlinePaymentDocument = HydratedDocument<OnlinePayment>;

export enum OnlinePaymentStatus {
  Pending = 'pending',
  Succeeded = 'succeeded',
  Failed = 'failed',
  /**
   * The gateway took a different amount or currency than the checkout asked for: not
   * recorded on the invoice; an admin checks it with the provider.
   */
  NeedsReview = 'needs_review',
  /** An admin dealt with a payment that needed review. */
  Resolved = 'resolved',
}

/**
 * One attempt to pay an invoice online: created when the patient (or the desk) opens
 * a checkout, settled by the gateway's signed callback. The checkout link itself is
 * not stored (it carries the gateway's client secret).
 */
@Schema({ timestamps: true, collection: 'onlinepayments' })
export class OnlinePayment {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Invoice', required: true })
  invoice!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Patient', required: true })
  patient!: Types.ObjectId;

  /** Our reference for the gateway ("op_<id>"). */
  @Prop({ required: true, unique: true })
  reference!: string;

  @Prop({ required: true })
  provider!: string;

  @Prop({ required: true, min: 1 })
  amount!: number;

  @Prop({ required: true })
  currency!: string;

  @Prop({
    type: String,
    enum: Object.values(OnlinePaymentStatus),
    default: OnlinePaymentStatus.Pending,
  })
  status!: OnlinePaymentStatus;

  /** The gateway's order id (its callbacks carry it). */
  @Prop({ type: String, default: null })
  providerOrderId!: string | null;

  @Prop({ type: String, default: null })
  providerIntentionId!: string | null;

  /** The gateway's transaction id once it reports one. */
  @Prop({ type: String, default: null })
  transactionId!: string | null;

  @Prop({ type: Date, required: true })
  expiresAt!: Date;

  @Prop({ type: Date, default: null })
  completedAt!: Date | null;

  /** What the gateway reported when it didn't match (needs review). */
  @Prop({ type: Number, default: null })
  reportedAmount!: number | null;

  @Prop({ type: String, default: null })
  reportedCurrency!: string | null;

  @Prop({ type: Date, default: null })
  reviewedAt!: Date | null;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  reviewedBy!: Types.ObjectId | null;

  @Prop({ type: String, trim: true, maxlength: 500, default: null })
  reviewNote!: string | null;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  createdBy!: Types.ObjectId;

  @Prop({ type: String, enum: Object.values(Role), required: true })
  createdByRole!: Role;

  createdAt!: Date;
  updatedAt!: Date;
}

export const OnlinePaymentSchema = SchemaFactory.createForClass(OnlinePayment);
OnlinePaymentSchema.index({ providerOrderId: 1 }, { sparse: true });
OnlinePaymentSchema.index({ invoice: 1, createdAt: -1 });
OnlinePaymentSchema.index({ status: 1, createdAt: -1 });

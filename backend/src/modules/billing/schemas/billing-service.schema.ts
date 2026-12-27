import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type BillingServiceDocument = HydratedDocument<BillingService>;

/** A priced item of the clinic's price list (a procedure, a test, a certificate…). */
@Schema({ timestamps: true, collection: 'billingservices' })
export class BillingService {
  @Prop({ required: true, trim: true, maxlength: 120 })
  name!: string;

  /** Lower-cased name: one entry per name. */
  @Prop({ required: true, unique: true })
  nameKey!: string;

  /** In the currency's minor unit. */
  @Prop({ required: true, min: 0 })
  price!: number;

  /** VAT applies (when the clinic charges tax: TAX_RATE_PERCENT). */
  @Prop({ default: false })
  taxable!: boolean;

  @Prop({ default: true })
  active!: boolean;

  createdAt!: Date;
  updatedAt!: Date;
}

export const BillingServiceSchema =
  SchemaFactory.createForClass(BillingService);

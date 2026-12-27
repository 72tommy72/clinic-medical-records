import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type InsurerDocument = HydratedDocument<Insurer>;

/** An insurance company (or a company's medical plan) the clinic bills. */
@Schema({ timestamps: true, collection: 'insurers' })
export class Insurer {
  @Prop({ required: true, trim: true, maxlength: 120 })
  name!: string;

  /** Lower-cased name: one insurer per name. */
  @Prop({ required: true, unique: true })
  nameKey!: string;

  /** Share of an invoice the insurer usually covers, 0–100. A patient's policy can override it. */
  @Prop({ required: true, min: 0, max: 100 })
  defaultCoveragePercent!: number;

  @Prop({ type: String, trim: true, maxlength: 30, default: null })
  phone!: string | null;

  @Prop({
    type: String,
    trim: true,
    lowercase: true,
    maxlength: 254,
    default: null,
  })
  email!: string | null;

  @Prop({ type: String, trim: true, maxlength: 500, default: null })
  notes!: string | null;

  @Prop({ default: true })
  active!: boolean;

  createdAt!: Date;
  updatedAt!: Date;
}

export const InsurerSchema = SchemaFactory.createForClass(Insurer);

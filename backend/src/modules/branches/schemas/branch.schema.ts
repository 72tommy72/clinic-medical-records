import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type BranchDocument = HydratedDocument<Branch>;

/**
 * A location of the clinic. Doctors' weekly hours say at which branch they work, so
 * every slot, appointment and invoice carries its branch. A clinic with one location
 * needs no branches at all: everything works with `branch: null`.
 */
@Schema({ timestamps: true, collection: 'branches' })
export class Branch {
  @Prop({ required: true, trim: true, maxlength: 100 })
  name!: string;

  /** Lower-cased name: one branch per name. */
  @Prop({ required: true, unique: true })
  nameKey!: string;

  @Prop({ required: true, trim: true, maxlength: 300 })
  address!: string;

  @Prop({ type: String, trim: true, maxlength: 30, default: null })
  phone!: string | null;

  /** Link to a map (Google Maps…), shown to patients. */
  @Prop({ type: String, trim: true, maxlength: 500, default: null })
  mapUrl!: string | null;

  /** Inactive branches are hidden and can't be scheduled; history keeps them. */
  @Prop({ default: true, index: true })
  active!: boolean;

  createdAt!: Date;
  updatedAt!: Date;
}

export const BranchSchema = SchemaFactory.createForClass(Branch);

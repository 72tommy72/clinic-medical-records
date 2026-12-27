import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export type DoctorTimeOffDocument = HydratedDocument<DoctorTimeOff>;

/**
 * A period when a doctor doesn't see patients (leave, a conference), on top of the
 * weekly schedule — or, with no doctor, when the whole clinic is closed (a public
 * holiday). Slots inside it are not bookable.
 */
@Schema({ timestamps: true, collection: 'doctortimeoffs' })
export class DoctorTimeOff {
  /** null: a clinic closure, for every doctor. */
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Doctor', default: null })
  doctor!: Types.ObjectId | null;

  @Prop({ type: Date, required: true })
  startsAt!: Date;

  /** Exclusive end. */
  @Prop({ type: Date, required: true })
  endsAt!: Date;

  @Prop({ type: String, trim: true, maxlength: 200, default: null })
  reason!: string | null;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  createdBy!: Types.ObjectId;

  createdAt!: Date;
  updatedAt!: Date;
}

export const DoctorTimeOffSchema = SchemaFactory.createForClass(DoctorTimeOff);
DoctorTimeOffSchema.index({ doctor: 1, startsAt: 1, endsAt: 1 });

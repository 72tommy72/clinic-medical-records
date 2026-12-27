import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';

/** Sequence numbers (one document per sequence, e.g. "invoice:2026"). */
@Schema({ collection: 'counters', versionKey: false })
export class Counter {
  @Prop({ type: String, required: true })
  _id!: string;

  @Prop({ required: true, default: 0 })
  seq!: number;

  /**
   * Set on the counters that hold a document number instead of a count (one per visit
   * for a prescription page: `rxvisit:<visit id>`), so two rows of the same visit
   * always print the same number.
   */
  @Prop({ type: String, trim: true, default: null })
  number!: string | null;
}

export const CounterSchema = SchemaFactory.createForClass(Counter);

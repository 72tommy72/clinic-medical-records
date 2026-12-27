import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export type DeviceDocument = HydratedDocument<Device>;

export const DEVICE_PLATFORMS = ['android', 'ios', 'web'] as const;
export type DevicePlatform = (typeof DEVICE_PLATFORMS)[number];

/**
 * A phone (or browser) that receives push notifications. Tied to the session that
 * registered it: once that session is signed out or expires, the device gets nothing.
 */
@Schema({ timestamps: true, collection: 'devices' })
export class Device {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  user!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Session', required: true })
  session!: Types.ObjectId;

  /** The FCM registration token. One device, one row, whoever last signed in on it. */
  @Prop({ required: true, maxlength: 4096 })
  token!: string;

  @Prop({ type: String, enum: DEVICE_PLATFORMS, required: true })
  platform!: DevicePlatform;

  @Prop({ type: Date, required: true })
  lastSeenAt!: Date;

  createdAt!: Date;
  updatedAt!: Date;
}

export const DeviceSchema = SchemaFactory.createForClass(Device);
DeviceSchema.index({ token: 1 }, { unique: true });
DeviceSchema.index({ user: 1 });

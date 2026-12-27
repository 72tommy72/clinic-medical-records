import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types, SchemaTypes } from 'mongoose';
import { Role } from '../../../common/constants/role.enum';

export type SessionDocument = HydratedDocument<Session>;

/**
 * One login on one device. Access tokens carry the session id (`sid`) and are
 * accepted only while the session is active, so revoking a session logs that
 * device out immediately. The refresh token is stored only as a keyed hash.
 */
@Schema({ timestamps: true, collection: 'sessions' })
export class Session {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  })
  user!: Types.ObjectId;

  /** Snapshot of the claims put into access tokens for this session. */
  @Prop({ type: String, enum: Object.values(Role), required: true })
  role!: Role;

  @Prop({ type: SchemaTypes.ObjectId, default: null })
  patientId!: Types.ObjectId | null;

  @Prop({ type: SchemaTypes.ObjectId, default: null })
  doctorId!: Types.ObjectId | null;

  @Prop({ required: true, select: false })
  refreshTokenHash!: string;

  /** Hash of the refresh token this one replaced: presenting it again is a replay. */
  @Prop({ type: String, default: null, select: false })
  previousRefreshTokenHash!: string | null;

  /** When the refresh token (and therefore the session) expires. */
  @Prop({ type: Date, required: true })
  expiresAt!: Date;

  @Prop({ type: Date, default: null })
  revokedAt!: Date | null;

  @Prop({ type: String, default: null })
  revokedReason!: string | null;

  @Prop({ type: Date, default: null })
  lastUsedAt!: Date | null;

  /** Signed in with a second factor, or turned two-factor on during this session. */
  @Prop({ type: Boolean, default: false })
  twoFactorVerified!: boolean;

  @Prop({ type: String, default: null, maxlength: 300 })
  userAgent!: string | null;

  @Prop({ type: String, default: null, maxlength: 64 })
  ip!: string | null;

  createdAt!: Date;
  updatedAt!: Date;
}

export const SessionSchema = SchemaFactory.createForClass(Session);
// TTL last: MongoDB deletes the document once expiresAt has passed.
SessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

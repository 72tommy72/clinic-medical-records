import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { Role } from '../../../common/constants/role.enum';

export type UserDocument = HydratedDocument<User>;

export enum Gender {
  Male = 'male',
  Female = 'female',
}

/** Language of the emails and text messages a user receives. */
export enum Language {
  English = 'en',
  Arabic = 'ar',
}

/** How phone messages reach the patient: text message or WhatsApp. */
export enum PhoneChannel {
  Sms = 'sms',
  WhatsApp = 'whatsapp',
}

@Schema({ _id: false })
export class TwoFactor {
  /** AES-256-GCM encrypted TOTP secret of the active setup. */
  @Prop({ type: String, default: null })
  secret!: string | null;

  /** Secret created by "set up", waiting for the first valid code to be confirmed. */
  @Prop({ type: String, default: null })
  pendingSecret!: string | null;

  /** Keyed hashes of the recovery codes that have not been used yet. */
  @Prop({ type: [String], default: [] })
  recoveryCodeHashes!: string[];

  /** Last accepted time step: a code is accepted once only. */
  @Prop({ default: 0 })
  lastUsedStep!: number;

  @Prop({ type: Date, default: null })
  enabledAt!: Date | null;

  /** Wrong codes in a row; the sign-in step locks for a while after too many. */
  @Prop({ default: 0 })
  failedAttempts!: number;

  @Prop({ type: Date, default: null })
  lockedUntil!: Date | null;
}

@Schema({ _id: false })
export class EmailConfirmation {
  @Prop({ required: true })
  tokenHash!: string;

  @Prop({ type: Date, required: true })
  expiresAt!: Date;
}

@Schema({ _id: false })
export class PasswordReset {
  @Prop({ required: true })
  codeHash!: string;

  @Prop({ type: Date, required: true })
  expiresAt!: Date;

  @Prop({ default: 0 })
  attempts!: number;

  /** "invite" codes are issued when an admin creates a doctor account. */
  @Prop({ type: String, enum: ['reset', 'invite'], default: 'reset' })
  purpose!: 'reset' | 'invite';

  /** When the code was issued; limits how often a new code can be requested. */
  @Prop({ type: Date, default: null })
  issuedAt!: Date | null;
}

/**
 * The single account model for every role. Patient and doctor details live in
 * their own profile collections, which reference this one.
 */
@Schema({ timestamps: true, collection: 'users' })
export class User {
  @Prop({ required: true, trim: true, minlength: 2, maxlength: 100 })
  name!: string;

  /**
   * Sign-in address. Absent (not null) for a patient registered at the desk without
   * one: they can be booked, billed and texted, but can't sign in until an email is
   * added (unique among the accounts that have one).
   */
  @Prop({ type: String, lowercase: true, trim: true })
  email?: string;

  @Prop({ required: true, select: false })
  passwordHash!: string;

  @Prop({
    type: String,
    enum: Object.values(Role),
    default: Role.Patient,
    index: true,
  })
  role!: Role;

  @Prop({ default: false })
  isConfirmed!: boolean;

  @Prop({ default: false })
  isBlocked!: boolean;

  @Prop({ type: String, trim: true, default: null })
  phone!: string | null;

  /** The phone in E.164 ("+201001234567"), whatever the format typed, for search. */
  @Prop({ type: String, default: null })
  phoneE164!: string | null;

  @Prop({ type: String, trim: true, maxlength: 200, default: null })
  address!: string | null;

  @Prop({ type: String, enum: Object.values(Gender), default: null })
  gender!: Gender | null;

  @Prop({ type: Date, default: null })
  dateOfBirth!: Date | null;

  /** Patients receive a reminder the evening before an appointment unless they opt out. */
  @Prop({ default: true })
  appointmentReminders!: boolean;

  /**
   * Also send reminders and appointment changes as text messages (when the clinic has
   * text messages enabled and the account has a phone number).
   */
  @Prop({ default: true })
  smsNotifications!: boolean;

  /** SMS or WhatsApp for those phone messages; null = the clinic's DEFAULT_PHONE_CHANNEL. */
  @Prop({ type: String, enum: Object.values(PhoneChannel), default: null })
  phoneChannel!: PhoneChannel | null;

  /** Push notifications on the patient's phones where they are signed in. */
  @Prop({ default: true })
  pushNotifications!: boolean;

  /** Doctors: be told when patients cancel or move their own appointments. */
  @Prop({ default: true })
  scheduleAlerts!: boolean;

  @Prop({ type: String, enum: Object.values(Language), default: null })
  language!: Language | null;

  /** Public flag; the secrets live in `twoFactor`, which is never selected by default. */
  @Prop({ default: false })
  twoFactorEnabled!: boolean;

  @Prop({ type: TwoFactor, default: null, select: false })
  twoFactor!: TwoFactor | null;

  @Prop({ type: EmailConfirmation, default: null, select: false })
  emailConfirmation!: EmailConfirmation | null;

  @Prop({ type: PasswordReset, default: null, select: false })
  passwordReset!: PasswordReset | null;

  @Prop({ type: Date, default: null })
  lastLoginAt!: Date | null;

  /** Receptionists: the branch they work at (their default for the day board and queue). */
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Branch', default: null })
  branch!: Types.ObjectId | null;

  createdAt!: Date;
  updatedAt!: Date;
}

export const UserSchema = SchemaFactory.createForClass(User);
UserSchema.index({ name: 1 });
UserSchema.index({ email: 1 }, { unique: true, sparse: true });
UserSchema.index({ phone: 1 }, { sparse: true });
UserSchema.index({ phoneE164: 1 }, { sparse: true });
UserSchema.index({ 'emailConfirmation.tokenHash': 1 }, { sparse: true });

import { Role } from '../../../common/constants/role.enum';
import { Gender, Language } from '../schemas/user.schema';

export class UserResponse {
  id!: string;
  name!: string;
  /** Null for a patient registered at the desk without an email (can't sign in yet). */
  email!: string | null;
  role!: Role;
  isConfirmed!: boolean;
  isBlocked!: boolean;
  phone!: string | null;
  address!: string | null;
  gender!: Gender | null;
  /** ISO date (YYYY-MM-DD). */
  dateOfBirth!: string | null;
  appointmentReminders!: boolean;
  /** Phone messages (text or WhatsApp) about appointments, payments and results. */
  smsNotifications!: boolean;
  /** Null: the clinic's default channel (see GET /clinic). */
  phoneChannel!: 'sms' | 'whatsapp' | null;
  pushNotifications!: boolean;
  /** Doctors: told when patients cancel or move their own appointments. */
  scheduleAlerts!: boolean;
  /** Language of emails and text messages. */
  language!: Language;
  twoFactorEnabled!: boolean;
  lastLoginAt!: Date | null;
  /** Receptionists: the branch they work at (null = all branches). */
  branchId!: string | null;
  createdAt!: Date;
}

/** An admin's view of an account, with links to its profile. */
export class AdminUserResponse extends UserResponse {
  /** The patient profile, for patients (links to the chart). */
  patientId!: string | null;
  /** The doctor profile, for doctors. */
  doctorId!: string | null;
}

export class MeResponse extends UserResponse {
  /** The caller's patient profile id, when role is patient. */
  patientId?: string;
  /** The caller's doctor profile id, when role is doctor. */
  doctorId?: string;
  /** The role must use two-factor authentication and this session hasn't: set it up first. */
  twoFactorSetupRequired?: boolean;
}

export class SessionResponse {
  id!: string;
  current!: boolean;
  userAgent!: string | null;
  ip!: string | null;
  createdAt!: Date;
  lastUsedAt!: Date | null;
  expiresAt!: Date;
}

import { Role } from '../constants/role.enum';

/** The caller of an authenticated request, built from the verified access token. */
export interface AuthenticatedUser {
  id: string;
  role: Role;
  sessionId: string;
  /** Set when role is patient: the caller's Patient profile id. */
  patientId?: string;
  /** Set when role is doctor: the caller's Doctor profile id. */
  doctorId?: string;
  /** The session was verified with a second factor. */
  twoFactorVerified?: boolean;
}

/** The caller plus request metadata that services record in the audit log. */
export interface Actor extends AuthenticatedUser {
  requestId?: string;
  ip?: string;
}

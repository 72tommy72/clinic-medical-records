import { Gender } from '../../users/schemas/user.schema';
import type { BloodType } from '../schemas/patient.schema';

export class EmergencyContactResponse {
  name!: string;
  phone!: string;
  relation!: string | null;
}

export class PatientInsuranceResponse {
  insurerId!: string;
  insurerName!: string;
  memberNumber!: string;
  /** Null: the insurer's usual coverage applies. */
  coveragePercent!: number | null;
  /** YYYY-MM-DD, or null for no end date. */
  validUntil!: string | null;
}

export class PatientResponse {
  id!: string;
  userId!: string;
  /** The clinic's medical record number (MRN-001042); null only on rows older than it. */
  medicalRecordNumber!: string | null;
  name!: string;
  /** Null when registered at the desk without one. */
  email!: string | null;
  phone!: string | null;
  gender!: Gender | null;
  /** ISO date (YYYY-MM-DD). */
  dateOfBirth!: string | null;
  bloodType!: BloodType | null;
  chronicDiseases!: string[];
  allergies!: string[];
  emergencyContact!: EmergencyContactResponse | null;
  insurance!: PatientInsuranceResponse | null;
  createdAt!: Date;
  updatedAt!: Date;
}

/** Compact patient reference embedded in appointments, visits and search results. */
export class PatientSummary {
  id!: string;
  name!: string;
  /** The clinic's medical record number (MRN-001042). */
  medicalRecordNumber!: string | null;
}

/** A row of the staff patient list. */
export class PatientListItemResponse extends PatientResponse {
  /** The patient's most recent visit with any doctor. */
  lastVisitAt!: Date | null;
  /** Next scheduled appointment: with the calling doctor, or with anyone for admins. */
  nextAppointmentAt!: Date | null;
}

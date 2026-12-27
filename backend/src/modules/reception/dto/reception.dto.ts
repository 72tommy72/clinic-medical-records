import {
  IsBoolean,
  IsEmail,
  IsEnum,
  IsISO8601,
  IsOptional,
  MaxLength,
} from 'class-validator';
import {
  IsPersonName,
  IsPhone,
  TrimLowercase,
} from '../../../common/validation/profile.validators';
import { PatientInsuranceResponse } from '../../patients/dto/patient.response';
import { Gender, Language } from '../../users/schemas/user.schema';

/** A patient registered at the front desk (a walk-in or a phone booking). */
export class RegisterPatientDto {
  @IsPersonName()
  name!: string;

  /**
   * Optional: a patient without email can be booked, billed and texted, but can't sign
   * in until one is added (PATCH /reception/patients/:id) and they accept the invitation.
   */
  @IsOptional()
  @TrimLowercase()
  @IsEmail()
  @MaxLength(254)
  email?: string;

  @IsOptional()
  @IsPhone()
  phone?: string;

  @IsOptional()
  @IsEnum(Gender)
  gender?: Gender;

  /** YYYY-MM-DD */
  @IsOptional()
  @IsISO8601({ strict: true })
  dateOfBirth?: string;

  @IsOptional()
  @IsEnum(Language)
  language?: Language;

  /** Email the patient a code to set a password and use the app (default: when an email is given). */
  @IsOptional()
  @IsBoolean()
  sendInvite?: boolean;
}

/** Contact details only: the front desk never sees medical data. */
export class PatientContactResponse {
  /** Patient profile id (use it as `patientId` when booking). */
  id!: string;
  userId!: string;
  /** The clinic's medical record number (MRN-001042). */
  medicalRecordNumber!: string | null;
  name!: string;
  /** Null when registered without one. */
  email!: string | null;
  phone!: string | null;
  gender!: Gender | null;
  /** ISO date (YYYY-MM-DD). */
  dateOfBirth!: string | null;
  /** False until the patient sets a password and signs in. */
  accountActivated!: boolean;
  /** The insurance card on file (administrative, not clinical). */
  insurance!: PatientInsuranceResponse | null;
  createdAt!: Date;
}

/**
 * Corrects a patient's contact details at the desk. The email can be set or changed
 * only while the patient hasn't activated their account (an admin changes it later);
 * a new email gets a fresh invitation.
 */
export class UpdatePatientContactDto {
  @IsOptional()
  @IsPersonName()
  name?: string;

  @IsOptional()
  @TrimLowercase()
  @IsEmail()
  @MaxLength(254)
  email?: string;

  /** null clears it. */
  @IsOptional()
  @IsPhone()
  phone?: string | null;

  @IsOptional()
  @IsEnum(Gender)
  gender?: Gender | null;

  /** YYYY-MM-DD; null clears it. */
  @IsOptional()
  @IsISO8601({ strict: true })
  dateOfBirth?: string | null;

  @IsOptional()
  @IsEnum(Language)
  language?: Language;
}

export class RegisteredPatientResponse extends PatientContactResponse {
  inviteSent!: boolean;
}

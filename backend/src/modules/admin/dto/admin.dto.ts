import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsEnum,
  IsInt,
  Max,
  Min,
  IsIn,
  IsISO8601,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  IsMongoId,
} from 'class-validator';
import { Role } from '../../../common/constants/role.enum';
import { MAX_AMOUNT } from '../../../common/i18n/money';
import { Gender, Language } from '../../users/schemas/user.schema';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import {
  IsPersonName,
  IsPhone,
  TrimLowercase,
} from '../../../common/validation/profile.validators';

export class CreateDoctorAccountDto {
  @IsPersonName()
  name!: string;

  @TrimLowercase()
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsOptional()
  @IsPhone()
  phone?: string;

  @IsString()
  @MinLength(2)
  @MaxLength(100)
  specialization!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  bio?: string;

  /** Licence / medical registration number, shown in the directory (MRN-EG-88219). */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  licenseNumber?: string;

  /** Medical Syndicate registration, printed on prescriptions (EG-449102). */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  syndicateNumber?: string;

  /** Price of one consultation in the currency's minor unit (piasters for EGP). */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_AMOUNT)
  consultationFee?: number;

  /** Language of the invitation and later emails; defaults to the clinic's. */
  @IsOptional()
  @IsEnum(Language)
  language?: Language;
}

/** A front-desk (receptionist) account. */
export class CreateStaffAccountDto {
  @IsPersonName()
  name!: string;

  @TrimLowercase()
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsOptional()
  @IsPhone()
  phone?: string;

  @IsOptional()
  @IsEnum(Language)
  language?: Language;

  /** The branch the receptionist works at (see GET /branches). */
  @IsOptional()
  @IsMongoId()
  branchId?: string;
}

/** Assigns a receptionist to a branch; null for all branches. */
export class SetBranchDto {
  @IsOptional()
  @IsMongoId()
  branchId?: string | null;
}

export class ListUsersQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(Role)
  role?: Role;

  /** Prefix of name, email or phone. */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    value === 'true' ? true : value === 'false' ? false : value,
  )
  @IsBoolean()
  blocked?: boolean;
}

export class SetBlockedDto {
  @IsBoolean()
  blocked!: boolean;

  /**
   * Blocking a doctor with upcoming appointments answers 409 listing them; repeat with
   * true to cancel them (the patients are told, with `reason`).
   */
  @IsOptional()
  @IsBoolean()
  cancelAppointments?: boolean;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(300)
  reason?: string;
}

/**
 * An admin correcting any account's details. Changing the email of an account in use
 * tells the old address and signs the user out everywhere; an account not activated
 * yet gets a fresh invitation at the new address.
 */
export class UpdateUserByAdminDto {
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
  @IsString()
  @MaxLength(200)
  address?: string | null;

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

/** Another administrator, confirmed with the acting admin's own password. */
export class CreateAdminAccountDto {
  @IsPersonName()
  name!: string;

  @TrimLowercase()
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsOptional()
  @IsPhone()
  phone?: string;

  @IsOptional()
  @IsEnum(Language)
  language?: Language;

  /** The acting admin's password. */
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password!: string;
}

export class StatsQueryDto {
  /** ISO date-time, inclusive. Defaults to 30 days before `to`. */
  @IsOptional()
  @IsISO8601()
  from?: string;

  /** ISO date-time, exclusive. Defaults to now. */
  @IsOptional()
  @IsISO8601()
  to?: string;

  /**
   * Appointments at one branch, and the visits documenting them. New patients stay
   * clinic-wide (patients don't belong to a branch).
   */
  @IsOptional()
  @IsMongoId()
  branchId?: string;
}

export const TRASH_ENTITIES = [
  'appointments',
  'medical-visits',
  'prescriptions',
  'medical-files',
] as const;
export type TrashEntity = (typeof TRASH_ENTITIES)[number];

export class TrashQueryDto extends PaginationQueryDto {
  @IsIn(TRASH_ENTITIES)
  entity!: TrashEntity;
}

export class TrashParamsDto {
  @IsIn(TRASH_ENTITIES)
  entity!: TrashEntity;

  @IsString()
  @Type(() => String)
  id!: string;
}

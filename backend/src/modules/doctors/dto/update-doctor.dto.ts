import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { MAX_AMOUNT } from '../../../common/i18n/money';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export class WorkingHoursDto {
  /** 0 = Sunday … 6 = Saturday. */
  @IsInt()
  @Min(0)
  @Max(6)
  dayOfWeek!: number;

  /** "HH:mm" (24-hour, clinic timezone). */
  @Matches(TIME, { message: 'start must be HH:mm' })
  start!: string;

  /** "HH:mm" (24-hour, clinic timezone), after start. */
  @Matches(TIME, { message: 'end must be HH:mm' })
  end!: string;

  /** The branch where the doctor works in this window (see GET /branches). */
  @IsOptional()
  @IsMongoId()
  branchId?: string;
}

export class UpdateDoctorDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  specialization?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  bio?: string;

  /** Licence / medical registration number (MRN-EG-88219). */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  licenseNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  syndicateNumber?: string;

  @IsOptional()
  @IsInt()
  @Min(10)
  @Max(120)
  slotMinutes?: number;

  /** Replaces the whole weekly schedule. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(28)
  @ValidateNested({ each: true })
  @Type(() => WorkingHoursDto)
  schedule?: WorkingHoursDto[];

  /**
   * Upcoming appointments that the new hours leave out: absent answers 409 listing
   * them (`details.conflicts`); `keep` keeps them as booked; `cancel` cancels them and
   * tells the patients.
   */
  @IsOptional()
  @IsIn(['keep', 'cancel'])
  outsideHours?: 'keep' | 'cancel';
}

/** Admins also set the consultation fee (in the currency's minor unit). */
export class AdminUpdateDoctorDto extends UpdateDoctorDto {
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_AMOUNT)
  consultationFee?: number;
}

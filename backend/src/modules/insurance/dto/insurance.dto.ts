import {
  IsBoolean,
  IsEmail,
  IsInt,
  IsISO8601,
  IsMongoId,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { IsPhone, Trim } from '../../../common/validation/profile.validators';

export class CreateInsurerDto {
  @Trim()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @IsInt()
  @Min(0)
  @Max(100)
  defaultCoveragePercent!: number;

  @IsOptional()
  @IsPhone()
  phone?: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class UpdateInsurerDto {
  @IsOptional()
  @Trim()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  defaultCoveragePercent?: number;

  @IsOptional()
  @IsPhone()
  phone?: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(500)
  notes?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

/** A patient's insurance card, entered at the front desk. */
export class SetPatientInsuranceDto {
  @IsMongoId()
  insurerId!: string;

  @Trim()
  @IsString()
  @MinLength(2)
  @MaxLength(50)
  memberNumber!: string;

  /** Overrides the insurer's usual coverage for this patient's plan. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  coveragePercent?: number;

  /** YYYY-MM-DD, the last day the card is valid. */
  @IsOptional()
  @IsISO8601({ strict: true })
  validUntil?: string;
}

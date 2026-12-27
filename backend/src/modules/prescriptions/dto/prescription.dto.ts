import {
  IsIn,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

export class CreatePrescriptionDto {
  /** A visit written by the calling doctor. */
  @IsMongoId()
  visitId!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(200)
  medicationName!: string;

  /** For example "500 mg, twice a day". */
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  dosage!: string;

  /** For example "7 days". */
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  duration!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  instructions?: string;

  /** "Film-coated tablet", "Capsule", "Cream". */
  @IsOptional()
  @IsString()
  @MaxLength(60)
  dosageForm?: string;

  /** "1 strip (10 tablets)". */
  @IsOptional()
  @IsString()
  @MaxLength(80)
  packSize?: string;

  /** 0 is a single, non-repeatable order. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(12)
  refills?: number;
}

export class UpdatePrescriptionDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  medicationName?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  dosage?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  duration?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  instructions?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  dosageForm?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  packSize?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(12)
  refills?: number;
}

export class ListPrescriptionsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsMongoId()
  visitId?: string;

  /** Patients: only their own id. Doctors: one of their patients. Admins: any. */
  @IsOptional()
  @IsMongoId()
  patientId?: string;
}

export class PrintQueryDto {
  /** Language of the printout (default: the patient's language). */
  @IsOptional()
  @IsIn(['en', 'ar'])
  lang?: 'en' | 'ar';
}

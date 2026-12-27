import { Type } from 'class-transformer';
import {
  IsInt,
  IsISO8601,
  IsMongoId,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
  IsObject,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

/** Vital signs; send only what was measured. */
export class VitalsDto {
  /** mmHg */
  @IsOptional() @IsInt() @Min(50) @Max(260) systolic?: number;
  /** mmHg (lower than systolic) */
  @IsOptional() @IsInt() @Min(30) @Max(160) diastolic?: number;
  /** beats per minute */
  @IsOptional() @IsInt() @Min(20) @Max(250) heartRate?: number;
  /** breaths per minute */
  @IsOptional() @IsInt() @Min(5) @Max(80) respiratoryRate?: number;
  /** °C, one decimal */
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 1 })
  @Min(30)
  @Max(45)
  temperatureC?: number;
  /** SpO₂ % */
  @IsOptional() @IsInt() @Min(50) @Max(100) oxygenSaturation?: number;
  /** kg, one decimal */
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 1 })
  @Min(0.5)
  @Max(400)
  weightKg?: number;
  /** cm, one decimal */
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 1 })
  @Min(30)
  @Max(250)
  heightCm?: number;
  /** mg/dL */
  @IsOptional() @IsInt() @Min(20) @Max(800) bloodGlucoseMgDl?: number;
}

export class VisitContentDto {
  @IsString()
  @MinLength(2)
  @MaxLength(2000)
  complaint!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(2000)
  diagnosis!: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  notes?: string;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => VitalsDto)
  vitals?: VitalsDto;
}

/** A visit recorded without an appointment, for a patient the doctor already treats. */
export class CreateVisitDto extends VisitContentDto {
  @IsMongoId()
  patientId!: string;
}

export class UpdateVisitDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(2000)
  complaint?: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(2000)
  diagnosis?: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  notes?: string;

  /** Replaces the recorded vitals as a whole. */
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => VitalsDto)
  vitals?: VitalsDto;
}

export class VitalsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsISO8601()
  from?: string;

  @IsOptional()
  @IsISO8601()
  to?: string;
}

export class ListVisitsQueryDto extends PaginationQueryDto {
  /** Patients: only their own id. Doctors: one of their patients (all doctors' visits). Admins: any. */
  @IsOptional()
  @IsMongoId()
  patientId?: string;

  /** Admin only. */
  @IsOptional()
  @IsMongoId()
  doctorId?: string;

  @IsOptional()
  @IsISO8601()
  from?: string;

  @IsOptional()
  @IsISO8601()
  to?: string;
}

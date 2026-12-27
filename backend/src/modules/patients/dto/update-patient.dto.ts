import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import {
  IsPersonName,
  IsPhone,
} from '../../../common/validation/profile.validators';
import { BLOOD_TYPES, type BloodType } from '../schemas/patient.schema';

export class EmergencyContactDto {
  @IsPersonName()
  name!: string;

  @IsPhone()
  phone!: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  relation?: string;
}

export class UpdatePatientDto {
  @IsOptional()
  @IsIn(BLOOD_TYPES)
  bloodType?: BloodType;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  chronicDiseases?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  allergies?: string[];

  @IsOptional()
  @ValidateNested()
  @Type(() => EmergencyContactDto)
  emergencyContact?: EmergencyContactDto;
}

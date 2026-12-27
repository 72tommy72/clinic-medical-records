import {
  IsBoolean,
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
  MinLength,
} from 'class-validator';
import { IsPhone, Trim } from '../../../common/validation/profile.validators';

export class CreateBranchDto {
  @Trim()
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name!: string;

  @Trim()
  @IsString()
  @MinLength(5)
  @MaxLength(300)
  address!: string;

  @IsOptional()
  @IsPhone()
  phone?: string;

  @IsOptional()
  @Trim()
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(500)
  mapUrl?: string;
}

export class UpdateBranchDto {
  @IsOptional()
  @Trim()
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MinLength(5)
  @MaxLength(300)
  address?: string;

  @IsOptional()
  @IsPhone()
  phone?: string;

  @IsOptional()
  @Trim()
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(500)
  mapUrl?: string;

  /** false hides the branch; refused while doctors' hours still use it. */
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

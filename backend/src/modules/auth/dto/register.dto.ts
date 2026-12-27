import {
  IsEmail,
  IsEnum,
  IsISO8601,
  IsOptional,
  MaxLength,
} from 'class-validator';
import { IsStrongPassword } from '../../../common/validation/password.validator';
import {
  IsPersonName,
  IsPhone,
  TrimLowercase,
} from '../../../common/validation/profile.validators';
import { Gender, Language } from '../../users/schemas/user.schema';

/** Public registration always creates a patient account. */
export class RegisterDto {
  @IsPersonName()
  name!: string;

  @TrimLowercase()
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsStrongPassword()
  password!: string;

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

  /** Language of emails and texts; defaults to the clinic's language. */
  @IsOptional()
  @IsEnum(Language)
  language?: Language;
}

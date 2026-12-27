import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';
import { TrimLowercase } from '../../../common/validation/profile.validators';

export class LoginDto {
  @TrimLowercase()
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  password!: string;
}

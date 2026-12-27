import { IsEmail, Matches, MaxLength } from 'class-validator';
import { IsStrongPassword } from '../../../common/validation/password.validator';
import { TrimLowercase } from '../../../common/validation/profile.validators';

export class ResetPasswordDto {
  @TrimLowercase()
  @IsEmail()
  @MaxLength(254)
  email!: string;

  /** The 6-digit code from the email. */
  @Matches(/^\d{6}$/, { message: 'code must be 6 digits' })
  code!: string;

  @IsStrongPassword()
  newPassword!: string;
}

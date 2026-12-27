import { IsString, MaxLength } from 'class-validator';
import { IsStrongPassword } from '../../../common/validation/password.validator';

export class ChangePasswordDto {
  @IsString()
  @MaxLength(200)
  currentPassword!: string;

  @IsStrongPassword()
  newPassword!: string;
}

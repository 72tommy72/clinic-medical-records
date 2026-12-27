import { IsEmail, MaxLength } from 'class-validator';
import { TrimLowercase } from '../../../common/validation/profile.validators';

export class EmailDto {
  @TrimLowercase()
  @IsEmail()
  @MaxLength(254)
  email!: string;
}

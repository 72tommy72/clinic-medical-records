import {
  IsBoolean,
  IsEnum,
  IsISO8601,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import {
  IsPersonName,
  IsPhone,
} from '../../../common/validation/profile.validators';
import { Gender, Language, PhoneChannel } from '../schemas/user.schema';

export class UpdateMeDto {
  @IsOptional()
  @IsPersonName()
  name?: string;

  @IsOptional()
  @IsPhone()
  phone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  address?: string;

  @IsOptional()
  @IsEnum(Gender)
  gender?: Gender;

  /** YYYY-MM-DD */
  @IsOptional()
  @IsISO8601({ strict: true })
  dateOfBirth?: string;

  @IsOptional()
  @IsBoolean()
  appointmentReminders?: boolean;

  /** Phone messages (text or WhatsApp) about appointments, payments and results. */
  @IsOptional()
  @IsBoolean()
  smsNotifications?: boolean;

  /** How phone messages are sent (null: the clinic's default). */
  @IsOptional()
  @IsEnum(PhoneChannel)
  phoneChannel?: PhoneChannel | null;

  @IsOptional()
  @IsBoolean()
  pushNotifications?: boolean;

  /** Doctors: email and push when a patient cancels or moves an appointment. */
  @IsOptional()
  @IsBoolean()
  scheduleAlerts?: boolean;

  @IsOptional()
  @IsEnum(Language)
  language?: Language;
}

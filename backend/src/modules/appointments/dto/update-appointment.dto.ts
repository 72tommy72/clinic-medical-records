import { IsISO8601, IsOptional, IsString, MaxLength } from 'class-validator';

/** Reschedule (new free slot) and/or edit the reason of a scheduled appointment. */
export class UpdateAppointmentDto {
  @IsOptional()
  @IsISO8601({ strict: true })
  startsAt?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class CancelAppointmentDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

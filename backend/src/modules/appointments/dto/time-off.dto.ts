import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsISO8601,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

/** A real calendar date-time with an explicit offset, e.g. 2026-10-01T00:00:00+03:00. */
const WITH_OFFSET = /T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const OFFSET_MESSAGE =
  '$property must be an ISO date-time with a time zone offset (Z or ±hh:mm)';
import { AppointmentResponse } from './appointment.response';

export class CreateTimeOffDto {
  /** ISO date-time with offset (for whole days, the start of the first day in clinic time). */
  @IsISO8601({ strict: true, strictSeparator: true })
  @Matches(WITH_OFFSET, { message: OFFSET_MESSAGE })
  startsAt!: string;

  /** ISO date-time with offset, exclusive. */
  @IsISO8601({ strict: true, strictSeparator: true })
  @Matches(WITH_OFFSET, { message: OFFSET_MESSAGE })
  endsAt!: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(200)
  reason?: string;

  /**
   * Scheduled appointments inside the period: false (default) refuses with 409 and
   * lists them in `details.conflicts`; true cancels them and notifies the patients.
   */
  @IsOptional()
  @IsBoolean()
  cancelAppointments?: boolean;
}

/** Moves or re-words a period (absent fields keep their value). */
export class UpdateTimeOffDto {
  @IsOptional()
  @IsISO8601({ strict: true, strictSeparator: true })
  @Matches(WITH_OFFSET, { message: OFFSET_MESSAGE })
  startsAt?: string;

  @IsOptional()
  @IsISO8601({ strict: true, strictSeparator: true })
  @Matches(WITH_OFFSET, { message: OFFSET_MESSAGE })
  endsAt?: string;

  /** An empty string clears it. */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(200)
  reason?: string;

  /** As on creation: appointments now inside the period are refused (409) or cancelled. */
  @IsOptional()
  @IsBoolean()
  cancelAppointments?: boolean;
}

export class TimeOffQueryDto {
  /** ISO date-time; defaults to now (past periods are hidden). */
  @IsOptional()
  @IsISO8601()
  from?: string;

  @IsOptional()
  @IsISO8601()
  to?: string;
}

export class TimeOffResponse {
  id!: string;
  /** null: a clinic closure (every doctor). */
  doctorId!: string | null;
  startsAt!: Date;
  endsAt!: Date;
  reason!: string | null;
  createdAt!: Date;
}

export class CreatedTimeOffResponse extends TimeOffResponse {
  /** Appointments that were cancelled because they fell inside the period. */
  cancelledAppointments!: AppointmentResponse[];
}

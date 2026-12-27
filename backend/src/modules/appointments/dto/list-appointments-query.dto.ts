import {
  IsEnum,
  IsIn,
  IsISO8601,
  IsMongoId,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { CommaList } from '../../../common/validation/query.transforms';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { AppointmentStatus } from '../schemas/appointment.schema';

export class ListAppointmentsQueryDto extends PaginationQueryDto {
  /** ISO date-time, inclusive. */
  @IsOptional()
  @IsISO8601()
  from?: string;

  /** ISO date-time, exclusive. */
  @IsOptional()
  @IsISO8601()
  to?: string;

  /** One status or several, comma-separated (`scheduled,completed`). */
  @IsOptional()
  @CommaList()
  @IsEnum(AppointmentStatus, { each: true })
  status?: AppointmentStatus[];

  /** Admin only; doctors always see their own appointments. */
  @IsOptional()
  @IsMongoId()
  doctorId?: string;

  /** Admins: any patient. Doctors: filter their own appointments by patient. Ignored for patients. */
  @IsOptional()
  @IsMongoId()
  patientId?: string;

  /** Appointments at one branch. */
  @IsOptional()
  @IsMongoId()
  branchId?: string;

  @IsOptional()
  @IsIn(['asc', 'desc'])
  order: 'asc' | 'desc' = 'asc';
}

export class QueueQueryDto {
  /** Front desk and admins: one doctor's queue (all doctors when omitted). Doctors always get their own. */
  @IsOptional()
  @IsMongoId()
  doctorId?: string;

  /**
   * Front desk and admins: one branch. A receptionist assigned to a branch gets it by
   * default; pass `all` for every branch.
   */
  @IsOptional()
  @Matches(/^([a-f\d]{24}|all)$/i, {
    message: 'branchId must be an id or "all"',
  })
  branchId?: string;

  /** Live stream only: a ticket from POST /auth/stream-ticket (read by the auth guard). */
  @IsOptional()
  @IsString()
  @MaxLength(2048)
  ticket?: string;
}

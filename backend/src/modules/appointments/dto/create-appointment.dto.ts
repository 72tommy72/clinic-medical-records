import {
  IsISO8601,
  IsMongoId,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class CreateAppointmentDto {
  @IsMongoId()
  doctorId!: string;

  /** Start of a free slot, as returned by GET /doctors/:id/slots (ISO date-time). */
  @IsISO8601({ strict: true })
  startsAt!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  /** Admins book on behalf of a patient; patients always book for themselves. */
  @IsOptional()
  @IsMongoId()
  patientId?: string;
}

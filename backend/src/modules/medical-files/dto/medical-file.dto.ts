import { IsMongoId, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

/** Multipart form fields sent with the `file` part. */
export class UploadMedicalFileDto {
  @IsMongoId()
  visitId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  description?: string;
}

export class ListMedicalFilesQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsMongoId()
  visitId?: string;

  /** Patients: only their own id. Doctors: one of their patients. Admins: any. */
  @IsOptional()
  @IsMongoId()
  patientId?: string;
}

import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

export class ListPatientsQueryDto extends PaginationQueryDto {
  /** Prefix of the patient's name, email or phone. */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}

export class ExportQueryDto {
  /** html: a print-ready page (Save as PDF in the browser). json: machine-readable. */
  @IsOptional()
  @IsIn(['html', 'json'])
  format?: 'html' | 'json';
}

import { IsMongoId, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

export class ListDoctorsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  specialization?: string;

  /** Doctors with working hours at this branch. */
  @IsOptional()
  @IsMongoId()
  branchId?: string;

  /** Prefix of the doctor's name. */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}

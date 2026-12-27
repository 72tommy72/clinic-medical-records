import { IsIn, IsISO8601, IsMongoId, IsOptional } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import {
  AUDIT_ACTIONS,
  AUDIT_ENTITIES,
  type AuditAction,
  type AuditEntity,
} from '../schemas/audit-log.schema';

export class AuditQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsMongoId()
  patientId?: string;

  @IsOptional()
  @IsMongoId()
  actorId?: string;

  @IsOptional()
  @IsIn(AUDIT_ENTITIES)
  entity?: AuditEntity;

  @IsOptional()
  @IsMongoId()
  entityId?: string;

  @IsOptional()
  @IsIn(AUDIT_ACTIONS)
  action?: AuditAction;

  /** ISO date-time, inclusive. */
  @IsOptional()
  @IsISO8601()
  from?: string;

  /** ISO date-time, exclusive. */
  @IsOptional()
  @IsISO8601()
  to?: string;
}

import { Role } from '../../../common/constants/role.enum';
import type { AuditAction, AuditEntity } from '../schemas/audit-log.schema';

export class AuditLogResponse {
  id!: string;
  actorId!: string;
  actorName!: string | null;
  actorRole!: Role;
  action!: AuditAction;
  entity!: AuditEntity;
  entityId!: string | null;
  patientId!: string | null;
  patientName!: string | null;
  requestId!: string | null;
  ip!: string | null;
  metadata!: Record<string, unknown> | null;
  at!: Date;
}

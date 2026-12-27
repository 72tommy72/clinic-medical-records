import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types, SchemaTypes } from 'mongoose';
import { Role } from '../../../common/constants/role.enum';

export type AuditLogDocument = HydratedDocument<AuditLog>;

export const AUDIT_ENTITIES = [
  'patient',
  'patient_history',
  'appointment',
  'medical_visit',
  'prescription',
  'medical_file',
  'user',
  'doctor',
  'invoice',
  'billing_service',
  'branch',
  'insurer',
  'online_payment',
  'diagnostic_test',
  'diagnostic_order',
  /** The audit log itself (entries deleted by the retention job). */
  'audit_log',
] as const;
export type AuditEntity = (typeof AUDIT_ENTITIES)[number];

export const AUDIT_ACTIONS = [
  'read',
  'list',
  'create',
  'update',
  'delete',
  'restore',
  'purge',
  'download',
  'print',
  'cancel',
  'complete',
  'no_show',
  'block',
  'unblock',
  'check_in',
  'export',
  'payment',
  'refund',
  'void',
  'claim',
  'checkout',
  'result',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/**
 * Append-only record of who touched which patient's data, and when.
 * Written by the services that read or change clinical records; never updated.
 */
@Schema({ collection: 'auditlogs', versionKey: false })
export class AuditLog {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  actor!: Types.ObjectId;

  @Prop({ type: String, enum: Object.values(Role), required: true })
  actorRole!: Role;

  @Prop({ type: String, enum: AUDIT_ACTIONS, required: true })
  action!: AuditAction;

  @Prop({ type: String, enum: AUDIT_ENTITIES, required: true })
  entity!: AuditEntity;

  @Prop({ type: SchemaTypes.ObjectId, default: null })
  entityId!: Types.ObjectId | null;

  /** The patient whose data was touched, when there is one. */
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Patient', default: null })
  patient!: Types.ObjectId | null;

  @Prop({ type: String, default: null })
  requestId!: string | null;

  @Prop({ type: String, default: null })
  ip!: string | null;

  @Prop({ type: Object, default: null })
  metadata!: Record<string, unknown> | null;

  @Prop({ type: Date, default: () => new Date() })
  at!: Date;

  /** Position in the hash chain, 1 for the oldest entry. */
  @Prop({ type: Number, default: null })
  seq!: number | null;

  /** The hash of the entry written before this one; null at the chain root. */
  @Prop({ type: String, default: null })
  prevHash!: string | null;

  /** sha256 over (prevHash + this entry's body), written once on insert. */
  @Prop({ type: String, default: null })
  hash!: string | null;
}

export const AuditLogSchema = SchemaFactory.createForClass(AuditLog);
AuditLogSchema.index({ at: -1 });
AuditLogSchema.index({ seq: -1 });
AuditLogSchema.index({ patient: 1, at: -1 });
AuditLogSchema.index({ actor: 1, at: -1 });
AuditLogSchema.index({ entity: 1, entityId: 1, at: -1 });

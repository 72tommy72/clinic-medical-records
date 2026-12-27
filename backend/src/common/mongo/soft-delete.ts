import { Prop } from '@nestjs/mongoose';
import { Types, SchemaTypes } from 'mongoose';

/**
 * Clinical records are never removed by normal API calls: they are marked deleted,
 * hidden from every query, and restorable by an admin (the admin trash).
 */
export abstract class SoftDeletable {
  @Prop({ type: Date, default: null })
  deletedAt!: Date | null;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  deletedBy!: Types.ObjectId | null;
}

export const NOT_DELETED = { deletedAt: null } as const;

/** In the trash since before `cutoff`. */
export const deletedBefore = (cutoff: Date) =>
  ({ deletedAt: { $ne: null, $lt: cutoff } }) as const;

export interface DeletionInfo {
  deletedAt: Date | null;
  /** Id of the user who deleted the record. */
  deletedBy: string | null;
}

/** Adds when and by whom each record was deleted to its response (admin trash listing). */
export function withDeletionInfo<T extends object>(
  responses: T[],
  rows: Array<{ deletedAt?: Date | null; deletedBy?: Types.ObjectId | null }>,
): Array<T & DeletionInfo> {
  return responses.map((response, i) => ({
    ...response,
    deletedAt: rows[i].deletedAt ?? null,
    deletedBy: rows[i].deletedBy?.toString() ?? null,
  }));
}

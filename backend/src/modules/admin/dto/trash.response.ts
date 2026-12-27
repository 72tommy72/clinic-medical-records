import { StaffSummary } from '../../billing/dto/billing.response';

/**
 * A record in the trash: the entity's usual response (appointment, visit,
 * prescription or file) plus when and by whom it was deleted.
 */
export class TrashItemResponse {
  id!: string;
  deletedAt!: Date | null;
  deletedBy!: StaffSummary | null;
}

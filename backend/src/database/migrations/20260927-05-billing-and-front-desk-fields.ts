import type { mongo } from 'mongoose';

type Db = mongo.Db;
import type { Migration } from './index';

/**
 * Fields added with billing, check-in and vitals, set explicitly on existing
 * documents so reads never see them missing: a doctor's consultation fee (0 = not
 * set yet, an admin sets it), an appointment's check-in (none) and a visit's vitals
 * (none). The new collections (`invoices`, `billingservices`, `counters`) need no
 * data migration; their indexes come from `npm run db:indexes`.
 */
export const m20260927_05_billingAndFrontDeskFields: Migration = {
  id: '20260927-05-billing-and-front-desk-fields',
  description:
    'doctors: consultationFee (0); appointments: checkedInAt/checkedInBy (null); medicalvisits: vitals (null)',
  async up(db: Db): Promise<void> {
    await db
      .collection('doctors')
      .updateMany(
        { consultationFee: { $exists: false } },
        { $set: { consultationFee: 0 } },
      );
    await db
      .collection('appointments')
      .updateMany(
        { checkedInAt: { $exists: false } },
        { $set: { checkedInAt: null, checkedInBy: null } },
      );
    await db
      .collection('medicalvisits')
      .updateMany({ vitals: { $exists: false } }, { $set: { vitals: null } });
  },
};

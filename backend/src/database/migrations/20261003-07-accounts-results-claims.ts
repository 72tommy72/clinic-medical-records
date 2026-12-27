import type { mongo } from 'mongoose';
import { toE164 } from '../../common/utils/phone.util';
import type { Migration } from './index';

type Db = mongo.Db;

/** Drops an index when it exists with options that no longer match the schema. */
async function dropIfDifferent(
  db: Db,
  collection: string,
  name: string,
  wanted: { unique?: boolean; sparse?: boolean },
): Promise<void> {
  const coll = db.collection(collection);
  const indexes = await coll.indexes().catch(() => []);
  const index = indexes.find((i) => i.name === name);
  if (
    index &&
    (!!index.unique !== !!wanted.unique || !!index.sparse !== !!wanted.sparse)
  )
    await coll.dropIndex(name);
}

/**
 * Optional email, schedule alerts, held result files, re-documentable visits, claim
 * write-offs, required two-factor and payments needing review. Run before
 * `npm run db:indexes`: two indexes change options (users.email becomes sparse so
 * accounts without email can exist; medicalvisits.appointment stops being unique, as
 * `appointmentKey` now holds one active visit per appointment), and an index can't
 * be redefined in place.
 */
export const m20261003_07_accountsResultsClaims: Migration = {
  id: '20261003-07-accounts-results-claims',
  description:
    'users (email sparse, phoneE164, scheduleAlerts), appointments (cancelledByRole, reminderPhoneSentAt, branchChangedAt), medicalvisits.appointmentKey, orphan diagnostic orders, medicalfiles.heldForOrder, invoices claim write-off fields, sessions.twoFactorVerified, onlinepayments review fields',
  async up(db: Db): Promise<void> {
    // ── Users ───────────────────────────────────────────────────────────────
    const users = db.collection('users');
    // A missing email (not null) is what the sparse unique index skips.
    await users.updateMany({ email: null }, { $unset: { email: '' } });
    await dropIfDifferent(db, 'users', 'email_1', {
      unique: true,
      sparse: true,
    });
    const countryCode = process.env.SMS_DEFAULT_COUNTRY_CODE || '20';
    for await (const user of users.find(
      { phoneE164: { $exists: false } },
      { projection: { phone: 1 } },
    )) {
      const phone = typeof user.phone === 'string' ? user.phone : null;
      await users.updateOne(
        { _id: user._id },
        { $set: { phoneE164: phone ? toE164(phone, countryCode) : null } },
      );
    }
    await users.updateMany(
      { scheduleAlerts: { $exists: false } },
      { $set: { scheduleAlerts: true } },
    );

    // ── Appointments ────────────────────────────────────────────────────────
    const appointments = db.collection('appointments');
    // Cancellations before this release: who did it isn't known (null = not shown).
    await appointments.updateMany(
      { cancelledByRole: { $exists: false } },
      { $set: { cancelledByRole: null } },
    );
    await appointments.updateMany(
      { branchChangedAt: { $exists: false } },
      { $set: { branchChangedAt: null } },
    );
    // Reminders already sent included the phone and push copies: don't send them again.
    for await (const a of appointments.find(
      { reminderPhoneSentAt: { $exists: false } },
      { projection: { reminderSentAt: 1 } },
    ))
      await appointments.updateOne(
        { _id: a._id },
        { $set: { reminderPhoneSentAt: a.reminderSentAt ?? null } },
      );

    // ── Visits ──────────────────────────────────────────────────────────────
    const visits = db.collection('medicalvisits');
    await dropIfDifferent(db, 'medicalvisits', 'appointment_1', {
      sparse: true,
    });
    for await (const v of visits.find(
      {
        appointment: { $exists: true, $ne: null },
        appointmentKey: { $exists: false },
        deletedAt: null,
      },
      { projection: { appointment: 1 } },
    ))
      await visits.updateOne(
        { _id: v._id },
        { $set: { appointmentKey: v.appointment } },
      );

    // ── Lab orders and result files ─────────────────────────────────────────
    // Orders whose visit was purged before purging took them along.
    const orders = db.collection('diagnosticorders');
    const orderVisits = (await orders.distinct(
      'visit',
      {},
    )) as mongo.ObjectId[];
    if (orderVisits.length) {
      const existing = new Set(
        (await visits.distinct('_id', { _id: { $in: orderVisits } })).map(
          (id: mongo.ObjectId) => id.toString(),
        ),
      );
      const gone = orderVisits.filter((id) => !existing.has(id.toString()));
      if (gone.length) await orders.deleteMany({ visit: { $in: gone } });
    }
    await db
      .collection('medicalfiles')
      .updateMany(
        { heldForOrder: { $exists: false } },
        { $set: { heldForOrder: null } },
      );

    // ── Invoices: claim write-off ───────────────────────────────────────────
    await db.collection('invoices').updateMany(
      { claim: { $ne: null }, 'claim.writtenOffAmount': { $exists: false } },
      {
        $set: {
          'claim.writtenOffAmount': 0,
          'claim.writtenOffToPatient': false,
          'claim.writtenOffAt': null,
        },
      },
    );

    // ── Sessions: two-factor state ──────────────────────────────────────────
    // Accounts with two-factor on could only sign in with it.
    const sessions = db.collection('sessions');
    const withTwoFactor = await users.distinct('_id', {
      twoFactorEnabled: true,
    });
    await sessions.updateMany(
      { twoFactorVerified: { $exists: false }, user: { $in: withTwoFactor } },
      { $set: { twoFactorVerified: true } },
    );
    await sessions.updateMany(
      { twoFactorVerified: { $exists: false } },
      { $set: { twoFactorVerified: false } },
    );

    // ── Online payments: review fields ──────────────────────────────────────
    await db.collection('onlinepayments').updateMany(
      { reportedAmount: { $exists: false } },
      {
        $set: {
          reportedAmount: null,
          reportedCurrency: null,
          reviewedAt: null,
          reviewedBy: null,
          reviewNote: null,
        },
      },
    );
  },
};

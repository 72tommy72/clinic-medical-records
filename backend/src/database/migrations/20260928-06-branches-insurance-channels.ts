import type { mongo } from 'mongoose';

type Db = mongo.Db;
import type { Migration } from './index';

/**
 * Fields added with branches, WhatsApp/push, tax, insurance and lab orders, set on
 * existing documents so reads never see them missing. Nothing changes for a clinic
 * that uses none of these: no branch, no insurance, no tax. New collections
 * (branches, insurers, devices, onlinepayments, diagnostictests, diagnosticorders)
 * need no data; `npm run db:indexes` creates their indexes.
 */
export const m20260928_06_branchesInsuranceChannels: Migration = {
  id: '20260928-06-branches-insurance-channels',
  description:
    'appointments.branch, doctors.schedule[].branch, users (branch, phoneChannel, pushNotifications), patients.insurance, billingservices.taxable, invoices (tax, patientShare, coverage, claim, order, amountCredited, refundLock, lines[].taxable, payments[].payer)',
  async up(db: Db): Promise<void> {
    await db
      .collection('appointments')
      .updateMany({ branch: { $exists: false } }, { $set: { branch: null } });

    // Every weekly window gets `branch: null` (documents are small: rewrite in code).
    const doctors = db.collection('doctors');
    for await (const doctor of doctors.find({})) {
      const windows = (doctor.schedule ?? []) as Array<Record<string, unknown>>;
      if (windows.every((w) => 'branch' in w)) continue;
      const schedule = windows.map((w) => ({ ...w, branch: w.branch ?? null }));
      await doctors.updateOne({ _id: doctor._id }, { $set: { schedule } });
    }

    const users = db.collection('users');
    await users.updateMany(
      { branch: { $exists: false } },
      { $set: { branch: null } },
    );
    await users.updateMany(
      { phoneChannel: { $exists: false } },
      { $set: { phoneChannel: null } },
    );
    await users.updateMany(
      { pushNotifications: { $exists: false } },
      { $set: { pushNotifications: true } },
    );

    await db
      .collection('patients')
      .updateMany(
        { insurance: { $exists: false } },
        { $set: { insurance: null } },
      );
    await db
      .collection('billingservices')
      .updateMany(
        { taxable: { $exists: false } },
        { $set: { taxable: false } },
      );

    // Invoices issued before: no tax, no insurance, the patient owes the total.
    const invoices = db.collection('invoices');
    for await (const invoice of invoices.find({
      patientShare: { $exists: false },
    })) {
      // Until now a refund settled the invoice except the part beyond the total
      // (an overpayment given back): that part is now stored at each refund.
      const total = invoice.total as number;
      const paid = (invoice.amountPaid as number) ?? 0;
      const refunded = (invoice.amountRefunded as number) ?? 0;
      const credited = Math.max(
        0,
        refunded - Math.max(0, paid + refunded - total),
      );
      await invoices.updateOne(
        { _id: invoice._id },
        {
          $set: {
            amountCredited: invoice.status === 'void' ? 0 : credited,
            refundLock: null,
            taxRate: 0,
            tax: 0,
            patientShare: invoice.total as number,
            coverage: null,
            claim: null,
            order: null,
            branch: (invoice.branch as unknown) ?? null,
            lines: (invoice.lines as Array<Record<string, unknown>>).map(
              (l) => ({ ...l, taxable: l.taxable ?? false }),
            ),
            payments: (
              (invoice.payments as Array<Record<string, unknown>>) ?? []
            ).map((p) => ({ ...p, payer: p.payer ?? 'patient' })),
          },
        },
      );
    }
  },
};

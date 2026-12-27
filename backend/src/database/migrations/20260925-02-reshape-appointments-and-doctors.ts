import type { mongo } from 'mongoose';

type Db = mongo.Db;
import type { Migration } from './index';

const DEFAULT_SLOT_MINUTES = 30;

interface LegacyAppointment {
  _id: mongo.ObjectId;
  date?: Date;
  startsAt?: Date;
  status?: string;
  doctor?: mongo.ObjectId;
  deletedAt?: Date | null;
  slotKey?: string;
}

/**
 * Appointments: `date` becomes `startsAt`, `endsAt` is derived, and scheduled
 * appointments get the `slotKey` that enforces one booking per doctor slot.
 * Doctors: free-text `availableTimes` is dropped (it can't be converted into the
 * structured weekly schedule) and the new fields get defaults.
 */
export const m20260925_02_reshapeAppointmentsAndDoctors: Migration = {
  id: '20260925-02-reshape-appointments-and-doctors',
  description:
    'appointments.date → startsAt/endsAt/slotKey; doctors: schedule defaults',
  async up(db: Db): Promise<void> {
    const appointments = db.collection<LegacyAppointment>('appointments');
    const legacy = appointments.find({
      date: { $exists: true },
      startsAt: { $exists: false },
    });
    for await (const a of legacy) {
      const startsAt = new Date(a.date!);
      const $set: Record<string, unknown> = {
        startsAt,
        endsAt: new Date(startsAt.getTime() + DEFAULT_SLOT_MINUTES * 60_000),
        deletedAt: a.deletedAt ?? null,
      };
      if (a.status === 'scheduled' && a.doctor) {
        const slotKey = `${a.doctor.toHexString()}:${startsAt.toISOString()}`;
        const taken = await appointments.findOne({ slotKey });
        if (!taken) $set.slotKey = slotKey;
      }
      await appointments.updateOne(
        { _id: a._id },
        { $set, $unset: { date: '' } },
      );
    }

    const doctors = db.collection('doctors');
    await doctors.updateMany(
      { availableTimes: { $exists: true } },
      { $unset: { availableTimes: '' } },
    );
    await doctors.updateMany(
      { slotMinutes: { $exists: false } },
      { $set: { slotMinutes: DEFAULT_SLOT_MINUTES } },
    );
    await doctors.updateMany(
      { schedule: { $exists: false } },
      { $set: { schedule: [] } },
    );
    await doctors.updateMany(
      { active: { $exists: false } },
      { $set: { active: true } },
    );

    for (const name of ['medicalvisits', 'prescriptions', 'medicalfiles']) {
      await db
        .collection(name)
        .updateMany(
          { deletedAt: { $exists: false } },
          { $set: { deletedAt: null } },
        );
    }
  },
};

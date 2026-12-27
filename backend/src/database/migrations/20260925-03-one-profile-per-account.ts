import type { mongo } from 'mongoose';

type Db = mongo.Db;
type ObjectId = mongo.ObjectId;
import type { Migration } from './index';

const BLOOD_TYPES = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

/** Collections whose `patient` field points at a Patient profile. */
const PATIENT_REFERENCES = [
  'appointments',
  'medicalvisits',
  'prescriptions',
  'medicalfiles',
];

interface LegacyProfile {
  _id: ObjectId;
  user?: ObjectId | null;
  bloodType?: unknown;
}

/** "a +", "A pos", "ab-positive", "O+ve", "0-" → "A+", "A+", "AB+", "O+", "O-"; else null. */
export function normalizeBloodType(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const compact = value
    .replace(/[−–]/g, '-')
    .toUpperCase()
    .replace(/[\s_]+/g, '')
    .replace(/^0/, 'O')
    .replace(/([+-])VE$/, '$1')
    .replace(/-?(POSITIVE|POS)$/, '+')
    .replace(/-?(NEGATIVE|NEG)$/, '-');
  return BLOOD_TYPES.includes(compact) ? compact : null;
}

/** Groups profiles by account; returns [kept, duplicates] for accounts with more than one. */
async function duplicatesByUser(
  db: Db,
  collection: string,
): Promise<Array<[ObjectId, ObjectId[]]>> {
  const byUser = new Map<string, ObjectId[]>();
  const cursor = db
    .collection<LegacyProfile>(collection)
    .find({ user: { $ne: null } }, { projection: { _id: 1, user: 1 } })
    .sort({ _id: 1 });
  for await (const profile of cursor) {
    const key = String(profile.user);
    byUser.set(key, [...(byUser.get(key) ?? []), profile._id]);
  }
  return [...byUser.values()]
    .filter((ids) => ids.length > 1)
    .map(([kept, ...rest]) => [kept, rest]);
}

/**
 * One profile per account, so the unique indexes on `patients.user` and `doctors.user`
 * can be created. The original `POST /patients` accepted any user id any number of
 * times, so duplicates can exist: for each account the oldest profile is kept, clinical
 * records are re-pointed to it, missing medical details are merged into it, and the
 * extra profiles are moved to `patients_duplicates` for review.
 *
 * The original doctor module could only ever create one doctor profile, so doctor
 * duplicates are not expected; if any exist the migration stops and names them, because
 * re-pointing doctors would also change booked slot keys.
 *
 * Also normalizes free-text blood types to the enum; unrecognized values are kept in
 * `bloodTypeLegacy` for manual review.
 */
export const m20260925_03_oneProfilePerAccount: Migration = {
  id: '20260925-03-one-profile-per-account',
  description:
    'Merge duplicate patient profiles; stop on duplicate doctor profiles; normalize blood types',
  async up(db: Db): Promise<void> {
    const doctorDuplicates = await duplicatesByUser(db, 'doctors');
    if (doctorDuplicates.length) {
      const list = doctorDuplicates
        .map(([kept, rest]) => `${kept.toHexString()} ← ${rest.join(', ')}`)
        .join('; ');
      throw new Error(
        `Duplicate doctor profiles for the same account (resolve manually, then re-run): ${list}`,
      );
    }

    const patients = db.collection<LegacyProfile & Record<string, unknown>>(
      'patients',
    );
    const archive = db.collection('patients_duplicates');
    for (const [kept, duplicates] of await duplicatesByUser(db, 'patients')) {
      for (const name of PATIENT_REFERENCES) {
        await db
          .collection(name)
          .updateMany(
            { patient: { $in: duplicates } },
            { $set: { patient: kept } },
          );
      }
      const keptDoc = await patients.findOne({ _id: kept });
      const extra = await patients.find({ _id: { $in: duplicates } }).toArray();
      const merged: Record<string, unknown> = {};
      for (const field of ['bloodType', 'emergencyContact']) {
        if (keptDoc?.[field] == null) {
          const donor = extra.find((d) => d[field] != null);
          if (donor) merged[field] = donor[field];
        }
      }
      const union = (field: string) => [
        ...new Set(
          [keptDoc, ...extra].flatMap((d) =>
            Array.isArray(d?.[field])
              ? (d[field] as unknown[]).map(String)
              : [],
          ),
        ),
      ];
      merged.chronicDiseases = union('chronicDiseases');
      merged.allergies = union('allergies');
      await patients.updateOne({ _id: kept }, { $set: merged });
      await archive.insertMany(
        extra.map((d) => ({ ...d, mergedInto: kept, mergedAt: new Date() })),
      );
      await patients.deleteMany({ _id: { $in: duplicates } });
    }

    const withBloodType = patients.find({
      bloodType: { $exists: true, $nin: [null, ...BLOOD_TYPES] },
    });
    for await (const patient of withBloodType) {
      const normalized = normalizeBloodType(patient.bloodType);
      await patients.updateOne(
        { _id: patient._id },
        normalized
          ? { $set: { bloodType: normalized } }
          : { $set: { bloodType: null, bloodTypeLegacy: patient.bloodType } },
      );
    }
  },
};

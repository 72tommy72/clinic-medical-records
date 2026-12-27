import type { mongo } from 'mongoose';

type Db = mongo.Db;
type Document = mongo.Document;
import type { Migration } from './index';

const GENDERS = new Set(['male', 'female']);

/** Shape of documents written by the original Auth model. */
interface LegacyAuth {
  _id: mongo.ObjectId;
  name?: string;
  email?: string;
  password?: string;
  role?: string;
  isConfirmed?: boolean;
  isBlocked?: boolean;
  phone?: string;
  address?: string;
  gender?: string;
  dateOfBirth?: Date;
  createdAt?: Date;
}

/**
 * The original code wrote accounts to `auths` (model Auth) while every reference
 * pointed at `users` (model User). Accounts are copied into `users` keeping their
 * _id, so references created with those ids stay valid. `auths` is left in place
 * for verification (drop it manually afterwards); `tokens` held raw JWTs of the old
 * scheme and is dropped: everyone signs in again.
 */
export const m20260925_01_mergeAuthsIntoUsers: Migration = {
  id: '20260925-01-merge-auths-into-users',
  description:
    'Copy accounts from auths into users; rename password to passwordHash; drop tokens',
  async up(db: Db): Promise<void> {
    const collections = new Set(
      (await db.listCollections({}, { nameOnly: true }).toArray()).map(
        (c) => c.name,
      ),
    );
    const users = db.collection('users');

    if (collections.has('auths')) {
      const cursor = db.collection<LegacyAuth>('auths').find({});
      for await (const auth of cursor) {
        const exists = await users.findOne({
          $or: [{ _id: auth._id }, { email: String(auth.email).toLowerCase() }],
        });
        if (exists) continue;
        const doc: Document = {
          _id: auth._id,
          name: auth.name,
          email: String(auth.email).toLowerCase(),
          passwordHash: auth.password,
          role: ['admin', 'doctor', 'patient'].includes(auth.role ?? '')
            ? auth.role
            : 'patient',
          isConfirmed: Boolean(auth.isConfirmed),
          isBlocked: Boolean(auth.isBlocked),
          phone: auth.phone ?? null,
          address: auth.address ?? null,
          gender: GENDERS.has(String(auth.gender).toLowerCase())
            ? String(auth.gender).toLowerCase()
            : null,
          dateOfBirth: auth.dateOfBirth ?? null,
          appointmentReminders: true,
          lastLoginAt: null,
          createdAt: auth.createdAt ?? new Date(),
          updatedAt: new Date(),
        };
        await users.insertOne(doc);
      }
    }

    // Documents written by the old User model stored the hash in `password`.
    await users.updateMany(
      { password: { $exists: true }, passwordHash: { $exists: false } },
      { $rename: { password: 'passwordHash' } },
    );
    await users.updateMany(
      { activationCode: { $exists: true } },
      { $unset: { activationCode: '', forgetCode: '', isLogged: '' } },
    );

    if (collections.has('tokens')) {
      await db.collection('tokens').drop();
    }
  },
};

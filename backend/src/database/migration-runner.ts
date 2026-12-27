import { Logger } from '@nestjs/common';
import type { mongo } from 'mongoose';

type Db = mongo.Db;
import { MIGRATIONS, type Migration } from './migrations';

const LOCK_ID = 'migration-lock';
const STALE_LOCK_MS = 10 * 60_000;

interface MigrationRecord {
  _id: string;
  description: string;
  appliedAt: Date;
}

/**
 * Applies pending data migrations in order, once each. A lock document keeps two
 * deploys from migrating at the same time; a lock older than 10 minutes is taken over.
 */
export async function runMigrations(
  db: Db,
  migrations: Migration[] = MIGRATIONS,
  logger = new Logger('Migrations'),
): Promise<string[]> {
  const applied = db.collection<MigrationRecord>('migrations');
  const locks = db.collection<{ _id: string; at: Date }>('migration_locks');

  await locks.deleteOne({
    _id: LOCK_ID,
    at: { $lt: new Date(Date.now() - STALE_LOCK_MS) },
  });
  try {
    await locks.insertOne({ _id: LOCK_ID, at: new Date() });
  } catch {
    throw new Error('Another migration run holds the lock; try again later');
  }

  const done: string[] = [];
  try {
    const records = await applied
      .find({}, { projection: { _id: 1 } })
      .toArray();
    const existing = new Set(records.map((r) => r._id));
    for (const migration of [...migrations].sort((a, b) =>
      a.id.localeCompare(b.id),
    )) {
      if (existing.has(migration.id)) continue;
      logger.log(`Applying ${migration.id}: ${migration.description}`);
      await migration.up(db);
      await applied.insertOne({
        _id: migration.id,
        description: migration.description,
        appliedAt: new Date(),
      });
      done.push(migration.id);
    }
  } finally {
    await locks.deleteOne({ _id: LOCK_ID });
  }
  logger.log(
    done.length
      ? `Applied ${done.length} migration(s)`
      : 'No pending migrations',
  );
  return done;
}

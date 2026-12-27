/**
 * Builds the audit hash chain over entries that were written before it existed.
 *
 * New entries are chained by the service itself. A database seeded (or used) before the
 * chain was added has entries with no seq/prevHash/hash, so GET /admin/audit-logs/verify
 * reports them as unchained. This walks the log oldest-first and stamps each one.
 *
 * Run it from the API project root, where mongoose is installed:
 *
 *   node hash-audit-chain.js            # chain the entries that have no hash yet
 *   node hash-audit-chain.js --rebuild  # recompute the whole chain from current contents
 *   node hash-audit-chain.js --dry      # show what would change
 *
 * --rebuild re-seals the log as it stands. Use it only when the stored entries are the
 * ones you trust (for example right after seeding); it cannot detect earlier tampering.
 *
 * It reads MONGODB_URI (or MONGO_URI) from the environment or from .env, and defaults
 * to mongodb://127.0.0.1:27017/medical-records.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');

function readEnv() {
  if (process.env.MONGODB_URI) return process.env.MONGODB_URI;
  if (process.env.MONGO_URI) return process.env.MONGO_URI;
  for (const name of ['.env', '.env.local']) {
    const file = path.join(process.cwd(), name);
    if (!fs.existsSync(file)) continue;
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      const match = line.match(/^\s*(MONGODB_URI|MONGO_URI)\s*=\s*(.+?)\s*$/);
      if (match) return match[2].replace(/^["']|["']$/g, '');
    }
  }
  return 'mongodb://127.0.0.1:27017/medical-records';
}

const text = (value) =>
  value === null || value === undefined ? null : String(value);

function stable(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  const entries = Object.entries(value)
    .filter(([, entry]) => entry !== undefined)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
  return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${stable(entry)}`).join(',')}}`;
}

const chainHash = (prevHash, body) =>
  crypto.createHash('sha256').update(`${prevHash ?? ''}|${stable(body)}`).digest('hex');

function bodyOf(doc) {
  return {
    seq: Number(doc.seq ?? 0),
    actor: text(doc.actor) ?? '',
    actorRole: text(doc.actorRole) ?? '',
    action: text(doc.action) ?? '',
    entity: text(doc.entity) ?? '',
    entityId: text(doc.entityId),
    patient: text(doc.patient),
    requestId: text(doc.requestId),
    ip: text(doc.ip),
    metadata: doc.metadata ?? null,
    at: new Date(doc.at).toISOString(),
  };
}

async function main() {
  const dry = process.argv.includes('--dry');
  const rebuild = process.argv.includes('--rebuild');
  const uri = readEnv();

  await mongoose.connect(uri);
  const logs = mongoose.connection.collection('auditlogs');

  const all = await logs.find({}).sort({ at: 1, _id: 1 }).toArray();
  const missing = all.filter((doc) => typeof doc.hash !== 'string').length;

  if (!rebuild && missing === 0) {
    console.log(`Nothing to do: all ${all.length} entries already carry a hash.`);
    await mongoose.disconnect();
    return;
  }

  let prevHash = null;
  let seq = 0;
  const updates = [];

  for (const doc of all) {
    seq += 1;
    const body = { ...bodyOf(doc), seq };
    const hash = chainHash(prevHash, body);
    if (doc.hash !== hash || doc.seq !== seq || (doc.prevHash ?? null) !== prevHash) {
      updates.push({
        updateOne: {
          filter: { _id: doc._id },
          update: { $set: { seq, prevHash, hash } },
        },
      });
    }
    prevHash = hash;
  }

  console.log(
    `${all.length} entries, ${missing} without a hash, ${updates.length} to update` +
      `${dry ? ' (dry run, nothing written)' : ''}.`,
  );

  if (!dry && updates.length > 0) {
    for (let i = 0; i < updates.length; i += 500) {
      await logs.bulkWrite(updates.slice(i, i + 500), { ordered: true });
    }
    console.log(`Chained. Head: ${prevHash}`);
  }

  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error(error);
  await mongoose.disconnect().catch(() => undefined);
  process.exit(1);
});

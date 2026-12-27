/**
 * Gives every prescription page its printed number on a database that predates them.
 *
 * The number on a prescription ("RX-2026-000042") is the document's own reference: one
 * per visit, from a sequence that runs per year, in the order the visits happened. The
 * API issues it when a prescription is written or first printed; this script does the
 * same for rows that were written before numbering existed, so an old visit is never
 * printed with a bare database id on it.
 *
 * Run it from the API project root, where mongoose is installed:
 *
 *   node backfill-rx-numbers.js            # number the visits that have none
 *   node backfill-rx-numbers.js --dry      # show what would change
 *
 * Deterministic: visits are numbered by their date (the prescription's createdAt, then
 * _id), so running it on two copies of the same data gives the same numbers. It never
 * renumbers a page that already has one, and it leaves each year's counter at the last
 * number it issued, so the next prescription through the app cannot collide.
 *
 * It reads MONGODB_URI (or MONGO_URI) from the environment or from .env, and defaults to
 * mongodb://127.0.0.1:27017/medical-records. Safe to run twice.
 */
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

const formatNumber = (year, sequence) => `RX-${year}-${String(sequence).padStart(6, '0')}`;

async function main() {
  const dry = process.argv.includes('--dry');
  await mongoose.connect(readEnv());
  const db = mongoose.connection.db;
  const prescriptions = db.collection('prescriptions');
  const counters = db.collection('counters');

  const rows = await prescriptions
    .find({}, { projection: { visit: 1, documentNumber: 1, createdAt: 1 } })
    .sort({ createdAt: 1, _id: 1 })
    .toArray();

  // The number each year's sequence has already reached, so a backfilled page and a
  // page written through the app never share a number.
  const highest = new Map();
  for (const row of rows) {
    const match = /^RX-(\d{4})-(\d{6})$/.exec(String(row.documentNumber ?? ''));
    if (!match) continue;
    const year = Number(match[1]);
    const seq = Number(match[2]);
    highest.set(year, Math.max(highest.get(year) ?? 0, seq));
  }

  const byVisit = new Map();
  for (const row of rows) {
    const key = row.visit.toString();
    if (byVisit.has(key)) continue;
    byVisit.set(key, row.documentNumber ?? null);
  }

  const assignments = new Map();
  for (const [visit, existing] of byVisit) {
    if (existing) continue;
    const first = rows.find((row) => row.visit.toString() === visit);
    const year = first.createdAt.getUTCFullYear();
    const seq = (highest.get(year) ?? 0) + 1;
    highest.set(year, seq);
    assignments.set(visit, formatNumber(year, seq));
  }

  console.log(
    `${rows.length} prescription rows, ${byVisit.size} pages, ${assignments.size} to number`,
  );
  for (const [visit, number] of [...assignments].slice(0, 10))
    console.log(`  ${visit} -> ${number}`);
  if (assignments.size > 10) console.log(`  ... and ${assignments.size - 10} more`);
  if (dry) {
    await mongoose.disconnect();
    return;
  }

  for (const [visit, number] of assignments) {
    await prescriptions.updateMany(
      { visit: new mongoose.Types.ObjectId(visit), documentNumber: null },
      { $set: { documentNumber: number } },
    );
  }
  for (const [year, seq] of highest) {
    await counters.updateOne(
      { _id: `prescription:${year}` },
      { $max: { seq } },
      { upsert: true },
    );
  }

  console.log(`Numbered ${assignments.size} pages.`);
  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error(error);
  await mongoose.disconnect().catch(() => undefined);
  process.exit(1);
});

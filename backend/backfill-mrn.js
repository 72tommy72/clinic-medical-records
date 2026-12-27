/**
 * Gives every patient a medical record number on a database that predates them.
 *
 * A number is the clinic's own file number: issued once, unique, never reused. The API
 * issues one at registration from a counter in the `counters` collection; this script
 * does the same for the patients that were registered before that existed.
 *
 * Run it from the API project root, where mongoose is installed:
 *
 *   node backfill-mrn.js            # number the patients that have none
 *   node backfill-mrn.js --dry      # show what would change
 *
 * Deterministic: patients are numbered oldest first (createdAt, then _id), so running it
 * on two copies of the same data gives the same numbers. It never renumbers a patient
 * who already has one, and it leaves the counter above the highest number it issued, so
 * the next registration through the app cannot collide with a backfilled one.
 *
 * It reads MONGODB_URI (or MONGO_URI) from the environment or from .env, and defaults to
 * mongodb://127.0.0.1:27017/medical-records. Safe to run twice.
 */
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');

const MRN_PREFIX = 'MRN-';
const MRN_FIRST = 1001;
const MRN_COUNTER_ID = 'patient-mrn';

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

const formatMrn = (sequence) => `${MRN_PREFIX}${String(sequence).padStart(6, '0')}`;

const sequenceOf = (value) => {
  const match = /^MRN-(\d{1,9})$/.exec(String(value ?? '').trim().toUpperCase());
  return match ? Number(match[1]) : null;
};

async function main() {
  const dry = process.argv.includes('--dry');
  await mongoose.connect(readEnv());
  const db = mongoose.connection.db;
  const patients = db.collection('patients');

  const all = await patients
    .find({}, { projection: { medicalRecordNumber: 1, user: 1, createdAt: 1 } })
    .sort({ createdAt: 1, _id: 1 })
    .toArray();

  const taken = new Set();
  let highest = MRN_FIRST - 1;
  for (const row of all) {
    const seq = sequenceOf(row.medicalRecordNumber);
    if (seq === null) continue;
    if (taken.has(row.medicalRecordNumber)) {
      console.log(
        `duplicate already stored: ${row.medicalRecordNumber} on ${row._id}`,
      );
      continue;
    }
    taken.add(row.medicalRecordNumber);
    if (seq > highest) highest = seq;
  }

  const missing = all.filter((row) => sequenceOf(row.medicalRecordNumber) === null);
  let issued = 0;
  for (const row of missing) {
    highest += 1;
    const medicalRecordNumber = formatMrn(highest);
    if (!dry) {
      await patients.updateOne(
        { _id: row._id },
        { $set: { medicalRecordNumber } },
      );
    }
    issued += 1;
  }

  const counter = db.collection('counters');
  const current = await counter.findOne({ _id: MRN_COUNTER_ID });
  const counterSeq = current?.seq ?? 0;
  const nextSeq = Math.max(counterSeq, highest);
  if (!dry && nextSeq !== counterSeq) {
    await counter.updateOne(
      { _id: MRN_COUNTER_ID },
      { $max: { seq: nextSeq } },
      { upsert: true },
    );
  }

  console.log(
    [
      `patients: ${all.length}`,
      `already numbered: ${all.length - missing.length}`,
      `numbered now: ${issued}${dry ? ' (dry run)' : ''}`,
      `highest number: ${highest >= MRN_FIRST ? formatMrn(highest) : 'none'}`,
      `counter: ${counterSeq} -> ${nextSeq}`,
    ].join('\n'),
  );

  if (!dry) {
    await patients.createIndex(
      { medicalRecordNumber: 1 },
      {
        unique: true,
        partialFilterExpression: { medicalRecordNumber: { $type: 'string' } },
        name: 'medicalRecordNumber_1',
      },
    );
  }
  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error(error);
  await mongoose.disconnect().catch(() => undefined);
  process.exit(1);
});

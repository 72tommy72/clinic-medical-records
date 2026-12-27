/**
 * Gives every doctor in an already-seeded demo database a licence number.
 *
 * The seeder now writes one (MRN-EG-88219 shape) for each doctor it creates, but a
 * database seeded before that has doctors with no licence, so the directory shows no
 * licence line. This fills the gap for those, and leaves any existing value alone.
 *
 * Run it from the API project root, where mongoose is installed:
 *
 *   node backfill-license-numbers.js          # fill missing numbers
 *   node backfill-license-numbers.js --dry    # show what would change
 *
 * It reads MONGODB_URI (or MONGO_URI) from the environment or from .env, and defaults
 * to mongodb://127.0.0.1:27017/medical-records. Safe to run twice.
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

(async () => {
  const dry = process.argv.includes('--dry');
  await mongoose.connect(readEnv());
  const doctors = mongoose.connection.collection('doctors');

  const all = await doctors.find({}).sort({ createdAt: 1, _id: 1 }).toArray();
  const missing = all.filter((doctor) => !doctor.licenseNumber);
  console.log(`database: ${mongoose.connection.name}`);
  console.log(`doctors: ${all.length}, without a licence number: ${missing.length}`);

  let filled = 0;
  for (const [index, doctor] of missing.entries()) {
    // Same shape and spacing as the seeder, so a seeded clinic looks consistent.
    const licenseNumber = `MRN-EG-${String(77402 + index * 1367).slice(0, 5).padStart(5, '0')}`;
    if (!dry) await doctors.updateOne({ _id: doctor._id }, { $set: { licenseNumber } });
    console.log(`  ${doctor._id} -> ${licenseNumber}`);
    filled += 1;
  }

  console.log(dry ? `would fill ${filled} (no changes written)` : `filled ${filled}`);
  const left = await doctors.countDocuments({ $or: [{ licenseNumber: null }, { licenseNumber: { $exists: false } }] });
  console.log(`doctors still without a licence number: ${left}`);
  await mongoose.disconnect();
})().catch(async (error) => {
  console.error(error);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});

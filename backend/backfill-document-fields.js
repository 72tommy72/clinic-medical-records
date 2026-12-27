/**
 * Fills the fields the printed prescription now carries, on a database that was seeded
 * before they existed: the clinic's registrations, each doctor's syndicate number, and
 * each prescription's form, pack, refills and printed identifier with its hash.
 *
 * Run it from the API project root, where mongoose is installed:
 *
 *   node backfill-document-fields.js            # fill what is missing
 *   node backfill-document-fields.js --dry      # show what would change
 *
 * What it will not invent: a drug form or pack size for a medicine it does not know.
 * Those stay empty and the document prints nothing for them, which is the honest result.
 * Refills default to 0, the same value the API gives a new prescription.
 *
 * It reads MONGODB_URI (or MONGO_URI) from the environment or from .env, and defaults to
 * mongodb://127.0.0.1:27017/medical-records. Safe to run twice.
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

/** The medicines the demo seed writes, and what they are dispensed as. */
const KNOWN = {
  cetirizine: { dosageForm: 'Film-coated tablet', packSize: '1 strip (10 tablets)', refills: 0 },
  amlodipine: { dosageForm: 'Tablet', packSize: '1 strip (30 tablets)', refills: 1 },
  amoxicillin: { dosageForm: 'Capsule', packSize: '1 blister (16 capsules)', refills: 0 },
  'hydrocortisone cream': { dosageForm: 'Cream', packSize: '1 tube (30 g)', refills: 0 },
  ibuprofen: { dosageForm: 'Film-coated tablet', packSize: '1 strip (20 tablets)', refills: 0 },
};

const CLINIC_IDENTITY = {
  licenseNumber: 'MOH-EG-99420',
  taxRegistrationNumber: '713-290-481',
  complianceStatementEn: 'HIPAA-compliant medical record · ISO 27799 certified',
  complianceStatementAr: 'سجل طبي متوافق مع HIPAA · معتمد وفق ISO 27799',
};

/** The same function as the API's prescription-hash.ts: the two must agree exactly. */
function prescriptionHash(row) {
  const parts = [
    row.verificationCode ?? '',
    row.medicationName,
    row.dosage,
    row.duration,
    row.dosageForm ?? '',
    row.packSize ?? '',
    String(row.refills ?? 0),
    row.patient ? String(row.patient) : '',
    row.doctor ? String(row.doctor) : '',
  ];
  return crypto.createHash('sha256').update(parts.join('\u001f')).digest('hex');
}

function newCode(taken) {
  for (;;) {
    const code = crypto.randomBytes(4).toString('hex').toUpperCase();
    if (!taken.has(code)) {
      taken.add(code);
      return code;
    }
  }
}

async function main() {
  const dry = process.argv.includes('--dry');
  await mongoose.connect(readEnv());
  const db = mongoose.connection.db;
  const report = [];

  // 1. The clinic's registrations.
  const config = db.collection('clinicconfig');
  const current = (await config.findOne({ key: 'default' })) ?? {};
  const identityPatch = {};
  for (const [field, value] of Object.entries(CLINIC_IDENTITY)) {
    if (current[field] === undefined || current[field] === null) identityPatch[field] = value;
  }
  if (Object.keys(identityPatch).length) {
    if (!dry) {
      await config.updateOne(
        { key: 'default' },
        { $set: identityPatch, $setOnInsert: { key: 'default' } },
        { upsert: true },
      );
    }
    report.push(`clinic: ${Object.keys(identityPatch).join(', ')}`);
  }

  // 2. Each doctor's syndicate number, in the same shape the seed writes.
  const doctors = db.collection('doctors');
  const missingSyndicate = await doctors
    .find({ $or: [{ syndicateNumber: null }, { syndicateNumber: { $exists: false } }] })
    .sort({ createdAt: 1, _id: 1 })
    .toArray();
  for (const [index, doctor] of missingSyndicate.entries()) {
    const syndicateNumber = `EG-${String(449102 + index * 791).slice(0, 6)}`;
    if (!dry) {
      await doctors.updateOne({ _id: doctor._id }, { $set: { syndicateNumber } });
    }
  }
  if (missingSyndicate.length) report.push(`doctors: ${missingSyndicate.length} syndicate numbers`);

  // 3. Each prescription: form, pack, refills, printed identifier, hash.
  const prescriptions = db.collection('prescriptions');
  const taken = new Set(
    (await prescriptions.distinct('verificationCode')).filter((code) => typeof code === 'string'),
  );
  const rows = await prescriptions
    .find({
      $or: [
        { verificationCode: null },
        { verificationCode: { $exists: false } },
        { contentHash: null },
      ],
    })
    .sort({ createdAt: 1, _id: 1 })
    .toArray();

  let stamped = 0;
  let unknownDrugs = 0;
  for (const row of rows) {
    const known = Object.entries(KNOWN).find(([name]) =>
      String(row.medicationName).toLowerCase().includes(name),
    )?.[1];
    if (!known) unknownDrugs += 1;

    const next = {
      dosageForm: row.dosageForm ?? known?.dosageForm ?? null,
      packSize: row.packSize ?? known?.packSize ?? null,
      refills: row.refills ?? known?.refills ?? 0,
      verificationCode: row.verificationCode ?? newCode(taken),
    };
    const contentHash = prescriptionHash({ ...row, ...next });
    if (!dry) {
      await prescriptions.updateOne({ _id: row._id }, { $set: { ...next, contentHash } });
    }
    stamped += 1;
  }
  if (stamped) {
    report.push(
      `prescriptions: ${stamped} stamped` +
        (unknownDrugs ? `, ${unknownDrugs} with no known form or pack (left empty)` : ''),
    );
  }

  console.log(report.length ? report.join('\n') : 'Nothing to do: every field is already set.');
  if (dry) console.log('(dry run, nothing written)');
  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error(error);
  await mongoose.disconnect().catch(() => undefined);
  process.exit(1);
});

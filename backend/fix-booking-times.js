/**
 * Repairs booking timestamps in a demo database seeded before this fix.
 *
 * The old seeder let Mongoose stamp createdAt with the seed run time, so every
 * appointment seeded for a past day ended up "booked" after the slot it booked.
 * This walks the appointments and moves each impossible stamp back to a
 * plausible moment before the appointment started, then fixes completedAt and
 * cancelledAt to match.
 *
 * Run it from the API project root, where mongoose is installed:
 *
 *   node fix-booking-times.js          # repair
 *   node fix-booking-times.js --dry    # show what would change, write nothing
 *
 * It reads MONGODB_URI (or MONGO_URI) from the environment or from .env, and
 * defaults to mongodb://127.0.0.1:27017/medical-records. Only appointments whose
 * createdAt is not before startsAt are touched, so running it twice is safe.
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

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

(async () => {
  const dry = process.argv.includes('--dry');
  const uri = readEnv();
  await mongoose.connect(uri);
  const appointments = mongoose.connection.collection('appointments');

  const broken = await appointments
    .find({ $expr: { $gte: ['$createdAt', '$startsAt'] } })
    .sort({ startsAt: 1 })
    .toArray();

  const total = await appointments.countDocuments({});
  console.log(`database: ${mongoose.connection.name}`);
  console.log(`appointments: ${total}, booked after they started: ${broken.length}`);
  if (broken.length === 0) {
    console.log('nothing to repair');
    await mongoose.disconnect();
    return;
  }

  let updated = 0;
  for (const [index, appointment] of broken.entries()) {
    const startsAt = new Date(appointment.startsAt).getTime();
    const bookedAt = new Date(
      Math.min(startsAt - (2 + (index % 9)) * DAY, Date.now() - (1 + (index % 20)) * HOUR),
    );
    const patch = { createdAt: bookedAt, updatedAt: bookedAt };

    if (appointment.status === 'completed') {
      patch.completedAt = new Date(startsAt + 25 * 60_000);
    }
    if (appointment.status === 'cancelled') {
      const current = appointment.cancelledAt ? new Date(appointment.cancelledAt).getTime() : null;
      if (current === null || current >= startsAt) {
        patch.cancelledAt = new Date(Math.min(bookedAt.getTime() + 6 * HOUR, startsAt - HOUR));
      }
    }

    if (!dry) await appointments.updateOne({ _id: appointment._id }, { $set: patch });
    if (index < 5) {
      console.log(
        `  ${appointment.status.padEnd(9)} starts ${new Date(startsAt).toISOString()} booked ${bookedAt.toISOString()}`,
      );
    }
    updated += 1;
  }

  console.log(dry ? `would repair ${updated} appointments (no changes written)` : `repaired ${updated} appointments`);
  const left = await appointments.countDocuments({ $expr: { $gte: ['$createdAt', '$startsAt'] } });
  console.log(`still booked after they started: ${left}`);
  await mongoose.disconnect();
})().catch(async (error) => {
  console.error(error);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});

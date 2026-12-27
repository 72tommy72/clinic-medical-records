import { randomBytes } from 'crypto';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { DateTime } from 'luxon';
import { Connection, Model, Types } from 'mongoose';
import { Role } from '../common/constants/role.enum';
import {
  Appointment,
  AppointmentStatus,
  slotKeyFor,
} from '../modules/appointments/schemas/appointment.schema';
import { BillingService } from '../modules/billing/schemas/billing-service.schema';
import { Branch } from '../modules/branches/schemas/branch.schema';
import {
  DiagnosticOrder,
  OrderStatus,
} from '../modules/diagnostics/schemas/diagnostic-order.schema';
import { DiagnosticTest } from '../modules/diagnostics/schemas/diagnostic-test.schema';
import { Insurer } from '../modules/insurance/schemas/insurer.schema';
import { Counter } from '../modules/billing/schemas/counter.schema';
import {
  balanceOf,
  insurerDue,
  insurerShareOf,
  statusFor,
} from '../modules/billing/invoice-math';
import { flagOf, numericValueOf } from '../modules/diagnostics/result-flag';
import {
  ClaimStatus,
  Invoice,
  InvoiceStatus,
  PAYMENT_METHODS,
} from '../modules/billing/schemas/invoice.schema';
import {
  OnlinePaymentStatus,
} from '../modules/online-payments/schemas/online-payment.schema';
import { Doctor } from '../modules/doctors/schemas/doctor.schema';
import { MedicalVisit } from '../modules/medical-visits/schemas/medical-visit.schema';
import {
  formatMrn,
  MRN_COUNTER_ID,
  MRN_FIRST,
} from '../modules/patients/mrn.service';
import { Patient } from '../modules/patients/schemas/patient.schema';
import { Prescription } from '../modules/prescriptions/schemas/prescription.schema';
import { prescriptionHash } from '../modules/prescriptions/prescription-hash';
import { ClinicSettings } from '../modules/settings/clinic-settings.schema';
import { PasswordService } from '../modules/security/password.service';
import { User } from '../modules/users/schemas/user.schema';
import { argValue, createCliContext } from './bootstrap-cli';

/**
 * npm run seed:demo [-- --doctors 4 --patients 12 --appointments 60]
 *
 * Fills an EMPTY development database with demo accounts, two branches, clinical data
 * (visits with vitals, prescriptions, lab results), a price list, an insurer with
 * insured patients, and invoices (with insurance claims) for past visits.
 * Larger numbers (for example --patients 5000 --appointments 100000) produce the
 * data set used by the performance scripts. Refuses to run in production.
 */
const SPECIALIZATIONS = [
  'Cardiology',
  'Dermatology',
  'Pediatrics',
  'Internal Medicine',
  'Orthopedics',
  'ENT',
];
const FIRST = [
  'Omar',
  'Mona',
  'Ahmed',
  'Sara',
  'Youssef',
  'Laila',
  'Karim',
  'Nour',
  'Hassan',
  'Salma',
  'Mostafa',
  'Hana',
];
const LAST = [
  'Hassan',
  'Mahmoud',
  'Ibrahim',
  'Adel',
  'Fathy',
  'Samir',
  'Nabil',
  'Kamal',
  'Saad',
  'Farouk',
];
const DIAGNOSES = [
  'Seasonal allergy',
  'Hypertension follow-up',
  'Acute bronchitis',
  'Contact dermatitis',
  'Lower back strain',
  'Otitis media',
];
/**
 * Notes that match each diagnosis, so two visits do not read as the same sentence
 * copied twice. Keyed by diagnosis; a small rotation covers repeats.
 */
const NOTES: Record<string, string[]> = {
  'Seasonal allergy': [
    'Symptoms consistent with seasonal allergic rhinitis. Started antihistamine, advised to avoid outdoor exposure on high-pollen days.',
    'Reports sneezing and itchy eyes each spring. Nasal spray added, review after the season.',
  ],
  'Hypertension follow-up': [
    'Home readings averaging 138/86. Dose unchanged, salt intake discussed, review in three months with a lab panel.',
    'Blood pressure improved since the last visit. Continue the current dose and keep a home log.',
  ],
  'Acute bronchitis': [
    'Chest clear on auscultation, no signs of consolidation. Symptomatic treatment, return if fever persists beyond three days.',
    'Productive cough for six days, afebrile. Antibiotic started, advised fluids and rest, review in one week.',
  ],
  'Contact dermatitis': [
    'Localised rash on the forearms after a new detergent. Topical steroid started, trigger avoided.',
    'Itchy patches improving with the cream. Continue for another week, then stop.',
  ],
  'Lower back strain': [
    'Mechanical lower back pain after lifting, no red flags on examination. Physiotherapy referral given, avoid heavy lifting for two weeks.',
    'Pain easing with stretching. Core strengthening exercises demonstrated, review if it returns.',
  ],
  'Otitis media': [
    'Right tympanic membrane inflamed. Antibiotic course started, review if pain or fever worsens.',
    'Ear pain settling after two days of treatment. Course to be completed in full.',
  ],
};

/** A unique 8-character printed identifier: what the QR on the document points at. */
function newCode(taken: Set<string>): string {
  for (;;) {
    const code = randomBytes(4).toString('hex').toUpperCase();
    if (!taken.has(code)) {
      taken.add(code);
      return code;
    }
  }
}

const MEDS: Array<[string, string, string, string, string, number]> = [
  ['Cetirizine', '10 mg once daily', '14 days', 'Film-coated tablet', '1 strip (10 tablets)', 0],
  ['Amlodipine', '5 mg once daily', '30 days', 'Tablet', '1 strip (30 tablets)', 1],
  ['Amoxicillin', '500 mg three times daily', '7 days', 'Capsule', '1 blister (16 capsules)', 0],
  ['Hydrocortisone cream 1%', 'Apply twice daily', '10 days', 'Cream', '1 tube (30 g)', 0],
  ['Ibuprofen', '400 mg every 8 hours after meals', '5 days', 'Film-coated tablet', '1 strip (20 tablets)', 0],
];
const PRICE_LIST: Array<[string, number]> = [
  ['ECG', 15000],
  ['Blood glucose test', 5000],
  ['Wound dressing', 10000],
  ['Nebulizer session', 8000],
  ['Ear irrigation', 12000],
];
/** Lab and imaging tests, each with its price-list item. */
const TESTS = [
  {
    name: 'HbA1c',
    code: '4548-4',
    type: 'lab' as const,
    unit: '%',
    referenceLow: 4,
    referenceHigh: 5.6,
    criticalLow: null,
    criticalHigh: 14,
    price: 25000,
    values: ['5.2', '6.1', '7.4', '5.5'],
  },
  {
    name: 'Hemoglobin (CBC)',
    code: '718-7',
    type: 'lab' as const,
    unit: 'g/dL',
    referenceLow: 12,
    referenceHigh: 17.5,
    criticalLow: 7,
    criticalHigh: 20,
    price: 15000,
    values: ['13.8', '11.2', '14.6', '12.4'],
  },
  {
    name: 'Chest X-ray',
    code: null,
    type: 'imaging' as const,
    unit: null,
    referenceLow: null,
    referenceHigh: null,
    criticalLow: null,
    criticalHigh: null,
    price: 30000,
    values: ['No acute findings', 'Mild bronchial wall thickening'],
  },
];
const INSURER_PERCENT = 80;
const pick = <T>(items: readonly T[], i: number) => items[i % items.length];

/**
 * Deterministic demo vitals: stable per patient (same height and a weight on a
 * plausible path) and only drifting slowly with the visit date, so a patient's
 * trend chart reads like one person over time instead of random numbers.
 */
function demoVitals(patientId: string, at: Date) {
  let hash = 0;
  for (const ch of patientId) hash = (hash * 31 + ch.charCodeAt(0)) % 100_000;
  const heightCm = 158 + (hash % 25); // 158-182 cm
  const bmiTarget = 21 + (hash % 8); // 21-28
  const baseWeight = bmiTarget * (heightCm / 100) ** 2;
  const months = at.getFullYear() * 12 + at.getMonth();
  // Slow drift by month plus a small day-to-day wobble, so two visits in the same
  // month are not byte-identical while the trend stays believable.
  const drift = (((months + hash) % 7) - 3) * 0.4 + ((at.getDate() % 5) - 2) * 0.2;
  return {
    systolic: 112 + (hash % 26),
    diastolic: 70 + (hash % 16),
    heartRate: 64 + (hash % 22),
    temperatureC: 36.5 + (hash % 5) / 10,
    oxygenSaturation: 96 + (hash % 4),
    weightKg: Math.round((baseWeight + drift) * 10) / 10,
    heightCm,
  };
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production')
    throw new Error('seed:demo refuses to run in production');
  const doctorCount = Number(argValue('doctors') ?? 4);
  const patientCount = Number(argValue('patients') ?? 12);
  const appointmentCount = Number(argValue('appointments') ?? 60);
  const password = argValue('password') ?? 'Demo12345';

  const app = await createCliContext();
  try {
    const connection = app.get<Connection>(getConnectionToken());
    const users = app.get<Model<User>>(getModelToken(User.name));
    if ((await users.estimatedDocumentCount()) > 0) {
      throw new Error(
        'The database already has users; seed:demo only fills an empty database',
      );
    }
    const doctors = app.get<Model<Doctor>>(getModelToken(Doctor.name));
    const patients = app.get<Model<Patient>>(getModelToken(Patient.name));
    const appointments = app.get<Model<Appointment>>(
      getModelToken(Appointment.name),
    );
    const visits = app.get<Model<MedicalVisit>>(
      getModelToken(MedicalVisit.name),
    );
    const prescriptions = app.get<Model<Prescription>>(
      getModelToken(Prescription.name),
    );
    const services = app.get<Model<BillingService>>(
      getModelToken(BillingService.name),
    );
    const invoices = app.get<Model<Invoice>>(getModelToken(Invoice.name));
    const branches = app.get<Model<Branch>>(getModelToken(Branch.name));
    const insurers = app.get<Model<Insurer>>(getModelToken(Insurer.name));
    const tests = app.get<Model<DiagnosticTest>>(
      getModelToken(DiagnosticTest.name),
    );
    const orders = app.get<Model<DiagnosticOrder>>(
      getModelToken(DiagnosticOrder.name),
    );
    const counters = app.get<Model<Counter>>(getModelToken(Counter.name));
    const zone = process.env.APP_TIMEZONE ?? 'Africa/Cairo';
    const currency = process.env.CURRENCY ?? 'EGP';
    const passwordHash = await app.get(PasswordService).hash(password);

    // The clinic's own registrations, printed on its prescriptions and record exports.
    const settings = app.get<Model<ClinicSettings>>(
      getModelToken(ClinicSettings.name),
    );
    await settings.updateOne(
      { key: 'default' },
      {
        $setOnInsert: {
          key: 'default',
          licenseNumber: 'MOH-EG-99420',
          taxRegistrationNumber: '713-290-481',
          complianceStatementEn:
            'HIPAA-compliant medical record · ISO 27799 certified',
          complianceStatementAr:
            'سجل طبي متوافق مع HIPAA · معتمد وفق ISO 27799',
        },
      },
      { upsert: true },
    );

    // Two locations: mornings at Nasr City, evenings at Maadi.
    const [nasrCity, maadi] = await branches.insertMany([
      {
        name: 'Nasr City',
        nameKey: 'nasr city',
        address: '12 Abbas El Akkad St., Nasr City, Cairo',
        phone: '0222222222',
      },
      {
        name: 'Maadi',
        nameKey: 'maadi',
        address: '9 Road 9, Maadi, Cairo',
        phone: '0233333333',
      },
    ]);

    const insurer = await insurers.create({
      name: 'Misr Insurance',
      nameKey: 'misr insurance',
      defaultCoveragePercent: INSURER_PERCENT,
      phone: '0244444444',
      email: 'claims@misr-insurance.example',
    });

    const admin = await users.create({
      name: 'Clinic Admin',
      email: 'admin@demo.local',
      passwordHash,
      role: Role.Admin,
      isConfirmed: true,
    });
    const desk = await users.create({
      name: 'Front Desk',
      email: 'reception@demo.local',
      passwordHash,
      role: Role.Receptionist,
      isConfirmed: true,
      branch: nasrCity._id,
    });
    await users.create({
      name: 'Lab Desk',
      email: 'lab@demo.local',
      passwordHash,
      role: Role.Lab,
      isConfirmed: true,
      branch: nasrCity._id,
    });

    const doctorIds: Types.ObjectId[] = [];
    const doctorUsers = new Map<string, Types.ObjectId>();
    for (let i = 0; i < doctorCount; i++) {
      const user = await users.create({
        name: `${pick(FIRST, i + 3)} ${pick(LAST, i)}`,
        email: `doctor${i + 1}@demo.local`,
        passwordHash,
        role: Role.Doctor,
        isConfirmed: true,
        phone: `+2010000000${String(i).padStart(2, '0')}`,
      });
      const doctor = await doctors.create({
        user: user._id,
        specialization: pick(SPECIALIZATIONS, i),
        bio: `Consultant in ${pick(SPECIALIZATIONS, i).toLowerCase()} with ${8 + i} years of experience.`,
        // A licence number in the shape the directory shows (MRN-EG-88219), stable per doctor.
        licenseNumber: `MRN-EG-${String(77402 + i * 1367).slice(0, 5).padStart(5, '0')}`,
        // Egyptian Medical Syndicate registration, in the shape the print shows (EG-449102).
        syndicateNumber: `EG-${String(449102 + i * 791).slice(0, 6)}`,
        slotMinutes: 30,
        consultationFee: 30000 + (i % 4) * 10000, // 300–600 in the currency
        // Sunday–Thursday, 09:00–13:00 and 17:00–20:00 (clinic time)
        schedule: [0, 1, 2, 3, 4].flatMap((day) => [
          {
            dayOfWeek: day,
            start: '09:00',
            end: '13:00',
            branch: nasrCity._id,
          },
          { dayOfWeek: day, start: '17:00', end: '20:00', branch: maadi._id },
        ]),
      });
      doctorIds.push(doctor._id);
      doctorUsers.set(doctor._id.toString(), user._id);
    }

    const patientIds: Types.ObjectId[] = [];
    const batch = 1000;
    for (let start = 0; start < patientCount; start += batch) {
      const size = Math.min(batch, patientCount - start);
      const created = await users.insertMany(
        Array.from({ length: size }, (_, k) => {
          const i = start + k;
          return {
            name: `${pick(FIRST, i)} ${pick(LAST, i + 5)}`,
            email: `patient${i + 1}@demo.local`,
            passwordHash,
            role: Role.Patient,
            isConfirmed: true,
            gender: i % 2 ? 'female' : 'male',
            dateOfBirth: new Date(
              Date.UTC(1960 + (i % 45), i % 12, 1 + (i % 27)),
            ),
            phone: `+2011${String(1000000 + i).slice(-8)}`,
          };
        }),
      );
      const profiles = await patients.insertMany(
        created.map((u, k) => ({
          user: u._id,
          // Numbered in insertion order, so a reseed hands the same patient the same
          // record number every time.
          medicalRecordNumber: formatMrn(MRN_FIRST + start + k),
          bloodType: pick(['A+', 'O+', 'B+', 'AB+', 'O-'], start + k),
          allergies: (start + k) % 4 === 0 ? ['Penicillin'] : [],
          chronicDiseases: (start + k) % 5 === 0 ? ['Hypertension'] : [],
          // Every third patient has the clinic's insurer.
          insurance:
            (start + k) % 3 === 0
              ? {
                  insurer: insurer._id,
                  insurerName: insurer.name,
                  memberNumber: `MI-${String(100000 + start + k)}`,
                  coveragePercent: null,
                  validUntil: null,
                }
              : null,
        })),
      );
      patientIds.push(...profiles.map((p) => p._id));
    }
    // Registration after the seed continues where it left off, never reissuing a number.
    await connection.collection('counters').updateOne(
      { _id: MRN_COUNTER_ID } as Record<string, unknown>,
      { $max: { seq: MRN_FIRST + patientCount - 1 } },
      { upsert: true },
    );

    // Appointments on the doctors' working slots (Sun–Thu, 14 per day), about two thirds
    // in the past and one third ahead, each slot used once.
    const SLOT_MINUTES = [
      ...[0, 30, 60, 90, 120, 150, 180, 210].map((m) => 9 * 60 + m),
      ...[0, 30, 60, 90, 120, 150].map((m) => 17 * 60 + m),
    ];
    const perWorkingDay = doctorIds.length * SLOT_MINUTES.length;
    const workingDays = Math.max(
      1,
      Math.ceil(appointmentCount / perWorkingDay),
    );
    const calendarDays = Math.ceil((workingDays * 7) / 5) + 2;
    const firstDay = DateTime.now()
      .setZone(zone)
      .startOf('day')
      .minus({ days: Math.ceil((calendarDays * 2) / 3) });
    const docs: Record<string, unknown>[] = [];
    let i = 0;
    for (let d = 0; d < calendarDays && docs.length < appointmentCount; d++) {
      const day = firstDay.plus({ days: d });
      if (day.weekday === 5 || day.weekday === 6) continue; // Friday, Saturday
      for (const doctor of doctorIds) {
        for (const minutes of SLOT_MINUTES) {
          if (docs.length >= appointmentCount) break;
          i++;
          const startsAt = day
            .set({ hour: Math.floor(minutes / 60), minute: minutes % 60 })
            .toUTC()
            .toJSDate();
          const past = startsAt.getTime() < Date.now();
          const status = past
            ? pick(
                [
                  AppointmentStatus.Completed,
                  AppointmentStatus.Completed,
                  AppointmentStatus.Completed,
                  AppointmentStatus.NoShow,
                  AppointmentStatus.Cancelled,
                ],
                i,
              )
            : pick(
                [
                  AppointmentStatus.Scheduled,
                  AppointmentStatus.Scheduled,
                  AppointmentStatus.Scheduled,
                  AppointmentStatus.Cancelled,
                ],
                i,
              );
          // A booking is always made before the slot it books: stamp the record a
          // few days ahead of the appointment (or an hour or two before the seed
          // run for slots still in the future), never after the start.
          const bookedAt = new Date(
            Math.min(
              startsAt.getTime() - (2 + (i % 9)) * 86_400_000,
              Date.now() - (1 + (i % 20)) * 3_600_000,
            ),
          );
          docs.push({
            patient: pick(patientIds, i * 7919),
            doctor,
            // The morning window (09:00–13:00) is at Nasr City, the evening one at Maadi.
            branch: minutes < 13 * 60 ? nasrCity._id : maadi._id,
            startsAt,
            endsAt: new Date(startsAt.getTime() + 30 * 60_000),
            status,
            reason: pick(
              [
                'Check-up',
                'Follow-up',
                'Persistent cough',
                'Skin rash',
                'Back pain',
              ],
              i,
            ),
            // A cancelled slot keeps no key at all: the unique index is sparse, and an
            // explicit null would collide with every other cancelled appointment.
            ...(status === AppointmentStatus.Cancelled
              ? {}
              : { slotKey: slotKeyFor(doctor, startsAt) }),
            completedAt:
              status === AppointmentStatus.Completed
                ? new Date(startsAt.getTime() + 25 * 60_000)
                : null,
            cancelledAt:
              status === AppointmentStatus.Cancelled
                ? new Date(
                    Math.min(
                      bookedAt.getTime() + 6 * 3_600_000,
                      startsAt.getTime() - 3_600_000,
                    ),
                  )
                : null,
            createdAt: bookedAt,
            updatedAt: bookedAt,
            createdBy: admin._id,
            createdByRole: 'admin',
            deletedAt: null,
          });
        }
      }
    }
    for (let start = 0; start < docs.length; start += batch) {
      // The raw driver insert keeps the booked-at stamps above. Through the model,
      // Mongoose's timestamps overwrite createdAt with the seed run time, which lands
      // after the slots seeded for past days.
      await appointments.collection.insertMany(
        docs.slice(start, start + batch) as never,
      );
    }

    // One pool of printed identifiers for every prescription the seed writes.
    const codes = new Set<string>();

    // A visit (and usually a prescription) for completed appointments.
    const completed = await appointments
      .find({ status: AppointmentStatus.Completed })
      .lean();
    for (let start = 0; start < completed.length; start += batch) {
      const chunk = completed.slice(start, start + batch);
      const created = await visits.insertMany(
        chunk.map((a, k) => ({
          patient: a.patient,
          doctor: a.doctor,
          appointment: a._id,
          appointmentKey: a._id,
          complaint: a.reason ?? 'Check-up',
          diagnosis: pick(DIAGNOSES, start + k),
          notes: pick(
            NOTES[pick(DIAGNOSES, start + k)] ?? ['Routine follow-up.'],
            Math.floor((start + k) / DIAGNOSES.length),
          ),
          vitals: demoVitals(a.patient.toString(), a.startsAt),
          createdAt: a.startsAt,
          updatedAt: a.startsAt,
          deletedAt: null,
        })),
      );
      // One unique printed identifier per prescription (the QR on the document).
      // Most visits carry one drug, some carry two or three: a visit with several is
      // what the "Line n of N" print is for, so the demo data has to include them.
      await prescriptions.insertMany(
        created
          .filter((_, k) => (start + k) % 3 !== 2)
          .flatMap((v, k) => {
            const lines = (start + k) % 5 === 0 ? 3 : (start + k) % 4 === 0 ? 2 : 1;
            return Array.from({ length: lines }, (_, i) => {
              const [
                medicationName,
                dosage,
                duration,
                dosageForm,
                packSize,
                refills,
              ] = pick(MEDS, start + k + i);
              const verificationCode = newCode(codes);
              const row = {
                visit: v._id,
                patient: v.patient,
                doctor: v.doctor,
                medicationName,
                dosage,
                duration,
                dosageForm,
                packSize,
                refills,
                verificationCode,
                deletedAt: null,
              };
              return {
                ...row,
                contentHash: prescriptionHash(row),
                // Written by the same act as the visit: the document is dated by the
                // visit, so the row must not carry the seed's write time instead.
                createdAt: v.createdAt,
                updatedAt: v.createdAt,
              };
            });
          }),
      );
    }

    // The prescription page of each visit gets its number the way the app gives it
    // one: a sequence per year, in the order the visits happened, one number per
    // visit whatever number of drugs the page holds.
    {
      const rows = await prescriptions
        .find({}, { visit: 1, createdAt: 1 })
        .sort({ createdAt: 1, _id: 1 })
        .lean<
          Array<{
            _id: Types.ObjectId;
            visit: Types.ObjectId;
            createdAt: Date;
          }>
        >();
      const perYear = new Map<number, number>();
      const byVisit = new Map<string, string>();
      for (const row of rows) {
        const key = row.visit.toString();
        if (byVisit.has(key)) continue;
        const year = DateTime.fromJSDate(row.createdAt, { zone }).year;
        const seq = (perYear.get(year) ?? 0) + 1;
        perYear.set(year, seq);
        byVisit.set(key, `RX-${year}-${String(seq).padStart(6, '0')}`);
      }
      const ops = rows.map((row) => ({
        updateOne: {
          filter: { _id: row._id },
          update: {
            $set: { documentNumber: byVisit.get(row.visit.toString()) ?? '' },
          },
        },
      }));
      for (let start = 0; start < ops.length; start += batch)
        await prescriptions.bulkWrite(ops.slice(start, start + batch));
      for (const [year, seq] of perYear)
        await counters.updateOne(
          { _id: `prescription:${year}` },
          { $set: { seq } },
          { upsert: true },
        );
    }

    // Billing: a price list, and an invoice for each completed visit at the doctor's
    // fee (most paid, some partly, a few still open), numbered per year.
    const catalog = await services.insertMany(
      PRICE_LIST.map(([name, price]) => ({
        name,
        nameKey: name.toLowerCase(),
        price,
        active: true,
      })),
    );
    const testServices = await services.insertMany(
      TESTS.map((t) => ({
        name: t.name,
        nameKey: t.name.toLowerCase(),
        price: t.price,
        active: true,
      })),
    );
    const testDocs = await tests.insertMany(
      TESTS.map((t, k) => ({
        name: t.name,
        nameKey: t.name.toLowerCase(),
        code: t.code,
        type: t.type,
        unit: t.unit,
        referenceLow: t.referenceLow,
        referenceHigh: t.referenceHigh,
        criticalLow: t.criticalLow,
        criticalHigh: t.criticalHigh,
        billingService: testServices[k]._id,
      })),
    );

    // Lab and imaging orders on every fourth visit: resulted, except the latest few,
    // which wait for results (for the doctors' "pending results" list).
    const visitRows = await visits
      .find()
      .select('patient doctor createdAt')
      .sort({ createdAt: 1 })
      .lean();
    const ordered = visitRows.filter((_, k) => k % 4 === 0);
    let orderCount = 0;
    for (let start = 0; start < ordered.length; start += batch) {
      const chunk = ordered.slice(start, start + batch);
      await orders.insertMany(
        chunk.map((v, k) => {
          const n = start + k;
          const pending = n >= ordered.length - 3;
          const at = new Date(v.createdAt.getTime() + 20 * 60_000);
          const resultedAt = new Date(at.getTime() + 26 * 3600_000);
          const chosen =
            n % 3 === 2 ? [testDocs[2]] : [testDocs[0], testDocs[1]];
          const items = chosen.map((t) => {
            const spec = TESTS.find((x) => x.name === t.name)!;
            const value = pick(spec.values, n);
            const numericValue =
              t.type === 'lab' ? numericValueOf(value) : null;
            return {
              test: t._id,
              name: t.name,
              type: t.type,
              unit: t.unit,
              referenceLow: t.referenceLow,
              referenceHigh: t.referenceHigh,
              referenceText: t.referenceText,
              criticalLow: t.criticalLow,
              criticalHigh: t.criticalHigh,
              result: pending
                ? null
                : {
                    value,
                    numericValue,
                    flag: flagOf(
                      numericValue,
                      t,
                      t.type === 'imaging'
                        ? value !== 'No acute findings'
                        : undefined,
                    ),
                    comment: null,
                    report:
                      t.type === 'imaging'
                        ? `PA view. ${value}. Heart size normal. No pleural effusion.`
                        : null,
                    files: [],
                    resultedAt,
                    resultedBy: doctorUsers.get(v.doctor.toString())!,
                  },
            };
          });
          return {
            patient: v.patient,
            doctor: v.doctor,
            visit: v._id,
            items,
            priority: n % 7 === 0 ? 'urgent' : 'routine',
            clinicalNotes: 'Routine follow-up tests.',
            status: pending ? OrderStatus.Ordered : OrderStatus.Completed,
            completedAt: pending ? null : resultedAt,
            resultsNotifiedAt: pending ? null : resultedAt,
            createdAt: at,
            updatedAt: pending ? at : resultedAt,
          };
        }),
      );
      orderCount += chunk.length;
    }
    const fees = new Map(
      (await doctors.find().select('consultationFee').lean()).map((d) => [
        d._id.toString(),
        d.consultationFee,
      ]),
    );
    const insured = new Map(
      (
        await patients
          .find({ insurance: { $ne: null } })
          .select('insurance')
          .lean()
      ).map((p) => [p._id.toString(), p.insurance!]),
    );
    const sequences = new Map<number, number>();
    let invoiceCount = 0;
    for (let start = 0; start < completed.length; start += batch) {
      const chunk = completed.slice(start, start + batch);
      await invoices.insertMany(
        chunk.map((a, k) => {
          const n = start + k;
          const issuedAt = new Date(a.startsAt.getTime() + 35 * 60_000);
          const year = DateTime.fromJSDate(issuedAt, { zone }).year;
          const seq = (sequences.get(year) ?? 0) + 1;
          sequences.set(year, seq);
          const fee = fees.get(a.doctor.toString()) ?? 30000;
          const extra = n % 5 === 0 ? pick(catalog, n) : null;
          const lines = [
            {
              description: 'Consultation',
              quantity: 1,
              unitPrice: fee,
              total: fee,
              service: null,
            },
            ...(extra
              ? [
                  {
                    description: extra.name,
                    quantity: 1,
                    unitPrice: extra.price,
                    total: extra.price,
                    service: extra._id,
                  },
                ]
              : []),
          ];
          const total = lines.reduce((sum, l) => sum + l.total, 0);
          // Insured patients: the insurer's part is claimed, at different stages.
          const card = insured.get(a.patient.toString());
          const claimAmount = card ? insurerShareOf(total, INSURER_PERCENT) : 0;
          const stage = card
            ? pick(
                [
                  ClaimStatus.Paid,
                  ClaimStatus.Paid,
                  ClaimStatus.Submitted,
                  ClaimStatus.PartiallyApproved,
                  ClaimStatus.Pending,
                ],
                n,
              )
            : null;
          const approvedAmount =
            stage === ClaimStatus.Paid
              ? claimAmount
              : stage === ClaimStatus.PartiallyApproved
                ? Math.floor(claimAmount * 0.75)
                : null;
          const declined =
            approvedAmount === null ? 0 : claimAmount - approvedAmount;
          const patientShare = total - claimAmount + declined;
          const claim = card
            ? {
                status: stage!,
                amount: claimAmount,
                approvedAmount,
                paidAmount: stage === ClaimStatus.Paid ? claimAmount : 0,
                reference:
                  stage === ClaimStatus.Pending ? null : `CLM-${100000 + n}`,
                note:
                  stage === ClaimStatus.PartiallyApproved
                    ? 'Extra service not covered by the plan'
                    : null,
                submittedAt: stage === ClaimStatus.Pending ? null : issuedAt,
                decidedAt: approvedAmount === null ? null : issuedAt,
                paidAt: stage === ClaimStatus.Paid ? issuedAt : null,
              }
            : null;
          const paid =
            n % 10 === 9
              ? 0
              : n % 10 === 8
                ? Math.floor(patientShare / 2)
                : patientShare;
          const insurerOwes = insurerDue(claim);
          const payments = [
            ...(paid
              ? [
                  {
                    kind: 'payment',
                    payer: 'patient',
                    amount: paid,
                    method: pick(PAYMENT_METHODS.slice(0, 3), n),
                    at: issuedAt,
                    by: desk._id,
                  },
                ]
              : []),
            ...(claim?.paidAmount
              ? [
                  {
                    kind: 'payment',
                    payer: 'insurer',
                    amount: claim.paidAmount,
                    method: 'bank_transfer',
                    reference: claim.reference,
                    at: issuedAt,
                    by: desk._id,
                  },
                ]
              : []),
          ];
          return {
            number: `INV-${year}-${String(seq).padStart(6, '0')}`,
            patient: a.patient,
            appointment: a._id,
            appointmentKey: a._id.toString(),
            doctor: a.doctor,
            branch: a.branch ?? null,
            lines,
            subtotal: total,
            discount: 0,
            taxRate: 0,
            tax: 0,
            total,
            patientShare,
            coverage: card
              ? {
                  insurer: card.insurer,
                  insurerName: card.insurerName,
                  memberNumber: card.memberNumber,
                  // The stored rate is the share this invoice's insurer actually covers,
                  // so it always agrees with the money on the row (a partial approval
                  // leaves the patient paying the declined part).
                  percent:
                    total > 0
                      ? Math.round(((total - patientShare) / total) * 100)
                      : INSURER_PERCENT,
                }
              : null,
            claim,
            amountPaid: paid,
            status: statusFor(patientShare, paid, 0, insurerOwes),
            currency,
            payments,
            issuedAt,
            issuedBy: desk._id,
          };
        }),
      );
      invoiceCount += chunk.length;
    }
    for (const [year, seq] of sequences)
      await counters.updateOne(
        { _id: `invoice:${year}` },
        { $set: { seq } },
        { upsert: true },
      );

    // ── Online payment attempts, so the payment screens have data to show ──
    // The first demo patient paid one bill on the payment gateway and still owes on
    // another: that open bill carries one attempt in each state the payment result
    // screen handles (under review, expired, failed, waiting for the provider), so
    // every state is a click or two from My bills.
    const demoPatient = await patients.findById(patientIds[0]).lean();
    const demoBills = await invoices
      .find({ patient: patientIds[0] })
      .sort({ issuedAt: -1 })
      .lean();
    const settledBill = demoBills.find(
      (bill) => bill.status === InvoiceStatus.Paid,
    );
    const openBill = demoBills.find(
      (bill) =>
        balanceOf(bill.patientShare, bill.amountPaid, bill.amountCredited) > 0,
    );
    const settledPayment = settledBill?.payments.find(
      (payment) => payment.kind === 'payment' && payment.payer === 'patient',
    );
    let onlineAttempts = 0;
    if (demoPatient && settledBill && settledPayment && openBill) {
      const now = DateTime.now().setZone(zone);
      const openBalance = balanceOf(
        openBill.patientShare,
        openBill.amountPaid,
        openBill.amountCredited,
      );
      // One attempt as the checkout and the gateway's callback would have left it:
      // our reference, the gateway's ids, and when the checkout stopped being open.
      const attempt = (
        bill: typeof openBill,
        status: OnlinePaymentStatus,
        at: DateTime,
        extra: {
          amount?: number;
          transactionId?: string;
          completedAt?: Date;
          reportedAmount?: number;
          reviewNote?: string;
        } = {},
      ) => {
        const id = new Types.ObjectId();
        return {
          _id: id,
          invoice: bill._id,
          patient: bill.patient,
          reference: `op_${id.toString()}`,
          provider: 'paymob',
          amount: extra.amount ?? openBalance,
          currency: bill.currency,
          status,
          providerOrderId: String(8_000_000 + (Number(`0x${id.toString().slice(-5)}`) % 900_000)),
          providerIntentionId: `int_${id.toString().slice(-6)}`,
          transactionId: extra.transactionId ?? null,
          expiresAt: at.plus({ minutes: 30 }).toJSDate(),
          completedAt: extra.completedAt ?? null,
          reportedAmount: extra.reportedAmount ?? null,
          reportedCurrency: extra.reportedAmount ? bill.currency : null,
          reviewedAt: null,
          reviewedBy: null,
          reviewNote: extra.reviewNote ?? null,
          createdBy: demoPatient.user,
          createdByRole: Role.Patient,
          createdAt: at.toJSDate(),
          updatedAt: extra.completedAt ?? at.toJSDate(),
        };
      };
      // The bill the patient paid online: the recorded payment is the gateway's, so the
      // bill's own history and the attempt tell the same story.
      await invoices.updateOne(
        { _id: settledBill._id },
        {
          $set: {
            payments: settledBill.payments.map((payment) =>
              payment._id.equals(settledPayment._id)
                ? { ...payment, method: 'online' as const, reference: 'TXN-88291407' }
                : payment,
            ),
          },
        },
      );
      const rows = [
        // Paid on the gateway, and the invoice took the money.
        attempt(
          settledBill,
          OnlinePaymentStatus.Succeeded,
          DateTime.fromJSDate(settledPayment.at).setZone(zone).minus({ minutes: 4 }),
          {
            amount: settledPayment.amount,
            transactionId: '88291407',
            completedAt: settledPayment.at,
          },
        ),
        // The gateway reported an amount that did not match the invoice: nothing was
        // recorded, and the clinic has to check it with the provider.
        attempt(openBill, OnlinePaymentStatus.NeedsReview, now.minus({ days: 5 }), {
          transactionId: '88260513',
          completedAt: now.minus({ days: 5 }).plus({ minutes: 3 }).toJSDate(),
          reportedAmount: Math.max(1, openBalance - 500),
          reviewNote: 'Gateway reported 5.00 less than the invoice',
        }),
        // A checkout the patient opened and never finished: it expired on its own.
        attempt(openBill, OnlinePaymentStatus.Pending, now.minus({ days: 3 })),
        // A card the gateway declined, so the bill stayed open.
        attempt(openBill, OnlinePaymentStatus.Failed, now.minus({ days: 1 }), {
          transactionId: '88278102',
          completedAt: now.minus({ days: 1 }).plus({ minutes: 2 }).toJSDate(),
        }),
        // A checkout opened minutes ago, still waiting for the gateway's answer.
        attempt(openBill, OnlinePaymentStatus.Pending, now.minus({ minutes: 3 })),
      ];
      await connection.collection('onlinepayments').insertMany(rows as never);
      onlineAttempts = rows.length;
    }

    // ── History and upcoming visits, so the patient app has something to show ──
    // Two earlier consultations with the same lab panel for the first few patients:
    // one test then has several readings over time (the trend chart), and every demo
    // patient gets an emergency contact. A few appointments are left in the future so
    // the home screen has an upcoming visit to display.
    const panel = testDocs.filter(
      (t) => t.name === 'HbA1c' || t.name === 'Hemoglobin (CBC)',
    );
    const earlierPanel = [
      { monthsAgo: 10, values: ['6.4', '12.1'] },
      { monthsAgo: 5, values: ['5.9', '12.9'] },
      { monthsAgo: 16, values: ['6.9', '11.8'] },
    ];
    const allPatients = await patients.find().sort({ createdAt: 1 }).select('_id').lean();
    const historyPatients = allPatients.slice(0, Math.min(3, allPatients.length));
    for (const [index, profile] of historyPatients.entries()) {
      const doctor = doctorIds[index % doctorIds.length];
      const doctorUser = doctorUsers.get(doctor.toString())!;
      // Match this patient's existing visits so the earlier panel does not invent a
      // second body for the same person (different height, jump in weight).
      const prior = await visits.findOne({ patient: profile._id }).lean();
      const priorVitals = prior?.vitals ?? null;
      for (const [step, earlier] of earlierPanel.entries()) {
        const at = DateTime.now()
          .setZone(zone)
          .minus({ months: earlier.monthsAgo })
          .set({ hour: 10, minute: 0, second: 0, millisecond: 0 })
          .toUTC()
          .toJSDate();
        const visit = await visits.create({
          patient: profile._id,
          doctor,
          complaint: step === 0 ? 'Annual check-up' : 'Follow-up',
          diagnosis: step === 0 ? 'Essential hypertension' : 'Type 2 diabetes',
          notes:
            step === 0
              ? 'First review of blood pressure and HbA1c. Targets discussed, lifestyle changes agreed, repeat panel in five months.'
              : 'HbA1c trending down on the current dose. No hypoglycaemic episodes reported, next panel in ten months.',
          vitals: {
            ...demoVitals(
              priorVitals?.heightCm
                ? String(priorVitals.heightCm)
                : profile._id.toString(),
              at,
            ),
            ...(priorVitals?.heightCm ? { heightCm: priorVitals.heightCm } : {}),
            // Older visits sit slightly heavier, and blood pressure eases at each follow-up.
            ...(priorVitals?.weightKg
              ? {
                  weightKg:
                    Math.round((priorVitals.weightKg + (step + 1) * 0.7) * 10) / 10,
                }
              : {}),
            systolic: 138 - step * 4,
            diastolic: 84 - step * 2,
            heartRate: 78 - step * 3,
          },
          createdAt: at,
          updatedAt: at,
          deletedAt: null,
        });
        const resultedAt = new Date(at.getTime() + 26 * 3600_000);
        const items = panel.map((t, k) => {
          const value = earlier.values[k];
          const numericValue = numericValueOf(value);
          return {
            test: t._id,
            name: t.name,
            type: t.type,
            unit: t.unit,
            referenceLow: t.referenceLow,
            referenceHigh: t.referenceHigh,
            referenceText: t.referenceText,
            criticalLow: t.criticalLow,
            criticalHigh: t.criticalHigh,
            result: {
              value,
              numericValue,
              flag: flagOf(numericValue, t),
              comment: null,
              report: null,
              files: [],
              resultedAt,
              resultedBy: doctorUser,
            },
          };
        });
        await orders.create({
          patient: profile._id,
          doctor,
          visit: visit._id,
          items,
          priority: 'routine',
          clinicalNotes: 'Routine follow-up tests.',
          status: OrderStatus.Completed,
          completedAt: resultedAt,
          resultsNotifiedAt: resultedAt,
          createdAt: new Date(at.getTime() + 20 * 60_000),
          updatedAt: resultedAt,
        });
      }
      await patients.updateOne(
        { _id: profile._id },
        {
          $set: {
            emergencyContact: {
              name: `${pick(FIRST, index + 3)} ${pick(LAST, index + 5)}`,
              relation: index % 2 ? 'Sister' : 'Brother',
              phone: `+2010${String(20000000 + index * 7919).slice(-8)}`,
            },
          },
        },
      );
    }
    for (const [index, profile] of allPatients.entries()) {
      if (index < historyPatients.length) continue;
      await patients.updateOne(
        { _id: profile._id },
        {
          $set: {
            emergencyContact: {
              name: `${pick(FIRST, index + 7)} ${pick(LAST, index + 2)}`,
              relation: index % 2 ? 'Spouse' : 'Parent',
              phone: `+2010${String(30000000 + index * 7919).slice(-8)}`,
            },
          },
        },
      );
    }
    // Upcoming appointments, spread over the next two weeks (weekdays only).
    const upcoming: Record<string, unknown>[] = [];
    for (let k = 0; upcoming.length < Math.min(8, patientIds.length * 2); k++) {
      const day = DateTime.now()
        .setZone(zone)
        .startOf('day')
        .plus({ days: 1 + k });
      if (day.weekday === 5 || day.weekday === 6) continue;
      const doctor = doctorIds[k % doctorIds.length];
      const startsAt = day
        .set({ hour: 9 + (k % 6), minute: (k % 2) * 30 })
        .toUTC()
        .toJSDate();
      upcoming.push({
        patient: patientIds[k % patientIds.length],
        doctor,
        branch: nasrCity._id,
        startsAt,
        endsAt: new Date(startsAt.getTime() + 30 * 60_000),
        status: AppointmentStatus.Scheduled,
        reason: pick(
          ['Check-up', 'Follow-up', 'Persistent cough', 'Back pain'],
          k,
        ),
        slotKey: slotKeyFor(doctor, startsAt),
        completedAt: null,
        cancelledAt: null,
        createdBy: admin._id,
        createdByRole: 'admin',
        deletedAt: null,
      });
    }
    if (upcoming.length) await appointments.insertMany(upcoming);

    // doctor1's own day, so the doctor's "Today" is never empty on a fresh seed:
    // six appointments today (one already seen, four still waiting, one cancelled)
    // and five tomorrow. Every slot is checked against the appointments already
    // seeded above, because the slot key is unique per doctor and start time.
    const usedSlots = new Set(
      [...docs, ...upcoming]
        .map((row) => row.slotKey as string | undefined)
        .filter((key): key is string => !!key),
    );
    const doctor1 = doctorIds[0];
    const today = DateTime.now().setZone(zone).startOf('day');
    // From the far end of the patient pool, so these are faces the doctor's other
    // appointments do not already show.
    let ownPatient = patientIds.length - 1;
    const ownDay: {
      day: DateTime;
      hour: number;
      minute: number;
      status: AppointmentStatus;
      reason: string;
    }[] = [
      { day: today, hour: 11, minute: 30, status: AppointmentStatus.Completed, reason: 'Check-up' },
      { day: today, hour: 17, minute: 0, status: AppointmentStatus.Scheduled, reason: 'Follow-up' },
      { day: today, hour: 17, minute: 30, status: AppointmentStatus.Scheduled, reason: 'Persistent cough' },
      { day: today, hour: 18, minute: 0, status: AppointmentStatus.Scheduled, reason: 'Back pain' },
      { day: today, hour: 18, minute: 30, status: AppointmentStatus.Scheduled, reason: 'Skin rash' },
      { day: today, hour: 19, minute: 30, status: AppointmentStatus.Cancelled, reason: 'Follow-up' },
      { day: today.plus({ days: 1 }), hour: 9, minute: 0, status: AppointmentStatus.Scheduled, reason: 'Check-up' },
      { day: today.plus({ days: 1 }), hour: 10, minute: 0, status: AppointmentStatus.Scheduled, reason: 'Follow-up' },
      { day: today.plus({ days: 1 }), hour: 11, minute: 0, status: AppointmentStatus.Scheduled, reason: 'Back pain' },
      { day: today.plus({ days: 1 }), hour: 12, minute: 0, status: AppointmentStatus.Scheduled, reason: 'Persistent cough' },
      { day: today.plus({ days: 1 }), hour: 12, minute: 30, status: AppointmentStatus.Scheduled, reason: 'Skin rash' },
    ];
    const ownDayDocs: Record<string, unknown>[] = [];
    for (const [k, plan] of ownDay.entries()) {
      const startsAt = plan.day
        .set({ hour: plan.hour, minute: plan.minute, second: 0, millisecond: 0 })
        .toUTC()
        .toJSDate();
      const key = slotKeyFor(doctor1, startsAt);
      if (plan.status !== AppointmentStatus.Cancelled && usedSlots.has(key))
        continue;
      usedSlots.add(key);
      const bookedAt = new Date(startsAt.getTime() - (1 + (k % 4)) * 86_400_000);
      ownDayDocs.push({
        patient: patientIds[ownPatient-- % patientIds.length],
        doctor: doctor1,
        branch: plan.hour < 13 ? nasrCity._id : maadi._id,
        startsAt,
        endsAt: new Date(startsAt.getTime() + 30 * 60_000),
        status: plan.status,
        reason: plan.reason,
        // A cancelled slot keeps no key at all: the unique index is sparse, and an
        // explicit null would collide with every other cancelled appointment.
        ...(plan.status === AppointmentStatus.Cancelled
          ? {}
          : { slotKey: key }),
        completedAt:
          plan.status === AppointmentStatus.Completed
            ? new Date(startsAt.getTime() + 25 * 60_000)
            : null,
        cancelledAt:
          plan.status === AppointmentStatus.Cancelled
            ? new Date(bookedAt.getTime() + 6 * 3_600_000)
            : null,
        createdAt: bookedAt,
        updatedAt: bookedAt,
        createdBy: admin._id,
        createdByRole: 'admin',
        deletedAt: null,
      });
    }
    if (ownDayDocs.length) {
      const inserted = await appointments.collection.insertMany(
        ownDayDocs as never,
      );
      // The one already seen today gets a real visit, so "فتح الزيارة" opens a
      // record instead of a dead end on a fresh seed.
      const seen = ownDayDocs
        .map((row, index) => ({ row, id: inserted.insertedIds[index] }))
        .filter(({ row }) => row.status === AppointmentStatus.Completed);
      if (seen.length)
        await visits.insertMany(
          seen.map(({ row, id }, k) => ({
            patient: row.patient,
            doctor: row.doctor,
            appointment: id,
            appointmentKey: id,
            complaint: row.reason ?? 'Check-up',
            diagnosis: pick(DIAGNOSES, k),
            notes: pick(NOTES[pick(DIAGNOSES, k)] ?? ['Routine follow-up.'], k),
            vitals: demoVitals(String(row.patient), row.startsAt as Date),
            createdAt: row.startsAt,
            updatedAt: row.startsAt,
            deletedAt: null,
          })),
        );
    }

    // Every demo account gets the clinic's language (model.create skips the service default).
    await users.updateMany(
      { language: null },
      {
        $set: {
          language: process.env.DEFAULT_LANGUAGE === 'ar' ? 'ar' : 'en',
        },
      },
    );

    console.log(`Seeded ${connection.name}:`);
    console.log(
      `  admin@demo.local, reception@demo.local, doctor1..${doctorCount}@demo.local, patient1..${patientCount}@demo.local`,
    );
    console.log(`  password for every account: ${password}`);
    console.log(
      `  ${docs.length} appointments at 2 branches, ${completed.length} visits, ${orderCount} lab/imaging orders, ${invoiceCount} invoices (${currency}), ${insured.size} insured patients`,
    );
    console.log(
      `  ${onlineAttempts} online payment attempts on patient1's bills (paid, under review, expired, failed, pending)`,
    );
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

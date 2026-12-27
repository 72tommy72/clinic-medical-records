import type { Logger } from '@nestjs/common';
import mongoose, { type Connection, mongo } from 'mongoose';
import { runMigrations } from '../src/database/migration-runner';
import { MIGRATIONS } from '../src/database/migrations';

const { ObjectId } = mongo;
const silent = { log: () => undefined } as unknown as Logger;

/**
 * Runs the data migrations against documents shaped like the original code wrote them
 * (docs/baseline.md): accounts in `auths`, raw tokens, `appointments.date`, free-text
 * doctor availability and blood types, and duplicate patient profiles.
 */
describe('Data migrations (legacy data → current schema)', () => {
  let connection: Connection;
  let db: mongo.Db;

  const adminId = new ObjectId();
  const patientUserId = new ObjectId();
  const oldModelUserId = new ObjectId();
  const keptProfile = new ObjectId();
  const duplicateProfile = new ObjectId();
  const otherProfile = new ObjectId();
  const doctorProfile = new ObjectId();
  const appointmentId = new ObjectId();
  const visitId = new ObjectId();
  const scheduledDoctor = new ObjectId();
  const invoiceId = new ObjectId();
  const startsAt = new Date('2026-10-01T09:00:00.000Z');
  // Shaped like the release before optional emails and held result files.
  const staffId = new ObjectId();
  const twoFactorUserId = new ObjectId();
  const remindedAppointment = new ObjectId();
  const documentedVisit = new ObjectId();
  const trashedVisit = new ObjectId();
  const orphanOrder = new ObjectId();
  const keptOrder = new ObjectId();
  const fileId = new ObjectId();
  const claimInvoice = new ObjectId();
  const reminderSentAt = new Date('2026-09-30T16:00:00.000Z');

  beforeAll(async () => {
    connection = await mongoose
      .createConnection(process.env.MONGO_URI!)
      .asPromise();
    db = connection.db!;
    await db.collection('auths').insertMany([
      {
        _id: adminId,
        name: 'Old Admin',
        email: 'Admin@Clinic.com',
        password: '$2b$12$legacyhashlegacyhashlegacyhashlegacyhashlegacyhash1',
        role: 'admin',
        isConfirmed: true,
        gender: 'Male',
      },
      {
        _id: patientUserId,
        name: 'Old Patient',
        email: 'patient@clinic.com',
        password: '$2b$12$legacyhashlegacyhashlegacyhashlegacyhashlegacyhash2',
        role: 'superuser',
        activationCode: '123456',
      },
    ]);
    await db.collection('users').insertOne({
      _id: oldModelUserId,
      name: 'Written By User Model',
      email: 'other@clinic.com',
      password: '$2b$12$legacyhashlegacyhashlegacyhashlegacyhashlegacyhash3',
      role: 'patient',
    });
    await db
      .collection('tokens')
      .insertOne({ user: adminId, token: 'raw.jwt.value', isValid: true });
    await db.collection('patients').insertMany([
      {
        _id: keptProfile,
        user: patientUserId,
        bloodType: 'a pos',
        allergies: ['penicillin'],
      },
      {
        _id: duplicateProfile,
        user: patientUserId,
        allergies: ['latex', 'penicillin'],
        chronicDiseases: ['asthma'],
      },
      { _id: otherProfile, user: oldModelUserId, bloodType: 'unknown-ish' },
    ]);
    await db.collection('doctors').insertOne({
      _id: doctorProfile,
      user: new ObjectId(),
      specialization: 'Cardiology',
      availableTimes: ['Mon 10:00'],
    });
    await db.collection('appointments').insertOne({
      _id: appointmentId,
      patient: duplicateProfile,
      doctor: doctorProfile,
      date: startsAt,
      status: 'scheduled',
    });
    await db.collection('medicalvisits').insertOne({
      _id: visitId,
      patient: duplicateProfile,
      doctor: doctorProfile,
      complaint: 'Cough',
      diagnosis: 'Cold',
    });
    // Shaped like the billing release wrote them (before branches and insurance).
    await db.collection('doctors').insertOne({
      _id: scheduledDoctor,
      user: new ObjectId(),
      specialization: 'Dermatology',
      slotMinutes: 30,
      schedule: [{ dayOfWeek: 1, start: '09:00', end: '12:00' }],
      consultationFee: 30000,
      active: true,
    });
    await db.collection('invoices').insertOne({
      _id: invoiceId,
      number: 'INV-2026-000001',
      patient: keptProfile,
      lines: [
        {
          description: 'Consultation',
          quantity: 1,
          unitPrice: 30000,
          total: 30000,
        },
      ],
      subtotal: 30000,
      discount: 0,
      total: 30000,
      amountPaid: 5000,
      amountRefunded: 5000,
      status: 'partially_paid',
      currency: 'EGP',
      payments: [
        { _id: new ObjectId(), kind: 'payment', amount: 10000, method: 'cash' },
        { _id: new ObjectId(), kind: 'refund', amount: 5000, method: 'cash' },
      ],
      issuedAt: new Date(),
    });

    // The release before optional emails, held result files and claim write-offs.
    await db
      .collection('users')
      .createIndex({ email: 1 }, { unique: true, name: 'email_1' });
    await db.collection('users').insertMany([
      {
        _id: staffId,
        name: 'Desk Staff',
        email: 'desk@clinic.com',
        phone: '0100 123 4567',
        role: 'receptionist',
      },
      {
        _id: twoFactorUserId,
        name: 'Careful Doctor',
        email: 'careful@clinic.com',
        role: 'doctor',
        twoFactorEnabled: true,
      },
    ]);
    await db.collection('sessions').insertMany([
      { user: twoFactorUserId, role: 'doctor', expiresAt: new Date() },
      { user: staffId, role: 'receptionist', expiresAt: new Date() },
    ]);
    await db.collection('appointments').insertOne({
      _id: remindedAppointment,
      patient: keptProfile,
      doctor: scheduledDoctor,
      startsAt,
      endsAt: new Date(startsAt.getTime() + 30 * 60_000),
      status: 'scheduled',
      reminderSentAt,
    });
    await db
      .collection('medicalvisits')
      .createIndex(
        { appointment: 1 },
        { unique: true, sparse: true, name: 'appointment_1' },
      );
    await db.collection('medicalvisits').insertMany([
      {
        _id: documentedVisit,
        patient: keptProfile,
        doctor: scheduledDoctor,
        appointment: remindedAppointment,
        complaint: 'Rash',
        diagnosis: 'Eczema',
        deletedAt: null,
      },
      {
        _id: trashedVisit,
        patient: keptProfile,
        doctor: scheduledDoctor,
        appointment: new ObjectId(),
        complaint: 'Old',
        diagnosis: 'Old',
        deletedAt: new Date(),
      },
    ]);
    await db.collection('diagnosticorders').insertMany([
      { _id: orphanOrder, visit: new ObjectId(), items: [], status: 'ordered' },
      { _id: keptOrder, visit: documentedVisit, items: [], status: 'ordered' },
    ]);
    await db.collection('medicalfiles').insertOne({
      _id: fileId,
      patient: keptProfile,
      visit: documentedVisit,
      deletedAt: null,
    });
    await db.collection('invoices').insertOne({
      _id: claimInvoice,
      number: 'INV-2026-000002',
      patient: keptProfile,
      lines: [],
      subtotal: 10000,
      discount: 0,
      total: 10000,
      patientShare: 2000,
      amountPaid: 0,
      status: 'awaiting_insurer',
      currency: 'EGP',
      claim: { status: 'submitted', amount: 8000, paidAmount: 0 },
      issuedAt: new Date(),
    });
  });

  afterAll(async () => {
    await connection.dropDatabase();
    await connection.close();
  });

  it('applies every migration once, in order', async () => {
    const applied = await runMigrations(db, MIGRATIONS, silent);
    expect(applied).toEqual(MIGRATIONS.map((m) => m.id).sort());
    expect(await runMigrations(db, MIGRATIONS, silent)).toEqual([]);
  });

  it('moves accounts into users, keeping their ids, and drops raw tokens', async () => {
    const users = db.collection('users');
    const admin = await users.findOne({ _id: adminId });
    expect(admin).toMatchObject({
      email: 'admin@clinic.com',
      role: 'admin',
      gender: 'male',
      isConfirmed: true,
      isBlocked: false,
    });
    expect(admin?.passwordHash).toMatch(/^\$2b\$/);
    expect(admin).not.toHaveProperty('password');

    const patient = await users.findOne({ _id: patientUserId });
    expect(patient?.role).toBe('patient'); // unknown roles fall back to patient
    expect(patient).not.toHaveProperty('activationCode');

    expect(admin).toMatchObject({
      language: 'en',
      smsNotifications: true,
      twoFactorEnabled: false,
    });

    const oldModel = await users.findOne({ _id: oldModelUserId });
    expect(oldModel?.passwordHash).toMatch(/^\$2b\$/);
    expect(oldModel).not.toHaveProperty('password');

    const names = (await db.listCollections().toArray()).map((c) => c.name);
    expect(names).not.toContain('tokens');
  });

  it('reshapes appointments and doctor profiles', async () => {
    const appointment = await db
      .collection('appointments')
      .findOne({ _id: appointmentId });
    expect(appointment).not.toHaveProperty('date');
    expect(appointment?.startsAt).toEqual(startsAt);
    expect(appointment?.endsAt).toEqual(
      new Date(startsAt.getTime() + 30 * 60_000),
    );
    expect(appointment?.slotKey).toBe(
      `${doctorProfile.toHexString()}:${startsAt.toISOString()}`,
    );

    const doctor = await db
      .collection('doctors')
      .findOne({ _id: doctorProfile });
    expect(doctor).not.toHaveProperty('availableTimes');
    expect(doctor).toMatchObject({
      slotMinutes: 30,
      schedule: [],
      active: true,
      consultationFee: 0,
    });
    expect(appointment).toMatchObject({ checkedInAt: null, checkedInBy: null });
    const visit = await db
      .collection('medicalvisits')
      .findOne({ _id: visitId });
    expect(visit?.vitals).toBeNull();
  });

  it('merges duplicate patient profiles and re-points clinical records', async () => {
    const profiles = await db
      .collection('patients')
      .find({ user: patientUserId })
      .toArray();
    expect(profiles).toHaveLength(1);
    expect(profiles[0]._id).toEqual(keptProfile);
    expect(profiles[0].bloodType).toBe('A+');
    expect([...(profiles[0].allergies as string[])].sort()).toEqual([
      'latex',
      'penicillin',
    ]);
    expect(profiles[0].chronicDiseases).toEqual(['asthma']);

    const appointment = await db
      .collection('appointments')
      .findOne({ _id: appointmentId });
    const visit = await db
      .collection('medicalvisits')
      .findOne({ _id: visitId });
    expect(appointment?.patient).toEqual(keptProfile);
    expect(visit?.patient).toEqual(keptProfile);
    expect(visit?.deletedAt).toBeNull();

    const archived = await db
      .collection('patients_duplicates')
      .findOne({ _id: duplicateProfile });
    expect(archived?.mergedInto).toEqual(keptProfile);

    // The unique index the schema declares can now be created.
    await expect(
      db.collection('patients').createIndex({ user: 1 }, { unique: true }),
    ).resolves.toBeDefined();
  });

  it('adds the branch, channel, insurance and tax fields without changing behaviour', async () => {
    const doctor = await db
      .collection('doctors')
      .findOne({ _id: scheduledDoctor });
    expect(doctor?.schedule).toEqual([
      { dayOfWeek: 1, start: '09:00', end: '12:00', branch: null },
    ]);
    const appointment = await db
      .collection('appointments')
      .findOne({ _id: appointmentId });
    expect(appointment?.branch).toBeNull();
    const admin = await db.collection('users').findOne({ _id: adminId });
    expect(admin).toMatchObject({
      branch: null,
      phoneChannel: null,
      pushNotifications: true,
    });
    const patient = await db
      .collection('patients')
      .findOne({ _id: keptProfile });
    expect(patient?.insurance).toBeNull();
    const invoice = await db.collection('invoices').findOne({ _id: invoiceId });
    expect(invoice).toMatchObject({
      taxRate: 0,
      tax: 0,
      patientShare: 30000,
      coverage: null,
      claim: null,
      branch: null,
      // The refund settled 50 of it, as it did before: 300 − 50 paid − 50 = 200 owed.
      amountCredited: 5000,
      refundLock: null,
    });
    expect(invoice?.lines[0].taxable).toBe(false);
    expect(invoice?.payments[0].payer).toBe('patient');
  });

  it('makes email optional, re-documentable visits and held files possible, and drops orphan orders', async () => {
    const users = db.collection('users');
    const emailIndex = (await users.indexes()).find(
      (i) => i.name === 'email_1',
    );
    // Dropped for `npm run db:indexes` to recreate as unique + sparse.
    expect(emailIndex === undefined || emailIndex.sparse === true).toBe(true);
    expect(await users.findOne({ _id: staffId })).toMatchObject({
      phoneE164: '+201001234567',
      scheduleAlerts: true,
    });
    const visitIndex = (await db.collection('medicalvisits').indexes()).find(
      (i) => i.name === 'appointment_1',
    );
    expect(visitIndex?.unique ?? false).toBe(false);
    const documented = await db
      .collection('medicalvisits')
      .findOne({ _id: documentedVisit });
    expect(documented?.appointmentKey).toEqual(remindedAppointment);
    // A trashed visit no longer holds its appointment.
    const trashed = await db
      .collection('medicalvisits')
      .findOne({ _id: trashedVisit });
    expect(trashed?.appointmentKey).toBeUndefined();
    const reminded = await db
      .collection('appointments')
      .findOne({ _id: remindedAppointment });
    expect(reminded).toMatchObject({
      cancelledByRole: null,
      branchChangedAt: null,
      reminderPhoneSentAt: reminderSentAt,
    });
    expect(
      await db.collection('diagnosticorders').findOne({ _id: orphanOrder }),
    ).toBeNull();
    expect(
      await db.collection('diagnosticorders').findOne({ _id: keptOrder }),
    ).not.toBeNull();
    expect(
      (await db.collection('medicalfiles').findOne({ _id: fileId }))
        ?.heldForOrder,
    ).toBeNull();
    const claim = await db
      .collection('invoices')
      .findOne({ _id: claimInvoice });
    expect(claim?.claim).toMatchObject({
      writtenOffAmount: 0,
      writtenOffToPatient: false,
      writtenOffAt: null,
    });
    const sessions = await db.collection('sessions').find({}).toArray();
    expect(
      sessions.find((s) => String(s.user) === String(twoFactorUserId))
        ?.twoFactorVerified,
    ).toBe(true);
    expect(
      sessions.find((s) => String(s.user) === String(staffId))
        ?.twoFactorVerified,
    ).toBe(false);
  });

  it('keeps unrecognized blood types aside instead of losing them', async () => {
    const other = await db
      .collection('patients')
      .findOne({ _id: otherProfile });
    expect(other?.bloodType).toBeNull();
    expect(other?.bloodTypeLegacy).toBe('unknown-ish');
  });

  it('stops with a clear message on duplicate doctor profiles', async () => {
    const user = new ObjectId();
    await db.collection('doctors').insertMany([
      { user, specialization: 'A' },
      { user, specialization: 'B' },
    ]);
    const migration = MIGRATIONS.find(
      (m) => m.id === '20260925-03-one-profile-per-account',
    )!;
    await expect(migration.up(db)).rejects.toThrow(/Duplicate doctor profiles/);
  });
});

import { AppointmentStatus } from '../src/modules/appointments/schemas/appointment.schema';
import { Factory, SignedIn, slotAt } from './utils/factories';
import { API, bearer, createTestApp, TestContext } from './utils/test-app';

describe('Patient records (e2e)', () => {
  let ctx: TestContext;
  let f: Factory;
  let admin: SignedIn;
  let doctor: SignedIn;
  let otherDoctor: SignedIn;
  let patient: SignedIn;

  beforeAll(async () => {
    ctx = await createTestApp();
    f = new Factory(ctx);
    [admin, doctor, otherDoctor, patient] = await Promise.all([
      f.admin(),
      f.doctor('Dr Care'),
      f.doctor('Dr Elsewhere'),
      f.patient('Nadia Hassan'),
    ]);
  });

  afterAll(() => ctx.close());

  it('patients read and update their own medical profile', async () => {
    const me = await ctx
      .http()
      .get(`${API}/patients/me`)
      .set(bearer(patient.token))
      .expect(200);
    expect(me.body).toMatchObject({
      id: patient.patientId,
      name: 'Nadia Hassan',
      allergies: [],
    });

    const res = await ctx
      .http()
      .patch(`${API}/patients/me`)
      .set(bearer(patient.token))
      .send({
        bloodType: 'O+',
        allergies: ['Penicillin'],
        emergencyContact: {
          name: 'Omar Hassan',
          phone: '+201234567890',
          relation: 'Brother',
        },
      })
      .expect(200);
    expect(res.body).toMatchObject({
      bloodType: 'O+',
      allergies: ['Penicillin'],
      emergencyContact: { name: 'Omar Hassan', relation: 'Brother' },
    });
    await ctx
      .http()
      .patch(`${API}/patients/me`)
      .set(bearer(patient.token))
      .send({ bloodType: 'Z+' })
      .expect(400);
    await ctx
      .http()
      .patch(`${API}/patients/me`)
      .set(bearer(patient.token))
      .send({ user: admin.userId })
      .expect(400);
  });

  it('patient profiles are not public any more (regression)', async () => {
    await ctx.http().get(`${API}/patients`).expect(401);
    await ctx.http().get(`${API}/patients/${patient.patientId}`).expect(401);
    await ctx
      .http()
      .get(`${API}/patients`)
      .set(bearer(patient.token))
      .expect(403);
  });

  it('only a treating doctor or an admin reads or updates a patient', async () => {
    await ctx
      .http()
      .get(`${API}/patients/${patient.patientId}`)
      .set(bearer(doctor.token))
      .expect(404);
    await f.visit(patient, doctor);
    await ctx
      .http()
      .get(`${API}/patients/${patient.patientId}`)
      .set(bearer(doctor.token))
      .expect(200);
    await ctx
      .http()
      .get(`${API}/patients/${patient.patientId}`)
      .set(bearer(otherDoctor.token))
      .expect(404);
    await ctx
      .http()
      .get(`${API}/patients/${patient.patientId}`)
      .set(bearer(admin.token))
      .expect(200);

    const res = await ctx
      .http()
      .patch(`${API}/patients/${patient.patientId}`)
      .set(bearer(doctor.token))
      .send({ chronicDiseases: ['Asthma'] })
      .expect(200);
    expect(res.body.chronicDiseases).toEqual(['Asthma']);
    await ctx
      .http()
      .patch(`${API}/patients/${patient.patientId}`)
      .set(bearer(otherDoctor.token))
      .send({ chronicDiseases: [] })
      .expect(404);
  });

  it('a no-show does not make a doctor the treating doctor', async () => {
    const [absent, noShowDoctor] = await Promise.all([
      f.patient('Never Came'),
      f.doctor('Dr Waited'),
    ]);
    await f.pastAppointment(absent, noShowDoctor, 3, AppointmentStatus.NoShow);
    await ctx
      .http()
      .get(`${API}/patients/${absent.patientId}/history`)
      .set(bearer(noShowDoctor.token))
      .expect(404);
    // A scheduled appointment does (the doctor prepares for the visit).
    await f.book(absent, noShowDoctor, slotAt(2, 11));
    await ctx
      .http()
      .get(`${API}/patients/${absent.patientId}/history`)
      .set(bearer(noShowDoctor.token))
      .expect(200);
  });

  it('history groups each visit with its prescriptions and files, newest first', async () => {
    const older = await f.visit(patient, doctor, 'Older diagnosis');
    const newer = await f.visit(patient, doctor, 'Newer diagnosis');
    await f.prescription(doctor, newer);
    await f.file(doctor, newer);

    const own = await ctx
      .http()
      .get(`${API}/patients/me/history`)
      .set(bearer(patient.token))
      .expect(200);
    const byId = new Map(own.body.data.map((e: { id: string }) => [e.id, e]));
    expect(byId.get(newer)).toMatchObject({
      diagnosis: 'Newer diagnosis',
      prescriptions: [
        expect.objectContaining({ medicationName: 'Cetirizine' }),
      ],
      files: [expect.objectContaining({ kind: 'pdf' })],
    });
    expect(byId.get(older)).toMatchObject({ prescriptions: [], files: [] });
    const ids = own.body.data.map((e: { id: string }) => e.id);
    expect(ids.indexOf(newer)).toBeLessThan(ids.indexOf(older));

    const staff = await ctx
      .http()
      .get(`${API}/patients/${patient.patientId}/history`)
      .query({ limit: 1 })
      .set(bearer(doctor.token))
      .expect(200);
    expect(staff.body.data).toHaveLength(1);
    expect(staff.body.meta.total).toBe(own.body.meta.total);
    await ctx
      .http()
      .get(`${API}/patients/${patient.patientId}/history`)
      .set(bearer(otherDoctor.token))
      .expect(404);
  });

  it('search: admins see every patient, doctors only the patients they treat', async () => {
    const unrelated = await f.patient('Nadia Unrelated');
    const adminSearch = await ctx
      .http()
      .get(`${API}/patients`)
      .query({ search: 'nadia' })
      .set(bearer(admin.token))
      .expect(200);
    expect(adminSearch.body.data.map((p: { id: string }) => p.id)).toEqual(
      expect.arrayContaining([patient.patientId, unrelated.patientId]),
    );

    const doctorSearch = await ctx
      .http()
      .get(`${API}/patients`)
      .query({ search: 'nadia' })
      .set(bearer(doctor.token))
      .expect(200);
    expect(doctorSearch.body.data.map((p: { id: string }) => p.id)).toEqual([
      patient.patientId,
    ]);
  });

  it('treats regex characters in search literally', async () => {
    const res = await ctx
      .http()
      .get(`${API}/patients`)
      .query({ search: '.*' })
      .set(bearer(admin.token))
      .expect(200);
    expect(res.body.meta.total).toBe(0);
  });

  it('every read of patient data is written to the audit log', async () => {
    await ctx
      .http()
      .get(`${API}/patients/${patient.patientId}`)
      .set(bearer(admin.token))
      .expect(200);
    const logs = await ctx
      .http()
      .get(`${API}/admin/audit-logs`)
      .query({
        patientId: patient.patientId,
        entity: 'patient',
        action: 'read',
      })
      .set(bearer(admin.token))
      .expect(200);
    expect(logs.body.meta.total).toBeGreaterThan(0);
    expect(logs.body.data[0]).toMatchObject({
      actorRole: 'admin',
      patientId: patient.patientId,
    });
    expect(logs.body.data[0].requestId).toBeTruthy();
  });
});

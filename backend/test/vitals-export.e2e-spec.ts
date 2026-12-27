import { Language } from '../src/modules/users/schemas/user.schema';
import { Factory, SignedIn } from './utils/factories';
import { API, bearer, createTestApp, TestContext } from './utils/test-app';

describe('Vital signs and record export (e2e)', () => {
  let ctx: TestContext;
  let f: Factory;
  let admin: SignedIn;
  let doctor: SignedIn;
  let otherDoctor: SignedIn;
  let desk: SignedIn;
  let patient: SignedIn;

  beforeAll(async () => {
    ctx = await createTestApp();
    f = new Factory(ctx);
    [admin, doctor, otherDoctor, desk, patient] = await Promise.all([
      f.admin(),
      f.doctor('Dr Vitals'),
      f.doctor('Dr Outsider'),
      f.receptionist(),
      f.patient('Vital Patient'),
    ]);
  });

  afterAll(() => ctx.close());

  const recordVisit = async (
    vitals: Record<string, number> | undefined,
    hoursAgo: number,
    status: number,
  ) => {
    const appointmentId = await f.pastAppointment(patient, doctor, hoursAgo);
    return ctx
      .http()
      .post(`${API}/appointments/${appointmentId}/visit`)
      .set(bearer(doctor.token))
      .send({ complaint: 'Headache', diagnosis: 'Hypertension', vitals })
      .expect(status);
  };

  describe('vitals', () => {
    it('are recorded with the visit, validated, and returned with a computed BMI', async () => {
      const res = await recordVisit(
        {
          systolic: 150,
          diastolic: 95,
          heartRate: 88,
          temperatureC: 37.2,
          oxygenSaturation: 97,
          weightKg: 82.5,
          heightCm: 178,
        },
        30,
        201,
      );
      expect(res.body.vitals).toEqual({
        systolic: 150,
        diastolic: 95,
        heartRate: 88,
        temperatureC: 37.2,
        oxygenSaturation: 97,
        weightKg: 82.5,
        heightCm: 178,
        bmi: 26,
      });

      await recordVisit({ systolic: 400 }, 29, 400);
      await recordVisit({ systolic: 80, diastolic: 120 }, 28, 400);
      await recordVisit({ temperatureC: 37.25 }, 27, 400);

      // A refused attempt leaves the appointment open for a corrected one.
      const appointmentId = await f.pastAppointment(patient, doctor, 26);
      const visitUrl = `${API}/appointments/${appointmentId}/visit`;
      await ctx
        .http()
        .post(visitUrl)
        .set(bearer(doctor.token))
        .send({
          complaint: 'Headache',
          diagnosis: 'x',
          vitals: [{ systolic: 120 }],
        })
        .expect(400); // an array is not a set of vitals
      const still = await ctx
        .http()
        .get(`${API}/appointments/${appointmentId}`)
        .set(bearer(doctor.token))
        .expect(200);
      expect(still.body.status).toBe('scheduled');
      const noVitals = await ctx
        .http()
        .post(visitUrl)
        .set(bearer(doctor.token))
        .send({ complaint: 'Headache', diagnosis: 'Tension headache' })
        .expect(201);
      expect(noVitals.body.vitals).toBeNull();
    });

    it('can be corrected by the author', async () => {
      const visit = await recordVisit(
        { systolic: 130, diastolic: 85 },
        25,
        201,
      );
      const updated = await ctx
        .http()
        .patch(`${API}/medical-visits/${visit.body.id}`)
        .set(bearer(doctor.token))
        .send({ vitals: { systolic: 128, diastolic: 84, heartRate: 70 } })
        .expect(200);
      expect(updated.body.vitals).toMatchObject({
        systolic: 128,
        heartRate: 70,
        bmi: null,
      });
    });

    it('show a trend, newest first, to the patient and treating doctors only', async () => {
      const mine = await ctx
        .http()
        .get(`${API}/patients/me/vitals`)
        .set(bearer(patient.token))
        .expect(200);
      expect(mine.body.data.length).toBe(2); // visits without vitals are skipped
      expect(new Date(mine.body.data[0].recordedAt).getTime()).toBeGreaterThan(
        new Date(mine.body.data[1].recordedAt).getTime(),
      );
      expect(mine.body.data[0].doctor.name).toBe('Dr Vitals');

      await ctx
        .http()
        .get(`${API}/patients/${patient.patientId}/vitals`)
        .set(bearer(doctor.token))
        .expect(200);
      await ctx
        .http()
        .get(`${API}/patients/${patient.patientId}/vitals`)
        .set(bearer(otherDoctor.token))
        .expect(404);
      await ctx
        .http()
        .get(`${API}/patients/${patient.patientId}/vitals`)
        .set(bearer(desk.token))
        .expect(403);
      await ctx
        .http()
        .get(`${API}/patients/${'0'.repeat(24)}/vitals`)
        .set(bearer(admin.token))
        .expect(404);
    });
  });

  describe('export', () => {
    it('gives the patient a print-ready page of the whole record', async () => {
      const visit = (
        await ctx
          .http()
          .get(`${API}/patients/me/history`)
          .set(bearer(patient.token))
          .expect(200)
      ).body.data[0] as { id: string };
      await f.prescription(doctor, visit.id);
      await recordVisit({ systolic: 171 }, 20, 201); // one value on its own
      await ctx
        .http()
        .patch(`${API}/patients/me`)
        .set(bearer(patient.token))
        .send({ allergies: ['<script>alert(1)</script>'] })
        .expect(200);

      const res = await ctx
        .http()
        .get(`${API}/patients/me/export`)
        .set(bearer(patient.token))
        .expect(200);
      expect(res.headers['content-type']).toMatch(/text\/html/);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.text).toContain('Medical record');
      expect(res.text).toContain('Vital Patient');
      expect(res.text).toContain('Hypertension');
      expect(res.text).toContain('Blood pressure 150/95 mmHg');
      expect(res.text).toContain('Blood pressure 171/— mmHg');
      expect(res.text).toContain('Cetirizine');
      expect(res.text).not.toContain('<script>alert(1)</script>');
      expect(res.text).toContain('&lt;script&gt;');
    });

    it('as JSON, and in Arabic for Arabic-speaking patients', async () => {
      const json = await ctx
        .http()
        .get(`${API}/patients/me/export`)
        .query({ format: 'json' })
        .set(bearer(patient.token))
        .expect(200);
      expect(json.headers['content-disposition']).toMatch(
        /attachment; filename="medical-record-\d{4}-\d{2}-\d{2}\.json"/,
      );
      expect(json.body.patient.name).toBe('Vital Patient');
      expect(json.body.visits.length).toBeGreaterThanOrEqual(3);
      expect(json.body.appointments.length).toBeGreaterThanOrEqual(3);
      expect(json.body.truncated).toEqual({
        visits: false,
        appointments: false,
      });

      const arabic = await f.patient('مريض عربي', {
        language: Language.Arabic,
      });
      const page = await ctx
        .http()
        .get(`${API}/patients/me/export`)
        .set(bearer(arabic.token))
        .expect(200);
      expect(page.text).toContain('dir="rtl"');
      expect(page.text).toContain('الملف الطبي');
    });

    it('admins can export on request; doctors and the front desk cannot; exports are audited', async () => {
      await ctx
        .http()
        .get(`${API}/patients/${patient.patientId}/export`)
        .set(bearer(admin.token))
        .expect(200);
      for (const token of [doctor.token, desk.token, patient.token]) {
        await ctx
          .http()
          .get(`${API}/patients/${patient.patientId}/export`)
          .set(bearer(token))
          .expect(403);
      }
      const logs = await ctx
        .http()
        .get(`${API}/admin/audit-logs`)
        .query({ patientId: patient.patientId, action: 'export' })
        .set(bearer(admin.token))
        .expect(200);
      expect(logs.body.data.length).toBeGreaterThanOrEqual(3);
    });
  });
});

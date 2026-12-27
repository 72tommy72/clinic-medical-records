import { DateTime } from 'luxon';
import { AppointmentStatus } from '../src/modules/appointments/schemas/appointment.schema';
import { Factory, SignedIn, slotAt, ZONE } from './utils/factories';
import { API, bearer, createTestApp, TestContext } from './utils/test-app';

describe('Appointments (e2e)', () => {
  let ctx: TestContext;
  let f: Factory;
  let admin: SignedIn;
  let doctor: SignedIn;

  beforeAll(async () => {
    ctx = await createTestApp();
    f = new Factory(ctx);
    admin = await f.admin();
    doctor = await f.doctor('Dr Slots', { specialization: 'Cardiology' });
  });

  afterAll(() => ctx.close());

  const book = (who: SignedIn, body: Record<string, unknown>) =>
    ctx.http().post(`${API}/appointments`).set(bearer(who.token)).send(body);

  describe('slots', () => {
    it('lists a day of slots publicly and marks booked ones unavailable', async () => {
      const patient = await f.patient();
      const date = DateTime.now().setZone(ZONE).plus({ days: 3 }).toISODate()!;
      await f.book(patient, doctor, slotAt(3, 10));
      const res = await ctx
        .http()
        .get(`${API}/doctors/${doctor.doctorId}/slots`)
        .query({ date })
        .expect(200);
      expect(res.body).toMatchObject({
        doctorId: doctor.doctorId,
        date,
        timezone: ZONE,
        slotMinutes: 30,
      });
      expect(res.body.slots).toHaveLength(24); // 08:00–20:00 in 30-minute slots
      const tenOClock = res.body.slots.find(
        (s: { startsAt: string }) =>
          new Date(s.startsAt).getTime() === slotAt(3, 10).getTime(),
      );
      expect(tenOClock.available).toBe(false);
      expect(
        res.body.slots.filter((s: { available: boolean }) => s.available),
      ).toHaveLength(23);
    });

    it('returns no slots on a day off', async () => {
      const partTimer = await f.doctor('Dr Monday', {
        schedule: [{ dayOfWeek: 1, start: '09:00', end: '12:00' }],
      });
      let day = DateTime.now().setZone(ZONE).plus({ days: 1 });
      while (day.weekday === 1) day = day.plus({ days: 1 });
      const res = await ctx
        .http()
        .get(`${API}/doctors/${partTimer.doctorId}/slots`)
        .query({ date: day.toISODate() })
        .expect(200);
      expect(res.body.slots).toEqual([]);
    });

    it('validates the date format', async () => {
      await ctx
        .http()
        .get(`${API}/doctors/${doctor.doctorId}/slots`)
        .query({ date: '2026/01/01' })
        .expect(400);
    });
  });

  describe('booking', () => {
    it('books a free slot for the calling patient (patient taken from the token, not the body)', async () => {
      const patient = await f.patient('Booker');
      const other = await f.patient('Someone Else');
      const res = await book(patient, {
        doctorId: doctor.doctorId,
        startsAt: slotAt(4, 9).toISOString(),
        reason: 'Chest pain',
        patientId: other.patientId, // ignored for patients
      }).expect(201);
      expect(res.body).toMatchObject({
        status: 'scheduled',
        reason: 'Chest pain',
        patient: { id: patient.patientId, name: 'Booker' },
        doctor: {
          id: doctor.doctorId,
          name: 'Dr Slots',
          specialization: 'Cardiology',
        },
      });
    });

    it('prevents double booking of a slot (409), even for simultaneous requests', async () => {
      const [a, b, c] = await Promise.all([
        f.patient(),
        f.patient(),
        f.patient(),
      ]);
      const startsAt = slotAt(5, 11).toISOString();
      const results = await Promise.all(
        [a, b, c].map((p) => book(p, { doctorId: doctor.doctorId, startsAt })),
      );
      expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    });

    it('frees the slot when the appointment is cancelled', async () => {
      const [a, b] = await Promise.all([f.patient(), f.patient()]);
      const startsAt = slotAt(6, 12);
      const first = await f.book(a, doctor, startsAt);
      await ctx
        .http()
        .post(`${API}/appointments/${first.id}/cancel`)
        .set(bearer(a.token))
        .send({})
        .expect(200);
      await f.book(b, doctor, startsAt);
    });

    it('rejects times that are not a slot, in the past, or too far ahead', async () => {
      const patient = await f.patient();
      await book(patient, {
        doctorId: doctor.doctorId,
        startsAt: slotAt(4, 9, 10).toISOString(),
      }).expect(400);
      await book(patient, {
        doctorId: doctor.doctorId,
        startsAt: slotAt(4, 21).toISOString(),
      }).expect(400);
      await book(patient, {
        doctorId: doctor.doctorId,
        startsAt: slotAt(-1, 10).toISOString(),
      }).expect(400);
      await book(patient, {
        doctorId: doctor.doctorId,
        startsAt: slotAt(120, 10).toISOString(),
      }).expect(400);
    });

    it('stops a patient from holding two appointments at the same time', async () => {
      const patient = await f.patient();
      const otherDoctor = await f.doctor('Dr Other');
      await f.book(patient, doctor, slotAt(7, 15));
      const res = await book(patient, {
        doctorId: otherDoctor.doctorId,
        startsAt: slotAt(7, 15).toISOString(),
      }).expect(409);
      expect(res.body.message).toMatch(/already has an appointment/);
    });

    it('lets admins book for a patient, and forbids doctors from booking', async () => {
      const patient = await f.patient();
      await book(admin, {
        doctorId: doctor.doctorId,
        startsAt: slotAt(8, 9).toISOString(),
      }).expect(400);
      const res = await book(admin, {
        doctorId: doctor.doctorId,
        startsAt: slotAt(8, 9).toISOString(),
        patientId: patient.patientId,
      }).expect(201);
      expect(res.body.patient.id).toBe(patient.patientId);
      await book(doctor, {
        doctorId: doctor.doctorId,
        startsAt: slotAt(8, 10).toISOString(),
      }).expect(403);
    });

    it('does not book with a blocked (inactive) doctor', async () => {
      const patient = await f.patient();
      const leaving = await f.doctor('Dr Leaving');
      await ctx
        .http()
        .patch(`${API}/admin/users/${leaving.userId}/block`)
        .set(bearer(admin.token))
        .send({ blocked: true })
        .expect(200);
      await book(patient, {
        doctorId: leaving.doctorId,
        startsAt: slotAt(4, 9).toISOString(),
      }).expect(400);
    });
  });

  describe('listing and reading', () => {
    it('returns data, not {} (regression: un-awaited promises) and scopes lists to the caller', async () => {
      const mine = await f.patient();
      const theirs = await f.patient();
      await f.book(mine, doctor, slotAt(9, 9));
      await f.book(theirs, doctor, slotAt(9, 10));

      const own = await ctx
        .http()
        .get(`${API}/appointments`)
        .set(bearer(mine.token))
        .expect(200);
      expect(own.body.meta.total).toBe(1);
      expect(own.body.data[0].patient.id).toBe(mine.patientId);

      const doctorView = await ctx
        .http()
        .get(`${API}/appointments`)
        .query({
          from: slotAt(9, 0).toISOString(),
          to: slotAt(10, 0).toISOString(),
        })
        .set(bearer(doctor.token))
        .expect(200);
      expect(
        doctorView.body.data.map(
          (a: { patient: { id: string } }) => a.patient.id,
        ),
      ).toEqual([mine.patientId, theirs.patientId]);
    });

    it("hides other patients' appointments behind 404", async () => {
      const [owner, stranger] = await Promise.all([f.patient(), f.patient()]);
      const appt = await f.book(owner, doctor, slotAt(10, 9));
      await ctx
        .http()
        .get(`${API}/appointments/${appt.id}`)
        .set(bearer(stranger.token))
        .expect(404);
      await ctx
        .http()
        .get(`${API}/appointments/${appt.id}`)
        .set(bearer(owner.token))
        .expect(200);
      await ctx.http().get(`${API}/appointments/${appt.id}`).expect(401);
    });

    it('paginates with a bounded page size', async () => {
      await ctx
        .http()
        .get(`${API}/appointments`)
        .query({ limit: 101 })
        .set(bearer(admin.token))
        .expect(400);
      const res = await ctx
        .http()
        .get(`${API}/appointments`)
        .query({ limit: 2 })
        .set(bearer(admin.token))
        .expect(200);
      expect(res.body.data.length).toBeLessThanOrEqual(2);
      expect(res.body.meta).toMatchObject({ page: 1, limit: 2 });
    });
  });

  describe('lifecycle', () => {
    it('reschedules to another free slot and keeps the old one free', async () => {
      const [patient, other] = await Promise.all([f.patient(), f.patient()]);
      const appt = await f.book(patient, doctor, slotAt(11, 9));
      const res = await ctx
        .http()
        .patch(`${API}/appointments/${appt.id}`)
        .set(bearer(patient.token))
        .send({ startsAt: slotAt(11, 10).toISOString(), reason: 'Moved' })
        .expect(200);
      expect(new Date(res.body.startsAt).getTime()).toBe(
        slotAt(11, 10).getTime(),
      );
      await f.book(other, doctor, slotAt(11, 9));
    });

    it('enforces the online cancellation cut-off for patients but not for doctors or admins', async () => {
      const patient = await f.patient();
      const soon = DateTime.now().setZone(ZONE).plus({ hours: 1 });
      // pick the next half-hour slot inside the working window
      let start = soon.set({
        minute: soon.minute < 30 ? 30 : 0,
        second: 0,
        millisecond: 0,
      });
      if (soon.minute >= 30) start = start.plus({ hours: 1 });
      if (start.hour < 8 || start.hour >= 20) return; // outside the test doctor's hours; covered elsewhere
      const appt = await f.book(patient, doctor, start.toJSDate());
      const res = await ctx
        .http()
        .post(`${API}/appointments/${appt.id}/cancel`)
        .set(bearer(patient.token))
        .send({})
        .expect(400);
      expect(res.body.message).toMatch(/too late/);
      await ctx
        .http()
        .post(`${API}/appointments/${appt.id}/cancel`)
        .set(bearer(doctor.token))
        .send({ reason: 'Doctor unavailable' })
        .expect(200);
    });

    it('only completes or marks no-show once the appointment has started, and only once', async () => {
      const patient = await f.patient();
      const future = await f.book(patient, doctor, slotAt(12, 9));
      await ctx
        .http()
        .post(`${API}/appointments/${future.id}/complete`)
        .set(bearer(doctor.token))
        .expect(400);
      await ctx
        .http()
        .post(`${API}/appointments/${future.id}/complete`)
        .set(bearer(patient.token))
        .expect(403);

      const pastId = await f.pastAppointment(patient, doctor, 3);
      const done = await ctx
        .http()
        .post(`${API}/appointments/${pastId}/no-show`)
        .set(bearer(doctor.token))
        .expect(200);
      expect(done.body.status).toBe(AppointmentStatus.NoShow);
      await ctx
        .http()
        .post(`${API}/appointments/${pastId}/complete`)
        .set(bearer(doctor.token))
        .expect(409);
    });

    it("other doctors cannot act on an appointment that isn't theirs", async () => {
      const patient = await f.patient();
      const otherDoctor = await f.doctor('Dr Nosy');
      const pastId = await f.pastAppointment(patient, doctor, 4);
      await ctx
        .http()
        .post(`${API}/appointments/${pastId}/complete`)
        .set(bearer(otherDoctor.token))
        .expect(404);
    });

    it('lets admins move appointments to the trash and restore them', async () => {
      const patient = await f.patient();
      const appt = await f.book(patient, doctor, slotAt(13, 9));
      await ctx
        .http()
        .delete(`${API}/appointments/${appt.id}`)
        .set(bearer(patient.token))
        .expect(403);
      await ctx
        .http()
        .delete(`${API}/appointments/${appt.id}`)
        .set(bearer(admin.token))
        .expect(204);
      await ctx
        .http()
        .get(`${API}/appointments/${appt.id}`)
        .set(bearer(patient.token))
        .expect(404);

      const trash = await ctx
        .http()
        .get(`${API}/admin/trash`)
        .query({ entity: 'appointments' })
        .set(bearer(admin.token))
        .expect(200);
      const entry = (
        trash.body.data as Array<{
          id: string;
          deletedAt: string;
          deletedBy: { id: string; name: string } | null;
        }>
      ).find((a) => a.id === appt.id);
      expect(entry?.deletedAt).toEqual(expect.any(String));
      expect(entry?.deletedBy).toEqual({
        id: admin.userId,
        name: expect.any(String),
      });
      await ctx
        .http()
        .post(`${API}/admin/trash/appointments/${appt.id}/restore`)
        .set(bearer(admin.token))
        .expect(200);
      await ctx
        .http()
        .get(`${API}/appointments/${appt.id}`)
        .set(bearer(patient.token))
        .expect(200);
    });
  });
});

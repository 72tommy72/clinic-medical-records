import {
  Factory,
  OPEN_EVERY_DAY,
  PASSWORD,
  SignedIn,
  slotAt,
} from './utils/factories';
import {
  API,
  bearer,
  createTestApp,
  eventually,
  TestContext,
} from './utils/test-app';

const dateOf = (d: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(d);

/**
 * Accounts without email, account fixes by the desk and admins, and the schedule
 * changes that strand appointments: blocking a doctor, clinic closures, edited time
 * off, new weekly hours, and the alerts and notices around them.
 */
describe('Accounts and schedule changes (e2e)', () => {
  let ctx: TestContext;
  let f: Factory;
  let admin: SignedIn;
  let desk: SignedIn;

  beforeAll(async () => {
    ctx = await createTestApp();
    f = new Factory(ctx);
    [admin, desk] = await Promise.all([f.admin('Ops Admin'), f.receptionist()]);
  });

  afterAll(() => ctx.close());

  const http = () => ctx.http();
  const appointment = (id: string, token = admin.token) =>
    http()
      .get(`${API}/appointments/${id}`)
      .set(bearer(token))
      .expect(200)
      .then((r) => r.body as { status: string; cancellationReason: string });

  describe('patients without email', () => {
    it('are registered, found by phone, booked, and invited once an email is added', async () => {
      const doctor = await f.doctor('Dr Walk-in');
      const created = await http()
        .post(`${API}/reception/patients`)
        .set(bearer(desk.token))
        .send({ name: 'Am Saber', phone: '0101 234 5678' })
        .expect(201);
      expect(created.body).toMatchObject({
        email: null,
        inviteSent: false,
        accountActivated: false,
      });
      const id = created.body.id as string;
      for (const search of ['01012345', '+2010123', '2010123'])
        await http()
          .get(`${API}/reception/patients`)
          .query({ search })
          .set(bearer(desk.token))
          .expect(200)
          .expect((r) =>
            expect(r.body.data.map((p: { id: string }) => p.id)).toContain(id),
          );
      await http()
        .post(`${API}/reception/patients/${id}/invite`)
        .set(bearer(desk.token))
        .expect(400);
      await http()
        .post(`${API}/appointments`)
        .set(bearer(desk.token))
        .send({
          patientId: id,
          doctorId: doctor.doctorId,
          startsAt: slotAt(2, 10).toISOString(),
        })
        .expect(201);

      const email = f.email('walkin');
      const updated = await http()
        .patch(`${API}/reception/patients/${id}`)
        .set(bearer(desk.token))
        .send({ email, name: 'Am Saber Ali' })
        .expect(200);
      expect(updated.body).toMatchObject({
        email,
        name: 'Am Saber Ali',
        inviteSent: true,
      });
      await http()
        .post(`${API}/reception/patients/${id}/invite`)
        .set(bearer(desk.token))
        .expect(200, { inviteSent: true });
      await http()
        .post(`${API}/auth/reset-password`)
        .send({ email, code: ctx.mail.codeFor(email), newPassword: PASSWORD })
        .expect(200);
      await f.login(email);
      // Once the patient uses the account, only an admin changes its email.
      await http()
        .patch(`${API}/reception/patients/${id}`)
        .set(bearer(desk.token))
        .send({ email: f.email('other') })
        .expect(403);
      await http()
        .post(`${API}/reception/patients/${id}/invite`)
        .set(bearer(desk.token))
        .expect(409);
      // Their phone can still be corrected.
      await http()
        .patch(`${API}/reception/patients/${id}`)
        .set(bearer(desk.token))
        .send({ phone: '01111111111' })
        .expect(200)
        .expect((r) => expect(r.body.phone).toBe('01111111111'));
    });
  });

  describe('admin account fixes', () => {
    it('changes an email in use: the old address is told and the sessions end', async () => {
      const patient = await f.patient('Moving Email');
      const fresh = f.email('moved');
      const user = await http()
        .get(`${API}/admin/users/${patient.userId}`)
        .set(bearer(admin.token))
        .expect(200);
      expect(user.body.patientId).toBe(patient.patientId);
      const before = ctx.mail.sent.length;
      await http()
        .patch(`${API}/admin/users/${patient.userId}`)
        .set(bearer(admin.token))
        .send({ email: fresh })
        .expect(200)
        .expect((r) => expect(r.body.email).toBe(fresh));
      expect(
        ctx.mail.sent.slice(before).some((m) => m.to === patient.email),
      ).toBe(true);
      await http()
        .get(`${API}/users/me`)
        .set(bearer(patient.token))
        .expect(401);
      await f.login(fresh);
      await http()
        .patch(`${API}/admin/users/${patient.userId}`)
        .set(bearer(admin.token))
        .send({ email: admin.email })
        .expect(409);
    });

    it('creates admins only with the acting admin’s password, and signs users out on request', async () => {
      await http()
        .post(`${API}/admin/admins`)
        .set(bearer(admin.token))
        .send({ name: 'Second Admin', email: f.email('adm'), password: 'nope' })
        .expect(403);
      const created = await http()
        .post(`${API}/admin/admins`)
        .set(bearer(admin.token))
        .send({
          name: 'Second Admin',
          email: f.email('adm'),
          password: PASSWORD,
        })
        .expect(201);
      expect(created.body).toMatchObject({ role: 'admin', inviteSent: true });

      const user = await f.patient('Lost Phone');
      await f.login(user.email);
      const revoked = await http()
        .post(`${API}/admin/users/${user.userId}/sessions/revoke`)
        .set(bearer(admin.token))
        .expect(200);
      expect(revoked.body.revoked).toBe(2);
      await http().get(`${API}/users/me`).set(bearer(user.token)).expect(401);
      await http()
        .post(`${API}/admin/users/${admin.userId}/sessions/revoke`)
        .set(bearer(admin.token))
        .expect(400);
    });

    it('blocks a doctor with upcoming appointments only once they are dealt with', async () => {
      const doctor = await f.doctor('Dr Leaving');
      const patient = await f.patient('Booked With Leaver');
      const booked = await f.book(patient, doctor, slotAt(3, 10));
      const block = (body: Record<string, unknown>) =>
        http()
          .patch(`${API}/admin/users/${doctor.userId}/block`)
          .set(bearer(admin.token))
          .send(body);
      const refused = await block({ blocked: true }).expect(409);
      expect(
        refused.body.details.conflicts.map((a: { id: string }) => a.id),
      ).toEqual([booked.id]);
      await block({
        blocked: true,
        cancelAppointments: true,
        reason: 'Dr Leaving has left the clinic',
      }).expect(200);
      const after = await appointment(booked.id);
      expect(after.status).toBe('cancelled');
      expect(ctx.mail.lastTo(patient.email)?.subject).toMatch(/cancelled/);
    });
  });

  describe('clinic closures', () => {
    it('closes the clinic for everyone, refusing or cancelling the appointments inside', async () => {
      const doctor = await f.doctor('Dr Holiday');
      const patient = await f.patient('Holiday Booking');
      const booked = await f.book(patient, doctor, slotAt(6, 11));
      const period = {
        startsAt: slotAt(6, 0).toISOString(),
        endsAt: slotAt(7, 0).toISOString(),
        reason: 'National holiday',
      };
      await http()
        .post(`${API}/clinic/closures`)
        .set(bearer(desk.token))
        .send(period)
        .expect(403);
      const refused = await http()
        .post(`${API}/clinic/closures`)
        .set(bearer(admin.token))
        .send(period)
        .expect(409);
      expect(refused.body.details.conflicts[0].id).toBe(booked.id);
      const closure = await http()
        .post(`${API}/clinic/closures`)
        .set(bearer(admin.token))
        .send({ ...period, cancelAppointments: true })
        .expect(201);
      expect(closure.body.doctorId).toBeNull();
      expect((await appointment(booked.id)).status).toBe('cancelled');

      const listed = await http().get(`${API}/clinic/closures`).expect(200);
      expect(listed.body.map((c: { id: string }) => c.id)).toContain(
        closure.body.id,
      );
      const day = await http()
        .get(`${API}/doctors/${doctor.doctorId}/slots`)
        .query({ date: dateOf(slotAt(6, 11)) })
        .expect(200);
      expect(day.body.away).toEqual([
        expect.objectContaining({ kind: 'clinic' }),
      ]);
      expect(
        day.body.slots.every(
          (s: { unavailableReason: string | null }) =>
            s.unavailableReason !== null,
        ),
      ).toBe(true);
      await http()
        .post(`${API}/appointments`)
        .set(bearer(patient.token))
        .send({
          doctorId: doctor.doctorId,
          startsAt: slotAt(6, 15).toISOString(),
        })
        .expect(400);

      await http()
        .patch(`${API}/clinic/closures/${closure.body.id}`)
        .set(bearer(admin.token))
        .send({ reason: 'Eid holiday' })
        .expect(200)
        .expect((r) => expect(r.body.reason).toBe('Eid holiday'));
      await http()
        .delete(`${API}/clinic/closures/${closure.body.id}`)
        .set(bearer(admin.token))
        .expect(204);
      await f.book(patient, doctor, slotAt(6, 15));
    });

    it('moves a doctor’s time off, with the same conflict rule', async () => {
      const doctor = await f.doctor('Dr Moves Leave');
      const patient = await f.patient('Leave Booking');
      const created = await http()
        .post(`${API}/doctors/me/time-off`)
        .set(bearer(doctor.token))
        .send({
          startsAt: slotAt(8, 9).toISOString(),
          endsAt: slotAt(8, 12).toISOString(),
        })
        .expect(201);
      const booked = await f.book(patient, doctor, slotAt(8, 13));
      const edit = (body: Record<string, unknown>) =>
        http()
          .patch(`${API}/doctors/me/time-off/${created.body.id}`)
          .set(bearer(doctor.token))
          .send(body);
      await edit({ endsAt: slotAt(8, 15).toISOString() }).expect(409);
      await edit({
        endsAt: slotAt(8, 15).toISOString(),
        cancelAppointments: true,
        reason: 'Longer course',
      })
        .expect(200)
        .expect((r) => expect(r.body.reason).toBe('Longer course'));
      expect((await appointment(booked.id)).status).toBe('cancelled');
      await edit({ endsAt: slotAt(8, 8).toISOString() }).expect(400);
    });
  });

  describe('new weekly hours', () => {
    it('refuses hours that strand bookings, unless told to keep or cancel them', async () => {
      const doctor = await f.doctor('Dr New Hours');
      const patient = await f.patient('Stranded Booking');
      const booked = await f.book(patient, doctor, slotAt(4, 9));
      const afternoons = OPEN_EVERY_DAY.map((w) => ({
        ...w,
        start: '14:00',
        end: '20:00',
      }));
      const change = (body: Record<string, unknown>) =>
        http().patch(`${API}/doctors/me`).set(bearer(doctor.token)).send(body);
      const refused = await change({ schedule: afternoons }).expect(409);
      expect(
        refused.body.details.conflicts.map((a: { id: string }) => a.id),
      ).toEqual([booked.id]);
      await change({ schedule: afternoons, outsideHours: 'keep' }).expect(200);
      expect((await appointment(booked.id)).status).toBe('scheduled');
      await change({ schedule: afternoons, outsideHours: 'cancel' }).expect(
        200,
      );
      await eventually(async () =>
        expect((await appointment(booked.id)).status).toBe('cancelled'),
      );
      await change({ schedule: OPEN_EVERY_DAY }).expect(200); // nothing stranded
    });
  });

  describe('alerts and notices', () => {
    it('tells the doctor when a patient moves an appointment, unless they turned it off', async () => {
      const doctor = await f.doctor('Dr Alerted');
      const patient = await f.patient('Mover');
      const booked = await f.book(patient, doctor, slotAt(5, 10));
      const before = ctx.mail.sent.length;
      await http()
        .patch(`${API}/appointments/${booked.id}`)
        .set(bearer(patient.token))
        .send({ startsAt: slotAt(5, 11).toISOString() })
        .expect(200);
      await eventually(() =>
        expect(
          ctx.mail.sent
            .slice(before)
            .some(
              (m) =>
                m.to === doctor.email && /Appointment moved/.test(m.subject),
            ),
        ).toBe(true),
      );
      await http()
        .patch(`${API}/users/me`)
        .set(bearer(doctor.token))
        .send({ scheduleAlerts: false })
        .expect(200)
        .expect((r) => expect(r.body.scheduleAlerts).toBe(false));
      const quiet = ctx.mail.sent.length;
      await http()
        .post(`${API}/appointments/${booked.id}/cancel`)
        .set(bearer(patient.token))
        .send({})
        .expect(200);
      await new Promise((r) => setTimeout(r, 100));
      expect(
        ctx.mail.sent.slice(quiet).filter((m) => m.to === doctor.email),
      ).toEqual([]);
    });

    it('tells the patient when the clinic deletes an upcoming appointment; restores only valid ones', async () => {
      const doctor = await f.doctor('Dr Trash');
      const patient = await f.patient('Deleted Booking');
      const booked = await f.book(patient, doctor, slotAt(9, 10));
      const before = ctx.mail.sent.length;
      await http()
        .delete(`${API}/appointments/${booked.id}`)
        .set(bearer(admin.token))
        .expect(204);
      await eventually(() =>
        expect(
          ctx.mail.sent.slice(before).some((m) => m.to === patient.email),
        ).toBe(true),
      );
      await http()
        .post(`${API}/admin/trash/appointments/${booked.id}/restore`)
        .set(bearer(admin.token))
        .expect(200);
      // A past scheduled appointment can't come back as if it were still to happen.
      const past = await f.pastAppointment(patient, doctor, 6);
      await http()
        .delete(`${API}/appointments/${past}`)
        .set(bearer(admin.token))
        .expect(204);
      await http()
        .post(`${API}/admin/trash/appointments/${past}/restore`)
        .set(bearer(admin.token))
        .expect(409);
    });
  });
});

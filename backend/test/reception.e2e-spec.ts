import { Language } from '../src/modules/users/schemas/user.schema';
import { Factory, PASSWORD, SignedIn, slotAt } from './utils/factories';
import {
  API,
  bearer,
  eventually,
  createTestApp,
  TestContext,
} from './utils/test-app';

describe('Front desk: receptionist role, patient registration, notifications (e2e)', () => {
  let ctx: TestContext;
  let f: Factory;
  let admin: SignedIn;
  let doctor: SignedIn;
  let desk: SignedIn;

  beforeAll(async () => {
    ctx = await createTestApp();
    f = new Factory(ctx);
    [admin, doctor, desk] = await Promise.all([
      f.admin(),
      f.doctor('Dr Front'),
      f.receptionist('Desk One'),
    ]);
  });

  afterAll(() => ctx.close());

  describe('receptionist accounts', () => {
    it('an admin creates one; the receptionist sets a password with the emailed code and signs in', async () => {
      const email = f.email('newdesk');
      const created = await ctx
        .http()
        .post(`${API}/admin/receptionists`)
        .set(bearer(admin.token))
        .send({ name: 'Nour Desk', email, language: 'ar' })
        .expect(201);
      expect(created.body).toMatchObject({
        role: 'receptionist',
        inviteSent: true,
      });
      const invite = ctx.mail.lastTo(email)!;
      expect(invite.subject).toContain('حسابك في الاستقبال جاهز');
      expect(invite.html).toContain('dir="rtl"');

      await ctx
        .http()
        .post(`${API}/auth/reset-password`)
        .send({
          email,
          code: ctx.mail.codeFor(email),
          newPassword: 'Desk-pass-2026',
        })
        .expect(200);
      const signedIn = await f.login(email, 'Desk-pass-2026');
      const me = await ctx
        .http()
        .get(`${API}/users/me`)
        .set(bearer(signedIn.token))
        .expect(200);
      expect(me.body).toMatchObject({ role: 'receptionist', language: 'ar' });

      // A fresh invitation can be sent again later.
      await ctx
        .http()
        .post(`${API}/admin/users/${created.body.id}/invite`)
        .set(bearer(admin.token))
        .expect(200, { inviteSent: true });
    });

    it('only admins create staff accounts', async () => {
      await ctx
        .http()
        .post(`${API}/admin/receptionists`)
        .set(bearer(desk.token))
        .send({ name: 'Nope', email: f.email('nope') })
        .expect(403);
    });
  });

  describe('patients at the desk', () => {
    it('registers a walk-in patient (contact details only) who gets an invitation', async () => {
      const email = f.email('walkin');
      const res = await ctx
        .http()
        .post(`${API}/reception/patients`)
        .set(bearer(desk.token))
        .send({
          name: 'Walk In',
          email,
          phone: '0100 555 1234',
          dateOfBirth: '1980-02-03',
        })
        .expect(201);
      expect(res.body).toMatchObject({
        name: 'Walk In',
        email,
        phone: '0100 555 1234',
        dateOfBirth: '1980-02-03',
        accountActivated: false,
        inviteSent: true,
      });
      expect(res.body).not.toHaveProperty('bloodType');
      expect(res.body).not.toHaveProperty('allergies');
      expect(ctx.mail.lastTo(email)?.subject).toMatch(
        /patient account is ready/,
      );

      // The same email again is a conflict (staff may know accounts exist).
      await ctx
        .http()
        .post(`${API}/reception/patients`)
        .set(bearer(desk.token))
        .send({ name: 'Walk In Again', email })
        .expect(409);
    });

    it('finds patients by name, email or phone prefix without medical data', async () => {
      await f.patient('Searchable Salma', { phone: '01223334444' });
      const byName = await ctx
        .http()
        .get(`${API}/reception/patients`)
        .query({ search: 'searchable' })
        .set(bearer(desk.token))
        .expect(200);
      expect(byName.body.data).toHaveLength(1);
      expect(Object.keys(byName.body.data[0]).sort()).toEqual(
        [
          'accountActivated',
          'createdAt',
          'dateOfBirth',
          'email',
          'gender',
          'id',
          'insurance', // administrative, not clinical
          'name',
          'phone',
          'userId',
        ].sort(),
      );
      const byPhone = await ctx
        .http()
        .get(`${API}/reception/patients`)
        .query({ search: '0122333' })
        .set(bearer(desk.token))
        .expect(200);
      expect(byPhone.body.data.map((p: { name: string }) => p.name)).toEqual([
        'Searchable Salma',
      ]);
      await ctx
        .http()
        .get(`${API}/reception/patients/${byName.body.data[0].id}`)
        .set(bearer(desk.token))
        .expect(200);
    });
  });

  describe('the appointment book', () => {
    it('books, reschedules and cancels for any doctor; the patient hears about each change', async () => {
      const patient = await f.patient('Booked By Desk', {
        phone: '01001112222',
      });

      await ctx
        .http()
        .post(`${API}/appointments`)
        .set(bearer(desk.token))
        .send({
          doctorId: doctor.doctorId,
          startsAt: slotAt(3, 9).toISOString(),
        })
        .expect(400); // staff must say for whom

      const booked = await ctx
        .http()
        .post(`${API}/appointments`)
        .set(bearer(desk.token))
        .send({
          doctorId: doctor.doctorId,
          patientId: patient.patientId,
          startsAt: slotAt(3, 9).toISOString(),
          reason: 'Phone booking',
        })
        .expect(201);
      expect(booked.body.bookedBy).toBe('receptionist');
      expect(ctx.mail.lastTo(patient.email)?.subject).toMatch(
        /appointment confirmed/,
      );
      expect(ctx.sms.to('01001112222').at(-1)?.body).toMatch(
        /appointment confirmed with Dr\. Dr Front/,
      );

      const list = await ctx
        .http()
        .get(`${API}/appointments`)
        .query({ doctorId: doctor.doctorId, limit: 100 })
        .set(bearer(desk.token))
        .expect(200);
      expect(list.body.data.map((a: { id: string }) => a.id)).toContain(
        booked.body.id,
      );

      await ctx
        .http()
        .patch(`${API}/appointments/${booked.body.id}`)
        .set(bearer(desk.token))
        .send({ startsAt: slotAt(3, 10).toISOString() })
        .expect(200);
      expect(ctx.mail.lastTo(patient.email)?.subject).toMatch(
        /your appointment moved to/,
      );

      await ctx
        .http()
        .post(`${API}/appointments/${booked.body.id}/cancel`)
        .set(bearer(desk.token))
        .send({ reason: 'Doctor called in sick' })
        .expect(200);
      const cancelled = ctx.mail.lastTo(patient.email)!;
      expect(cancelled.subject).toMatch(/was cancelled/);
      expect(cancelled.text).toContain('Reason: Doctor called in sick');
      expect(ctx.sms.to('01001112222')).toHaveLength(3);
    });

    it('patients cancelling their own appointment get no "cancelled by the clinic" email; the doctor gets a name-free alert', async () => {
      const patient = await f.patient('Self Cancel');
      const appt = await f.book(patient, doctor, slotAt(4, 9));
      const before = ctx.mail.sent.length;
      const res = await ctx
        .http()
        .post(`${API}/appointments/${appt.id}/cancel`)
        .set(bearer(patient.token))
        .send({})
        .expect(200);
      expect(res.body.cancelledBy).toBe('patient');
      await eventually(() =>
        expect(ctx.mail.sent.length).toBeGreaterThan(before),
      );
      const sent = ctx.mail.sent.slice(before);
      expect(sent.map((m) => m.to)).toEqual([doctor.email]);
      expect(sent[0].subject).toContain('Appointment cancelled');
      expect(sent[0].text).not.toContain('Self Cancel');
    });

    it('never reaches clinical records, completion or the trash', async () => {
      const patient = await f.patient('Private Patient');
      const visitId = await f.visit(patient, doctor);
      const prescriptionId = await f.prescription(doctor, visitId);
      const appointmentId = await f.pastAppointment(patient, doctor, 3);
      const forbidden = [
        ctx.http().get(`${API}/patients/${patient.patientId}`),
        ctx.http().get(`${API}/patients/${patient.patientId}/history`),
        ctx.http().get(`${API}/patients`),
        ctx.http().get(`${API}/medical-visits`),
        ctx.http().get(`${API}/medical-visits/${visitId}`),
        ctx.http().get(`${API}/prescriptions`),
        ctx.http().get(`${API}/prescriptions/${prescriptionId}/print`),
        ctx.http().get(`${API}/medical-files`),
        ctx.http().post(`${API}/appointments/${appointmentId}/complete`),
        ctx.http().post(`${API}/appointments/${appointmentId}/no-show`),
        ctx.http().delete(`${API}/appointments/${appointmentId}`),
        ctx.http().get(`${API}/admin/trash?entity=appointments`),
        ctx.http().get(`${API}/admin/audit-logs`),
      ];
      const results = await Promise.all(
        forbidden.map((req) => req.set(bearer(desk.token))),
      );
      expect(results.map((r) => r.status)).toEqual(forbidden.map(() => 403));
    });

    it('audits front-desk reads, labelled as contact-only', async () => {
      const logs = await ctx
        .http()
        .get(`${API}/admin/audit-logs`)
        .query({ actorId: desk.userId, entity: 'patient', limit: 100 })
        .set(bearer(admin.token))
        .expect(200);
      expect(logs.body.data.length).toBeGreaterThan(0);
      expect(
        logs.body.data.every(
          (l: { actorRole: string }) => l.actorRole === 'receptionist',
        ),
      ).toBe(true);
    });
  });

  describe('admin views', () => {
    it('lists every doctor with account state, blocked ones included', async () => {
      const blocked = await f.doctor('Dr Blocked');
      await ctx
        .http()
        .patch(`${API}/admin/users/${blocked.userId}/block`)
        .set(bearer(admin.token))
        .send({ blocked: true })
        .expect(200);
      const res = await ctx
        .http()
        .get(`${API}/admin/doctors`)
        .query({ limit: 100 })
        .set(bearer(admin.token))
        .expect(200);
      const row = res.body.data.find(
        (d: { id: string }) => d.id === blocked.doctorId,
      );
      expect(row).toMatchObject({
        name: 'Dr Blocked',
        email: blocked.email,
        isBlocked: true,
        active: false,
        twoFactorEnabled: false,
      });
      expect(row.lastLoginAt).not.toBeNull();
      // The public directory still hides it.
      const publicList = await ctx
        .http()
        .get(`${API}/doctors`)
        .query({ limit: 100 })
        .expect(200);
      expect(
        publicList.body.data.map((d: { id: string }) => d.id),
      ).not.toContain(blocked.doctorId);
    });

    it("shows the patient's name in the audit log and last/next dates in the staff patient list", async () => {
      const patient = await f.patient('Named In Audit');
      await f.visit(patient, doctor);
      await f.book(patient, doctor, slotAt(5, 9));
      await ctx
        .http()
        .get(`${API}/patients/${patient.patientId}`)
        .set(bearer(admin.token))
        .expect(200);
      const logs = await ctx
        .http()
        .get(`${API}/admin/audit-logs`)
        .query({ patientId: patient.patientId, limit: 5 })
        .set(bearer(admin.token))
        .expect(200);
      expect(logs.body.data[0].patientName).toBe('Named In Audit');

      const list = await ctx
        .http()
        .get(`${API}/patients`)
        .query({ search: 'Named In' })
        .set(bearer(doctor.token))
        .expect(200);
      expect(list.body.data[0].lastVisitAt).toEqual(expect.any(String));
      expect(new Date(list.body.data[0].nextAppointmentAt).getTime()).toBe(
        slotAt(5, 9).getTime(),
      );
    });
  });

  describe('languages and text messages', () => {
    it('emails and texts in the patient’s language; texts can be turned off', async () => {
      const arabic = await f.patient('Arabic Patient', {
        phone: '+201007778888',
        language: Language.Arabic,
      });
      await f.book(arabic, doctor, slotAt(6, 9));
      const email = ctx.mail.lastTo(arabic.email)!;
      expect(email.subject).toContain('تم تأكيد موعدك');
      expect(email.html).toContain('lang="ar" dir="rtl"');
      expect(ctx.sms.to('+201007778888').at(-1)?.body).toContain(
        'تم تأكيد موعدك',
      );

      await ctx
        .http()
        .patch(`${API}/users/me`)
        .set(bearer(arabic.token))
        .send({ smsNotifications: false, language: 'en' })
        .expect(200)
        .expect((res) =>
          expect(res.body).toMatchObject({
            smsNotifications: false,
            language: 'en',
          }),
        );
      const texts = ctx.sms.to('+201007778888').length;
      await f.book(arabic, doctor, slotAt(6, 10));
      expect(ctx.mail.lastTo(arabic.email)?.subject).toMatch(
        /appointment confirmed/,
      );
      expect(ctx.sms.to('+201007778888')).toHaveLength(texts);
    });

    it('refuses an unknown language', async () => {
      const patient = await f.patient();
      await ctx
        .http()
        .patch(`${API}/users/me`)
        .set(bearer(patient.token))
        .send({ language: 'fr' })
        .expect(400);
      await ctx
        .http()
        .post(`${API}/auth/register`)
        .send({
          name: 'Registers Arabic',
          email: f.email('ar'),
          password: PASSWORD,
          language: 'ar',
        })
        .expect(201);
    });
  });
});

import { DateTime } from 'luxon';
import { Types } from 'mongoose';
import { Factory, SignedIn, slotAt, ZONE } from './utils/factories';
import {
  API,
  bearer,
  createTestApp,
  eventually,
  TestContext,
} from './utils/test-app';

describe('Branches (e2e)', () => {
  let ctx: TestContext;
  let f: Factory;
  let admin: SignedIn;
  let desk: SignedIn;
  let doctor: SignedIn;
  let otherDoctor: SignedIn;
  let patient: SignedIn;
  let nasrCity: string;
  let maadi: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    f = new Factory(ctx);
    [admin, desk, doctor, otherDoctor, patient] = await Promise.all([
      f.admin(),
      f.receptionist('Maadi Desk'),
      f.doctor('Dr Two Places'),
      f.doctor('Dr Maadi Only'),
      f.patient('Branch Patient', { phone: '01001112233' }),
    ]);
  });

  afterAll(() => ctx.close());

  const http = () => ctx.http();
  const branch = (body: Record<string, unknown>, token = admin.token) =>
    http().post(`${API}/branches`).set(bearer(token)).send(body);

  it('admins add branches; everyone lists the active ones', async () => {
    nasrCity = (
      await branch({
        name: 'Nasr City',
        address: '12 Abbas El Akkad St., Nasr City, Cairo',
        phone: '0222222222',
        mapUrl: 'https://maps.example.com/nasr',
      }).expect(201)
    ).body.id as string;
    maadi = (
      await branch({
        name: 'Maadi',
        address: '9 Road 9, Maadi, Cairo',
      }).expect(201)
    ).body.id as string;
    await branch({ name: 'maadi', address: 'Another address 1' }).expect(409);
    await branch({ name: 'X', address: 'Somewhere 12' }, desk.token).expect(
      403,
    );
    await branch({
      name: 'Bad map',
      address: 'Somewhere 12',
      mapUrl: 'javascript:alert(1)',
    }).expect(400);

    const list = await http().get(`${API}/branches`).expect(200);
    expect(list.body.map((b: { name: string }) => b.name)).toEqual([
      'Maadi',
      'Nasr City',
    ]);
    const clinic = await http().get(`${API}/clinic`).expect(200);
    expect(clinic.body.branches).toHaveLength(2);
  });

  it("doctors' weekly hours say where they work; slots and bookings carry the branch", async () => {
    // Nasr City in the morning, Maadi in the evening, every day.
    const days = [0, 1, 2, 3, 4, 5, 6];
    await http()
      .patch(`${API}/doctors/me`)
      .set(bearer(doctor.token))
      .send({
        schedule: days.flatMap((dayOfWeek) => [
          { dayOfWeek, start: '09:00', end: '13:00', branchId: nasrCity },
          { dayOfWeek, start: '17:00', end: '20:00', branchId: maadi },
        ]),
      })
      .expect(200);
    await http()
      .patch(`${API}/doctors/me`)
      .set(bearer(otherDoctor.token))
      .send({
        schedule: days.map((dayOfWeek) => ({
          dayOfWeek,
          start: '09:00',
          end: '20:00',
          branchId: maadi,
        })),
      })
      .expect(200);
    await http()
      .patch(`${API}/doctors/me`)
      .set(bearer(doctor.token))
      .send({
        schedule: [
          {
            dayOfWeek: 1,
            start: '09:00',
            end: '12:00',
            branchId: '0'.repeat(24),
          },
        ],
      })
      .expect(400); // unknown branch
    // One doctor can't be in two branches at once.
    await http()
      .patch(`${API}/doctors/me`)
      .set(bearer(doctor.token))
      .send({
        schedule: [
          { dayOfWeek: 1, start: '09:00', end: '13:00', branchId: nasrCity },
          { dayOfWeek: 1, start: '12:00', end: '15:00', branchId: maadi },
        ],
      })
      .expect(400);

    const date = DateTime.now().setZone(ZONE).plus({ days: 2 }).toISODate()!;
    const slots = await http()
      .get(`${API}/doctors/${doctor.doctorId}/slots`)
      .query({ date })
      .expect(200);
    const morning = slots.body.slots.find((s: { startsAt: string }) =>
      s.startsAt.startsWith(slotAt(2, 10).toISOString().slice(0, 16)),
    );
    expect(morning.branch).toMatchObject({ id: nasrCity, name: 'Nasr City' });
    const evening = slots.body.slots.find((s: { startsAt: string }) =>
      s.startsAt.startsWith(slotAt(2, 18).toISOString().slice(0, 16)),
    );
    expect(evening.branch).toMatchObject({ id: maadi, name: 'Maadi' });

    const booked = await http()
      .post(`${API}/appointments`)
      .set(bearer(patient.token))
      .send({
        doctorId: doctor.doctorId,
        startsAt: slotAt(2, 18).toISOString(),
      })
      .expect(201);
    expect(booked.body.branch).toMatchObject({ id: maadi, name: 'Maadi' });
    const email = ctx.mail.lastTo(patient.email)!;
    expect(email.text).toContain('Place: Maadi — 9 Road 9, Maadi, Cairo');
    expect(ctx.sms.to('01001112233').at(-1)!.body).toContain('(Maadi)');

    // Moving it to the morning moves it to the other branch.
    const moved = await http()
      .patch(`${API}/appointments/${booked.body.id}`)
      .set(bearer(patient.token))
      .send({ startsAt: slotAt(2, 10).toISOString() })
      .expect(200);
    expect(moved.body.branch.id).toBe(nasrCity);

    const directory = await http()
      .get(`${API}/doctors`)
      .query({ branchId: nasrCity })
      .expect(200);
    expect(directory.body.data.map((d: { name: string }) => d.name)).toEqual([
      'Dr Two Places',
    ]);
    const atMaadi = await http()
      .get(`${API}/appointments`)
      .query({ branchId: nasrCity })
      .set(bearer(admin.token))
      .expect(200);
    expect(atMaadi.body.data.map((a: { id: string }) => a.id)).toContain(
      booked.body.id,
    );
  });

  it("a receptionist's branch is the default for the waiting room", async () => {
    await http()
      .patch(`${API}/admin/users/${desk.userId}/branch`)
      .set(bearer(admin.token))
      .send({ branchId: maadi })
      .expect(200)
      .expect((r) => expect(r.body.branchId).toBe(maadi));
    await http()
      .patch(`${API}/admin/users/${patient.userId}/branch`)
      .set(bearer(admin.token))
      .send({ branchId: maadi })
      .expect(404); // receptionists only

    const inMaadi = await f.todayAppointment(patient, otherDoctor, 30, maadi);
    const elsewhere = await f.todayAppointment(patient, doctor, 45, nasrCity);
    const mine = await http()
      .get(`${API}/appointments/queue`)
      .set(bearer(desk.token))
      .expect(200);
    expect(mine.body.branchId).toBe(maadi);
    const ids = (q: {
      body: { expected: Array<{ id: string }>; waiting: Array<{ id: string }> };
    }) => [...q.body.expected, ...q.body.waiting].map((a) => a.id);
    expect(ids(mine)).toContain(inMaadi);
    expect(ids(mine)).not.toContain(elsewhere);

    const all = await http()
      .get(`${API}/appointments/queue`)
      .query({ branchId: 'all' })
      .set(bearer(desk.token))
      .expect(200);
    expect(all.body.branchId).toBeNull();
    expect(ids(all)).toEqual(expect.arrayContaining([inMaadi, elsewhere]));
  });

  it('invoices take the branch of the appointment; revenue and statistics break down by branch', async () => {
    const appointment = await f.pastAppointment(patient, doctor, 5);
    // pastAppointment inserts without a branch: give it one, as a booking would.
    await ctx.connection
      .collection('appointments')
      .updateOne(
        { _id: new Types.ObjectId(appointment) },
        { $set: { branch: new Types.ObjectId(nasrCity) } },
      );
    const invoice = await http()
      .post(`${API}/billing/invoices`)
      .set(bearer(desk.token))
      .send({
        patientId: patient.patientId,
        appointmentId: appointment,
        lines: [{ description: 'Consultation', unitPrice: 30000 }],
      })
      .expect(201);
    expect(invoice.body.branch).toMatchObject({ id: nasrCity });
    // Without an appointment, the receptionist's own branch.
    const walkIn = await http()
      .post(`${API}/billing/invoices`)
      .set(bearer(desk.token))
      .send({
        patientId: patient.patientId,
        lines: [{ description: 'Certificate', unitPrice: 5000 }],
      })
      .expect(201);
    expect(walkIn.body.branch).toMatchObject({ id: maadi });

    const revenue = await http()
      .get(`${API}/billing/reports/revenue`)
      .set(bearer(admin.token))
      .expect(200);
    expect(
      revenue.body.byBranch.map((b: { branch: { name: string } }) => [
        b.branch.name,
        (b as unknown as { billed: number }).billed,
      ]),
    ).toEqual([
      ['Nasr City', 30000],
      ['Maadi', 5000],
    ]);
    const maadiOnly = await http()
      .get(`${API}/billing/reports/revenue`)
      .query({ branchId: maadi })
      .set(bearer(admin.token))
      .expect(200);
    expect(maadiOnly.body).toMatchObject({ branchId: maadi, billed: 5000 });
    const listed = await http()
      .get(`${API}/billing/invoices`)
      .query({ branchId: nasrCity })
      .set(bearer(desk.token))
      .expect(200);
    expect(listed.body.data).toHaveLength(1);

    const stats = await http()
      .get(`${API}/admin/stats`)
      .query({ to: DateTime.now().plus({ days: 3 }).toISO() })
      .set(bearer(admin.token))
      .expect(200);
    expect(
      stats.body.byBranch.map(
        (b: { branch: { name: string } | null }) => b.branch?.name ?? null,
      ),
    ).toEqual(expect.arrayContaining(['Nasr City', 'Maadi']));
  });

  it("a branch in use can't be deactivated; once free it disappears from the list", async () => {
    const refused = await http()
      .patch(`${API}/branches/${maadi}`)
      .set(bearer(admin.token))
      .send({ active: false })
      .expect(409);
    expect(refused.body.details.doctors).toEqual(
      expect.arrayContaining(['Dr Two Places', 'Dr Maadi Only']),
    );
    const spare = (
      await branch({ name: 'Zayed', address: 'Sheikh Zayed, Giza' }).expect(201)
    ).body.id as string;
    await http()
      .patch(`${API}/branches/${spare}`)
      .set(bearer(admin.token))
      .send({ active: false, phone: '0233333333' })
      .expect(200)
      .expect((r) => expect(r.body.active).toBe(false));
    const list = await http().get(`${API}/branches`).expect(200);
    expect(list.body.map((b: { id: string }) => b.id)).not.toContain(spare);
    const all = await http()
      .get(`${API}/branches/all`)
      .set(bearer(admin.token))
      .expect(200);
    expect(all.body.map((b: { id: string }) => b.id)).toContain(spare);
    // An inactive branch can't be put in a schedule.
    await http()
      .patch(`${API}/doctors/me`)
      .set(bearer(otherDoctor.token))
      .send({
        schedule: [
          { dayOfWeek: 2, start: '09:00', end: '12:00', branchId: spare },
        ],
      })
      .expect(400);
  });

  it('moving weekly hours to another branch moves the upcoming appointments and tells the patients', async () => {
    const booked = await http()
      .post(`${API}/appointments`)
      .set(bearer(patient.token))
      .send({
        doctorId: doctor.doctorId,
        startsAt: slotAt(3, 11).toISOString(),
      })
      .expect(201);
    expect(booked.body.branch.id).toBe(nasrCity);
    // The mornings move to Maadi too. An appointment made earlier in this file for
    // "now + 45 min" can fall outside these hours late in the day: keep it as booked.
    await http()
      .patch(`${API}/doctors/me`)
      .set(bearer(doctor.token))
      .send({
        schedule: [0, 1, 2, 3, 4, 5, 6].flatMap((dayOfWeek) => [
          { dayOfWeek, start: '09:00', end: '13:00', branchId: maadi },
          { dayOfWeek, start: '17:00', end: '20:00', branchId: maadi },
        ]),
        outsideHours: 'keep',
      })
      .expect(200);
    await eventually(async () => {
      const now = await http()
        .get(`${API}/appointments/${booked.body.id}`)
        .set(bearer(patient.token))
        .expect(200);
      expect(now.body.branch).toMatchObject({ id: maadi });
      expect(now.body.startsAt).toBe(booked.body.startsAt);
    });
    await eventually(() =>
      expect(ctx.mail.lastTo(patient.email)!.subject).toContain(
        'is now at Maadi',
      ),
    );
    expect(ctx.sms.to('01001112233').at(-1)!.body).toContain(
      'is now at our Maadi branch',
    );
  });

  it("a branch with upcoming appointments can't be deactivated", async () => {
    const heliopolis = (
      await branch({
        name: 'Heliopolis',
        address: 'Merghany St., Cairo',
      }).expect(201)
    ).body.id as string;
    const startsAt = slotAt(5, 10);
    await ctx.connection.collection('appointments').insertOne({
      patient: new Types.ObjectId(patient.patientId),
      doctor: new Types.ObjectId(otherDoctor.doctorId),
      branch: new Types.ObjectId(heliopolis),
      startsAt,
      endsAt: new Date(startsAt.getTime() + 30 * 60_000),
      status: 'scheduled',
      deletedAt: null,
      createdBy: new Types.ObjectId(admin.userId),
      createdByRole: 'admin',
    });
    const refused = await http()
      .patch(`${API}/branches/${heliopolis}`)
      .set(bearer(admin.token))
      .send({ active: false })
      .expect(409);
    expect(refused.body.details).toEqual({ doctors: [], appointments: 1 });
  });
});

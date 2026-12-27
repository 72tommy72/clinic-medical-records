import { Factory, SignedIn, slotAt } from './utils/factories';
import { API, bearer, createTestApp, TestContext } from './utils/test-app';

const dateOf = (d: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(d);

describe('Doctor time off (e2e)', () => {
  let ctx: TestContext;
  let f: Factory;
  let doctor: SignedIn;
  let otherDoctor: SignedIn;
  let desk: SignedIn;
  let patient: SignedIn;

  beforeAll(async () => {
    ctx = await createTestApp();
    f = new Factory(ctx);
    [doctor, otherDoctor, desk, patient] = await Promise.all([
      f.doctor('Dr Away'),
      f.doctor('Dr Other'),
      f.receptionist(),
      f.patient('Time Off Patient'),
    ]);
  });

  afterAll(() => ctx.close());

  const addMine = (body: Record<string, unknown>, token = doctor.token) =>
    ctx.http().post(`${API}/doctors/me/time-off`).set(bearer(token)).send(body);

  it('blocks slots and booking inside the period', async () => {
    const res = await addMine({
      startsAt: slotAt(10, 12).toISOString(),
      endsAt: slotAt(10, 15).toISOString(),
      reason: 'Conference',
    }).expect(201);
    expect(res.body).toMatchObject({
      doctorId: doctor.doctorId,
      reason: 'Conference',
      cancelledAppointments: [],
    });

    const day = await ctx
      .http()
      .get(`${API}/doctors/${doctor.doctorId}/slots`)
      .query({ date: dateOf(slotAt(10, 12)) })
      .expect(200);
    const at = (h: number) =>
      day.body.slots.find(
        (s: { startsAt: string }) =>
          new Date(s.startsAt).getTime() === slotAt(10, h).getTime(),
      );
    expect(at(11)).toMatchObject({ available: true, unavailableReason: null });
    expect(at(12)).toMatchObject({
      available: false,
      unavailableReason: 'time_off',
    });
    expect(at(15)).toMatchObject({ available: true });

    await ctx
      .http()
      .post(`${API}/appointments`)
      .set(bearer(patient.token))
      .send({
        doctorId: doctor.doctorId,
        startsAt: slotAt(10, 13).toISOString(),
      })
      .expect(400)
      .expect((r) => expect(r.body.message).toMatch(/not available/));
    await f.book(patient, doctor, slotAt(10, 15)); // right after: fine
  });

  it('refuses a period with booked appointments and lists them, unless asked to cancel them', async () => {
    const other = await f.patient('Has Booking', { phone: '01009990000' });
    const booked = await f.book(other, doctor, slotAt(11, 9));
    const period = {
      startsAt: slotAt(11, 8).toISOString(),
      endsAt: slotAt(11, 20).toISOString(),
      reason: 'Sick leave',
    };
    const conflict = await addMine(period).expect(409);
    expect(
      conflict.body.details.conflicts.map((a: { id: string }) => a.id),
    ).toEqual([booked.id]);

    const done = await addMine({ ...period, cancelAppointments: true }).expect(
      201,
    );
    expect(done.body.cancelledAppointments).toHaveLength(1);
    const appt = await ctx
      .http()
      .get(`${API}/appointments/${booked.id}`)
      .set(bearer(other.token))
      .expect(200);
    expect(appt.body).toMatchObject({
      status: 'cancelled',
      cancellationReason: 'Sick leave',
    });
    expect(ctx.mail.lastTo(other.email)?.text).toContain('Reason: Sick leave');
    expect(ctx.sms.to('01009990000').at(-1)?.body).toMatch(/was cancelled/);
  });

  it('validates the period', async () => {
    await addMine({
      startsAt: slotAt(12, 10).toISOString(),
      endsAt: slotAt(12, 9).toISOString(),
    }).expect(400);
    await addMine({
      startsAt: slotAt(-3, 10).toISOString(),
      endsAt: slotAt(-2, 10).toISOString(),
    }).expect(400);
    await addMine({ startsAt: 'tomorrow', endsAt: 'later' }).expect(400);
    // No offset: ambiguous between the server's zone and the clinic's.
    await addMine({
      startsAt: '2030-10-01T09:00',
      endsAt: '2030-10-01T12:00',
    }).expect(400);
    await addMine({
      startsAt: '2030-02-30T09:00:00Z',
      endsAt: '2030-03-01T12:00:00Z',
    }).expect(400);
  });

  it('a period that began earlier today ignores appointments that already took place', async () => {
    const earlier = await f.patient('Seen This Morning');
    await f.pastAppointment(earlier, doctor, 2); // still "scheduled", but in the past
    const res = await addMine({
      startsAt: new Date(Date.now() - 6 * 3600_000).toISOString(),
      endsAt: new Date(Date.now() + 26 * 3600_000).toISOString(),
      reason: 'Rest of the day off',
    }).expect(201);
    expect(res.body.cancelledAppointments).toEqual([]);
    const mine = await ctx
      .http()
      .get(`${API}/doctors/me/time-off`)
      .set(bearer(doctor.token))
      .expect(200);
    await ctx
      .http()
      .delete(`${API}/doctors/me/time-off/${res.body.id}`)
      .set(bearer(doctor.token))
      .expect(204);
    expect(mine.body.map((t: { id: string }) => t.id)).toContain(res.body.id);
  });

  it('lists upcoming periods and removes one', async () => {
    const created = await addMine({
      startsAt: slotAt(20, 8).toISOString(),
      endsAt: slotAt(21, 8).toISOString(),
    }).expect(201);
    const mine = await ctx
      .http()
      .get(`${API}/doctors/me/time-off`)
      .set(bearer(doctor.token))
      .expect(200);
    expect(mine.body.map((t: { id: string }) => t.id)).toContain(
      created.body.id,
    );
    // Another doctor can't touch it (their /me scope is their own profile).
    await ctx
      .http()
      .delete(`${API}/doctors/me/time-off/${created.body.id}`)
      .set(bearer(otherDoctor.token))
      .expect(404);
    await ctx
      .http()
      .delete(`${API}/doctors/me/time-off/${created.body.id}`)
      .set(bearer(doctor.token))
      .expect(204);
  });

  it('the front desk manages any doctor’s time off; patients and other doctors cannot', async () => {
    const res = await ctx
      .http()
      .post(`${API}/doctors/${otherDoctor.doctorId}/time-off`)
      .set(bearer(desk.token))
      .send({
        startsAt: slotAt(15, 8).toISOString(),
        endsAt: slotAt(16, 8).toISOString(),
        reason: 'Public holiday',
      })
      .expect(201);
    await ctx
      .http()
      .get(`${API}/doctors/${otherDoctor.doctorId}/time-off`)
      .set(bearer(desk.token))
      .expect(200)
      .expect((r) => expect(r.body).toHaveLength(1));
    for (const token of [patient.token, doctor.token]) {
      await ctx
        .http()
        .post(`${API}/doctors/${otherDoctor.doctorId}/time-off`)
        .set(bearer(token))
        .send({
          startsAt: slotAt(17, 8).toISOString(),
          endsAt: slotAt(18, 8).toISOString(),
        })
        .expect(403);
    }
    await ctx
      .http()
      .delete(`${API}/doctors/${otherDoctor.doctorId}/time-off/${res.body.id}`)
      .set(bearer(desk.token))
      .expect(204);
    await ctx
      .http()
      .get(`${API}/doctors/me/time-off`)
      .set(bearer(patient.token))
      .expect(403);
  });
});

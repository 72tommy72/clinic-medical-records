import { Factory, SignedIn, slotAt } from './utils/factories';
import { API, bearer, createTestApp, TestContext } from './utils/test-app';

describe('Check-in and the waiting queue (e2e)', () => {
  let ctx: TestContext;
  let f: Factory;
  let doctor: SignedIn;
  let otherDoctor: SignedIn;
  let desk: SignedIn;
  let first: SignedIn;
  let second: SignedIn;

  beforeAll(async () => {
    ctx = await createTestApp();
    f = new Factory(ctx);
    [doctor, otherDoctor, desk, first, second] = await Promise.all([
      f.doctor('Dr Queue'),
      f.doctor('Dr Other Queue'),
      f.receptionist(),
      f.patient('First Arrival'),
      f.patient('Second Arrival'),
    ]);
  });

  afterAll(() => ctx.close());

  const checkIn = (id: string, token = desk.token) =>
    ctx.http().post(`${API}/appointments/${id}/check-in`).set(bearer(token));
  const queue = (token: string, doctorId?: string) =>
    ctx
      .http()
      .get(`${API}/appointments/queue`)
      .query(doctorId ? { doctorId } : {})
      .set(bearer(token));

  it('the front desk checks patients in; the doctor sees who is waiting, in appointment order', async () => {
    const early = await f.todayAppointment(first, doctor, -20);
    const later = await f.todayAppointment(second, doctor, 1);
    await f.todayAppointment(first, otherDoctor, 5);

    await checkIn(later).expect(200);
    const checked = await checkIn(early).expect(200);
    expect(checked.body.checkedInAt).toEqual(expect.any(String));
    await checkIn(early).expect(409); // already in

    const mine = await queue(doctor.token).expect(200);
    expect(mine.body.waiting.map((a: { id: string }) => a.id)).toEqual([
      early,
      later,
    ]);
    expect(mine.body.waiting[0].waitingMinutes).toBe(0);
    expect(mine.body.expected).toEqual([]);
    expect(mine.body.timezone).toBe('Africa/Cairo');

    // A doctor's doctorId filter is ignored: always their own queue.
    const still = await queue(doctor.token, otherDoctor.doctorId).expect(200);
    expect(still.body.waiting).toHaveLength(2);

    const all = await queue(desk.token).expect(200);
    expect(all.body.waiting.length + all.body.expected.length).toBe(3);
    const other = await queue(desk.token, otherDoctor.doctorId).expect(200);
    expect(other.body.expected).toHaveLength(1);
  });

  it('shows late arrivals and undoes a mistaken check-in', async () => {
    const patient = await f.patient('Running Late');
    const id = await f.todayAppointment(patient, otherDoctor, -30);
    const before = await queue(desk.token, otherDoctor.doctorId).expect(200);
    const entry = before.body.expected.find((a: { id: string }) => a.id === id);
    expect(entry.late).toBe(true);

    await checkIn(id).expect(200);
    await ctx
      .http()
      .delete(`${API}/appointments/${id}/check-in`)
      .set(bearer(desk.token))
      .expect(200)
      .expect((r) => expect(r.body.checkedInAt).toBeNull());
    await ctx
      .http()
      .delete(`${API}/appointments/${id}/check-in`)
      .set(bearer(desk.token))
      .expect(409);
  });

  it('refuses a no-show for a patient who checked in', async () => {
    const patient = await f.patient('Arrived Patient');
    const id = await f.todayAppointment(patient, doctor, -10);
    await checkIn(id).expect(200);
    await ctx
      .http()
      .post(`${API}/appointments/${id}/no-show`)
      .set(bearer(doctor.token))
      .expect(409);
    await ctx
      .http()
      .post(`${API}/appointments/${id}/visit`)
      .set(bearer(doctor.token))
      .send({ complaint: 'Cough', diagnosis: 'Cold' })
      .expect(201);
    const done = await queue(doctor.token).expect(200);
    expect(done.body.doneToday).toBeGreaterThanOrEqual(1);
    expect(done.body.waiting.map((a: { id: string }) => a.id)).not.toContain(
      id,
    );
  });

  it('a check-in holds for its day: moving the appointment to another day clears it', async () => {
    const patient = await f.patient('Moved Patient');
    const id = await f.todayAppointment(patient, otherDoctor, -5);
    await checkIn(id).expect(200);
    const moved = await ctx
      .http()
      .patch(`${API}/appointments/${id}`)
      .set(bearer(desk.token))
      .send({ startsAt: slotAt(2, 11).toISOString() })
      .expect(200);
    expect(moved.body.checkedInAt).toBeNull();
    const today = await queue(desk.token, otherDoctor.doctorId).expect(200);
    expect(
      [...today.body.waiting, ...today.body.expected].map(
        (a: { id: string }) => a.id,
      ),
    ).not.toContain(id);
  });

  it('only on the day of the appointment, and only by the front desk', async () => {
    const patient = await f.patient('Tomorrow Patient');
    const appt = await f.book(patient, doctor, slotAt(1, 10));
    await checkIn(appt.id).expect(400);
    await checkIn(appt.id, patient.token).expect(403);
    await checkIn(appt.id, doctor.token).expect(403);
    await queue(patient.token).expect(403);
  });
});

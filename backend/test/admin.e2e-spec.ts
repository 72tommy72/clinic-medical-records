import { Factory, PASSWORD, SignedIn } from './utils/factories';
import { API, bearer, createTestApp, TestContext } from './utils/test-app';

describe('Admin (e2e)', () => {
  let ctx: TestContext;
  let f: Factory;
  let admin: SignedIn;

  beforeAll(async () => {
    ctx = await createTestApp();
    f = new Factory(ctx);
    admin = await f.admin('Head Admin');
  });

  afterAll(() => ctx.close());

  it('creates a doctor who sets a password with the emailed invite code', async () => {
    const email = f.email('newdoc');
    const res = await ctx
      .http()
      .post(`${API}/admin/doctors`)
      .set(bearer(admin.token))
      .send({
        name: 'Amira Adel',
        email,
        specialization: 'Pediatrics',
        bio: 'Children first',
      })
      .expect(201);
    expect(res.body).toMatchObject({
      name: 'Amira Adel',
      email,
      specialization: 'Pediatrics',
      inviteSent: true,
    });

    // Cannot sign in with any password until the invite is used.
    await ctx
      .http()
      .post(`${API}/auth/login`)
      .send({ email, password: PASSWORD })
      .expect(401);
    const code = ctx.mail.codeFor(email);
    await ctx
      .http()
      .post(`${API}/auth/reset-password`)
      .send({ email, code, newPassword: 'Doctor-pass-1' })
      .expect(200);
    const doctor = await f.login(email, 'Doctor-pass-1');
    expect(doctor.doctorId).toBe(res.body.id);

    const me = await ctx
      .http()
      .get(`${API}/doctors/me`)
      .set(bearer(doctor.token))
      .expect(200);
    expect(me.body).toMatchObject({
      name: 'Amira Adel',
      specialization: 'Pediatrics',
      schedule: [],
    });
  });

  it('doctors maintain their own schedule; invalid schedules are rejected', async () => {
    const doctor = await f.doctor('Dr Schedule');
    await ctx
      .http()
      .patch(`${API}/doctors/me`)
      .set(bearer(doctor.token))
      .send({ schedule: [{ dayOfWeek: 0, start: '12:00', end: '09:00' }] })
      .expect(400);
    await ctx
      .http()
      .patch(`${API}/doctors/me`)
      .set(bearer(doctor.token))
      .send({
        schedule: [
          { dayOfWeek: 0, start: '09:00', end: '12:00' },
          { dayOfWeek: 0, start: '11:00', end: '14:00' },
        ],
      })
      .expect(400);
    const res = await ctx
      .http()
      .patch(`${API}/doctors/me`)
      .set(bearer(doctor.token))
      .send({
        slotMinutes: 20,
        schedule: [{ dayOfWeek: 2, start: '10:00', end: '12:00' }],
      })
      .expect(200);
    expect(res.body).toMatchObject({
      slotMinutes: 20,
      schedule: [{ dayOfWeek: 2, start: '10:00', end: '12:00' }],
    });
    await ctx
      .http()
      .patch(`${API}/doctors/${doctor.doctorId}`)
      .set(bearer(doctor.token))
      .send({ bio: 'x' })
      .expect(403);
    await ctx
      .http()
      .patch(`${API}/doctors/${doctor.doctorId}`)
      .set(bearer(admin.token))
      .send({ bio: 'Edited by admin' })
      .expect(200);
  });

  it('lists and filters users without exposing secrets', async () => {
    await f.patient('Listed Patient');
    const res = await ctx
      .http()
      .get(`${API}/admin/users`)
      .query({ role: 'patient', search: 'listed' })
      .set(bearer(admin.token))
      .expect(200);
    expect(res.body.data).toHaveLength(1);
    expect(JSON.stringify(res.body)).not.toMatch(
      /passwordHash|codeHash|tokenHash/,
    );
  });

  it('blocking a doctor hides them from the directory and signs them out; unblocking restores', async () => {
    const doctor = await f.doctor('Dr Hidden');
    await ctx
      .http()
      .patch(`${API}/admin/users/${doctor.userId}/block`)
      .set(bearer(admin.token))
      .send({ blocked: true })
      .expect(200);
    const list = await ctx
      .http()
      .get(`${API}/doctors`)
      .query({ search: 'Dr Hidden' })
      .expect(200);
    expect(list.body.meta.total).toBe(0);
    await ctx
      .http()
      .get(`${API}/doctors/me`)
      .set(bearer(doctor.token))
      .expect(401);

    await ctx
      .http()
      .patch(`${API}/admin/users/${doctor.userId}/block`)
      .set(bearer(admin.token))
      .send({ blocked: false })
      .expect(200);
    const again = await ctx
      .http()
      .get(`${API}/doctors`)
      .query({ search: 'Dr Hidden' })
      .expect(200);
    expect(again.body.meta.total).toBe(1);
  });

  it('admins cannot block themselves', async () => {
    await ctx
      .http()
      .patch(`${API}/admin/users/${admin.userId}/block`)
      .set(bearer(admin.token))
      .send({ blocked: true })
      .expect(400);
  });

  it('reports statistics for a date range', async () => {
    const doctor = await f.doctor('Dr Stats');
    const patient = await f.patient('Stats Patient');
    await f.visit(patient, doctor);
    const noShow = await f.pastAppointment(patient, doctor, 30);
    await ctx
      .http()
      .post(`${API}/appointments/${noShow}/no-show`)
      .set(bearer(doctor.token))
      .expect(200);

    const res = await ctx
      .http()
      .get(`${API}/admin/stats`)
      .query({ from: new Date(Date.now() - 30 * 86400_000).toISOString() })
      .set(bearer(admin.token))
      .expect(200);
    expect(res.body.totals).toMatchObject({
      completed: expect.any(Number),
      noShow: expect.any(Number),
    });
    expect(res.body.totals.appointments).toBeGreaterThanOrEqual(2);
    const row = res.body.byDoctor.find(
      (d: { doctor: { name: string } }) => d.doctor.name === 'Dr Stats',
    );
    expect(row).toMatchObject({ total: 2, completed: 1, noShow: 1 });
    expect(res.body.rates.noShow).toBeGreaterThan(0);
    await ctx
      .http()
      .get(`${API}/admin/stats`)
      .query({ from: '2026-02-01', to: '2025-01-01' })
      .set(bearer(admin.token))
      .expect(400);
  });

  it('keeps an audit trail of administrative actions', async () => {
    const res = await ctx
      .http()
      .get(`${API}/admin/audit-logs`)
      .query({ actorId: admin.userId })
      .set(bearer(admin.token))
      .expect(200);
    const actions = res.body.data.map(
      (l: { action: string; entity: string }) => `${l.entity}:${l.action}`,
    );
    expect(actions).toEqual(
      expect.arrayContaining(['doctor:create', 'user:block', 'user:unblock']),
    );
  });
});

import { getModelToken } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { User } from '../src/modules/users/schemas/user.schema';
import { Factory, PASSWORD } from './utils/factories';
import { API, bearer, createTestApp, TestContext } from './utils/test-app';

/**
 * Single-document conditional updates are atomic in MongoDB. Some MongoDB-compatible
 * servers used for local runs (FerretDB) don't guarantee it; set TEST_DB_NON_ATOMIC=1
 * there to skip the test that depends on it. CI runs it against real MongoDB.
 */
const itNeedsAtomicUpdates = process.env.TEST_DB_NON_ATOMIC ? it.skip : it;

describe('Auth (e2e)', () => {
  let ctx: TestContext;
  let f: Factory;
  let users: Model<User>;

  beforeAll(async () => {
    ctx = await createTestApp();
    f = new Factory(ctx);
    users = ctx.app.get<Model<User>>(getModelToken(User.name));
  });

  afterAll(() => ctx.close());

  const register = (body: Record<string, unknown>) =>
    ctx.http().post(`${API}/auth/register`).send(body);

  describe('registration and email confirmation', () => {
    it('creates an unconfirmed patient and emails a link, without returning any secret', async () => {
      const email = f.email('reg');
      const res = await register({
        name: 'New Patient',
        email,
        password: PASSWORD,
      }).expect(201);
      expect(res.body).toEqual({ message: expect.any(String), email });
      expect(JSON.stringify(res.body)).not.toMatch(/token|code|activation/i);

      const user = await users.findOne({ email }).lean();
      expect(user).toMatchObject({ role: 'patient', isConfirmed: false });
      expect(ctx.mail.lastTo(email)?.text).toContain(
        '/api/v1/auth/confirm-email?token=',
      );
    });

    it('writes the confirmation email in the language chosen at registration', async () => {
      const email = f.email('arabic');
      await register({
        name: 'Arabic Speaker',
        email,
        password: PASSWORD,
        language: 'ar',
      }).expect(201);
      expect(ctx.mail.lastTo(email)?.subject).toContain(
        'تأكيد بريدك الإلكتروني',
      );
      expect((await users.findOne({ email }).lean())?.language).toBe('ar');
    });

    it('does not accept a role from the client (regression: self-registration as admin)', async () => {
      const res = await register({
        name: 'Mallory',
        email: f.email('mallory'),
        password: PASSWORD,
        role: 'admin',
      }).expect(400);
      expect(res.body.message).toContain('property role should not exist');
    });

    it('enforces the password policy', async () => {
      const res = await register({
        name: 'Weak',
        email: f.email('weak'),
        password: 'short',
      }).expect(400);
      expect(res.body.message.join(' ')).toMatch(/password/);
      await register({
        name: 'NoDigit',
        email: f.email('nodigit'),
        password: 'onlyletters',
      }).expect(400);
    });

    it('answers an already registered email exactly like a new one and tells the owner instead', async () => {
      const fresh = await register({
        name: 'Fresh',
        email: f.email('fresh'),
        password: PASSWORD,
      }).expect(201);

      // Confirmed account: the owner gets an "already have an account" email.
      const owner = await f.patient('Existing Owner');
      const again = await register({
        name: 'Intruder',
        email: owner.email,
        password: 'Other-pass-99',
      }).expect(201);
      expect(again.body).toEqual({ ...fresh.body, email: owner.email });
      expect(ctx.mail.lastTo(owner.email)?.subject).toMatch(
        /already have an account/,
      );
      await f.login(owner.email); // password and account unchanged
      expect(await users.countDocuments({ email: owner.email })).toBe(1);

      // Unconfirmed account: a fresh confirmation link is sent.
      const pending = f.email('pending');
      await register({ name: 'Pending', email: pending, password: PASSWORD });
      await register({
        name: 'Pending 2',
        email: pending,
        password: PASSWORD,
      }).expect(201);
      expect(ctx.mail.lastTo(pending)?.text).toContain('confirm-email?token=');
    });

    it('refuses login until the email is confirmed, then confirms once via the emailed link', async () => {
      const email = f.email('confirm');
      await register({ name: 'Confirm Me', email, password: PASSWORD }).expect(
        201,
      );
      const blocked = await ctx
        .http()
        .post(`${API}/auth/login`)
        .send({ email, password: PASSWORD })
        .expect(403);
      expect(blocked.body.message).toBe('Email address is not confirmed');

      const token = ctx.mail.confirmationTokenFor(email);
      await ctx
        .http()
        .get(`${API}/auth/confirm-email`)
        .query({ token })
        .expect(200);
      await ctx
        .http()
        .get(`${API}/auth/confirm-email`)
        .query({ token })
        .expect(400); // single use
      await ctx
        .http()
        .post(`${API}/auth/login`)
        .send({ email, password: PASSWORD })
        .expect(200);
    });

    it('resends a confirmation link with a generic answer', async () => {
      const email = f.email('resend');
      await register({ name: 'Resend', email, password: PASSWORD }).expect(201);
      const before = ctx.mail.sent.length;
      const a = await ctx
        .http()
        .post(`${API}/auth/resend-confirmation`)
        .send({ email })
        .expect(200);
      const b = await ctx
        .http()
        .post(`${API}/auth/resend-confirmation`)
        .send({ email: 'nobody@test.local' })
        .expect(200);
      expect(a.body).toEqual(b.body);
      expect(ctx.mail.sent.length).toBe(before + 1);
    });
  });

  describe('login, tokens and sessions', () => {
    it('rejects a wrong password (regression: login never checked the password)', async () => {
      const patient = await f.patient();
      const wrong = await ctx
        .http()
        .post(`${API}/auth/login`)
        .send({ email: patient.email, password: 'Wrong-pass-1' })
        .expect(401);
      const unknown = await ctx
        .http()
        .post(`${API}/auth/login`)
        .send({ email: 'ghost@test.local', password: 'Wrong-pass-1' })
        .expect(401);
      expect(wrong.body.message).toBe(unknown.body.message); // no user enumeration
    });

    it('issues an access token that works immediately (regression: tokens were stored invalid)', async () => {
      const patient = await f.patient('Token Holder');
      const me = await ctx
        .http()
        .get(`${API}/users/me`)
        .set(bearer(patient.token))
        .expect(200);
      expect(me.body).toMatchObject({
        name: 'Token Holder',
        role: 'patient',
        patientId: patient.patientId,
      });
      expect(me.body).not.toHaveProperty('passwordHash');
      expect(me.body).not.toHaveProperty('password');
    });

    it('rejects forged, garbage and wrong-scheme tokens', async () => {
      await ctx
        .http()
        .get(`${API}/users/me`)
        .set('Authorization', 'Bearer abc.def.ghi')
        .expect(401);
      await ctx
        .http()
        .get(`${API}/users/me`)
        .set('Authorization', 'Basic Zm9vOmJhcg==')
        .expect(401);
    });

    it('rotates refresh tokens and revokes the session when an old one is replayed', async () => {
      const patient = await f.patient();
      const first = await ctx
        .http()
        .post(`${API}/auth/refresh`)
        .send({ refreshToken: patient.refreshToken })
        .expect(200);
      expect(first.body.refreshToken).not.toBe(patient.refreshToken);
      await ctx
        .http()
        .get(`${API}/users/me`)
        .set(bearer(first.body.accessToken))
        .expect(200);

      // Replaying the rotated token is treated as theft: the whole session dies.
      await ctx
        .http()
        .post(`${API}/auth/refresh`)
        .send({ refreshToken: patient.refreshToken })
        .expect(401);
      await ctx
        .http()
        .get(`${API}/users/me`)
        .set(bearer(first.body.accessToken))
        .expect(401);
      await ctx
        .http()
        .post(`${API}/auth/refresh`)
        .send({ refreshToken: first.body.refreshToken })
        .expect(401);
    });

    it('refuses a wrong secret for a known session without revoking it', async () => {
      const patient = await f.patient();
      const sessionId = patient.refreshToken.split('.')[0];
      await ctx
        .http()
        .post(`${API}/auth/refresh`)
        .send({ refreshToken: `${sessionId}.guessed-secret-guessed-secret` })
        .expect(401);
      // Knowing the session id (it is in every access token) must not end the session.
      await ctx
        .http()
        .get(`${API}/users/me`)
        .set(bearer(patient.token))
        .expect(200);
      await ctx
        .http()
        .post(`${API}/auth/refresh`)
        .send({ refreshToken: patient.refreshToken })
        .expect(200);
    });

    it('logout revokes the current session only (regression: logout did nothing)', async () => {
      const patient = await f.patient();
      const other = await f.login(patient.email);
      await ctx
        .http()
        .post(`${API}/auth/logout`)
        .set(bearer(patient.token))
        .expect(204);
      await ctx
        .http()
        .get(`${API}/users/me`)
        .set(bearer(patient.token))
        .expect(401);
      await ctx
        .http()
        .get(`${API}/users/me`)
        .set(bearer(other.token))
        .expect(200);
    });

    it('logout-all revokes every session', async () => {
      const patient = await f.patient();
      const other = await f.login(patient.email);
      await ctx
        .http()
        .post(`${API}/auth/logout-all`)
        .set(bearer(patient.token))
        .expect(204);
      await ctx
        .http()
        .get(`${API}/users/me`)
        .set(bearer(other.token))
        .expect(401);
    });

    it('lists sessions and signs out one device', async () => {
      const patient = await f.patient();
      const other = await f.login(patient.email);
      const list = await ctx
        .http()
        .get(`${API}/users/me/sessions`)
        .set(bearer(patient.token))
        .expect(200);
      expect(list.body).toHaveLength(2);
      expect(
        list.body.filter((s: { current: boolean }) => s.current),
      ).toHaveLength(1);
      const otherId = list.body.find(
        (s: { current: boolean }) => !s.current,
      ).id;
      await ctx
        .http()
        .delete(`${API}/users/me/sessions/${otherId}`)
        .set(bearer(patient.token))
        .expect(204);
      await ctx
        .http()
        .get(`${API}/users/me`)
        .set(bearer(other.token))
        .expect(401);
    });

    it('blocks sign-in and existing sessions of blocked users', async () => {
      const admin = await f.admin();
      const patient = await f.patient();
      await ctx
        .http()
        .patch(`${API}/admin/users/${patient.userId}/block`)
        .set(bearer(admin.token))
        .send({ blocked: true })
        .expect(200);
      await ctx
        .http()
        .get(`${API}/users/me`)
        .set(bearer(patient.token))
        .expect(401);
      const res = await ctx
        .http()
        .post(`${API}/auth/login`)
        .send({ email: patient.email, password: PASSWORD })
        .expect(403);
      expect(res.body.message).toBe('This account is blocked');
    });
  });

  describe('password reset', () => {
    const forgot = (email: string) =>
      ctx.http().post(`${API}/auth/forgot-password`).send({ email });
    const reset = (email: string, code: string, newPassword = 'Brand-new-99') =>
      ctx
        .http()
        .post(`${API}/auth/reset-password`)
        .send({ email, code, newPassword });

    it('answers identically for known and unknown emails', async () => {
      const patient = await f.patient();
      const known = await forgot(patient.email).expect(200);
      const unknown = await forgot('nobody@test.local').expect(200);
      expect(known.body).toEqual(unknown.body);
      expect(ctx.mail.codeFor(patient.email)).toMatch(/^\d{6}$/);
    });

    it('stores only a hash of the code', async () => {
      const patient = await f.patient();
      await forgot(patient.email).expect(200);
      const code = ctx.mail.codeFor(patient.email);
      const stored = await users
        .findOne({ email: patient.email })
        .select('+passwordReset')
        .lean();
      expect(stored?.passwordReset?.codeHash).toBeDefined();
      expect(JSON.stringify(stored)).not.toContain(code);
    });

    it('resets the password, signs out every device and confirms the email', async () => {
      const patient = await f.patient();
      await forgot(patient.email).expect(200);
      await reset(patient.email, ctx.mail.codeFor(patient.email)).expect(200);
      await ctx
        .http()
        .get(`${API}/users/me`)
        .set(bearer(patient.token))
        .expect(401);
      await ctx
        .http()
        .post(`${API}/auth/login`)
        .send({ email: patient.email, password: PASSWORD })
        .expect(401);
      await f.login(patient.email, 'Brand-new-99');
    });

    it('codes are single use', async () => {
      const patient = await f.patient();
      await forgot(patient.email).expect(200);
      const code = ctx.mail.codeFor(patient.email);
      await reset(patient.email, code).expect(200);
      await reset(patient.email, code, 'Another-pass-7').expect(400);
    });

    it('locks the code after 5 wrong attempts (regression: unlimited brute force)', async () => {
      const patient = await f.patient();
      await forgot(patient.email).expect(200);
      const code = ctx.mail.codeFor(patient.email);
      const wrong = code === '000000' ? '111111' : '000000';
      for (let i = 0; i < 5; i++) {
        const res = await reset(patient.email, wrong).expect(400);
        expect(res.body.message).toBe('Invalid or expired code');
      }
      await reset(patient.email, code).expect(400);
    });

    itNeedsAtomicUpdates(
      'gives parallel guesses no more than 5 attempts in total',
      async () => {
        const patient = await f.patient();
        await forgot(patient.email).expect(200);
        const code = ctx.mail.codeFor(patient.email);
        const wrong = code === '000000' ? '111111' : '000000';
        const results = await Promise.all(
          Array.from({ length: 12 }, () => reset(patient.email, wrong)),
        );
        expect(results.every((r) => r.status === 400)).toBe(true);
        const stored = await users
          .findOne({ email: patient.email })
          .select('+passwordReset')
          .lean();
        expect(stored?.passwordReset?.attempts ?? 5).toBeLessThanOrEqual(5);
        await reset(patient.email, code).expect(400);
      },
    );

    it('issues at most one new code per minute for an account', async () => {
      const patient = await f.patient();
      await forgot(patient.email).expect(200);
      const first = ctx.mail.codeFor(patient.email);
      const sent = ctx.mail.sent.length;
      const res = await forgot(patient.email).expect(200);
      expect(res.body.message).toMatch(/If an account exists/);
      expect(ctx.mail.sent.length).toBe(sent);
      await reset(patient.email, first).expect(200); // the first code still works
    });

    it('rejects expired codes', async () => {
      const patient = await f.patient();
      await forgot(patient.email).expect(200);
      const code = ctx.mail.codeFor(patient.email);
      await users.updateOne(
        { email: patient.email },
        { $set: { 'passwordReset.expiresAt': new Date(Date.now() - 1000) } },
      );
      await reset(patient.email, code).expect(400);
    });
  });

  describe('account settings', () => {
    it('changes the password after verifying the current one and signs out other devices', async () => {
      const patient = await f.patient();
      const other = await f.login(patient.email);
      await ctx
        .http()
        .patch(`${API}/users/me/password`)
        .set(bearer(patient.token))
        .send({
          currentPassword: 'Wrong-pass-1',
          newPassword: 'Changed-pass-8',
        })
        .expect(400);
      await ctx
        .http()
        .patch(`${API}/users/me/password`)
        .set(bearer(patient.token))
        .send({ currentPassword: PASSWORD, newPassword: 'Changed-pass-8' })
        .expect(204);
      await ctx
        .http()
        .get(`${API}/users/me`)
        .set(bearer(patient.token))
        .expect(200);
      await ctx
        .http()
        .get(`${API}/users/me`)
        .set(bearer(other.token))
        .expect(401);
      await f.login(patient.email, 'Changed-pass-8');
    });

    it('updates the profile but never the role or email', async () => {
      const patient = await f.patient();
      await ctx
        .http()
        .patch(`${API}/users/me`)
        .set(bearer(patient.token))
        .send({ role: 'admin' })
        .expect(400);
      const res = await ctx
        .http()
        .patch(`${API}/users/me`)
        .set(bearer(patient.token))
        .send({
          name: 'Renamed',
          phone: '+201001234567',
          dateOfBirth: '1991-02-03',
          appointmentReminders: false,
        })
        .expect(200);
      expect(res.body).toMatchObject({
        name: 'Renamed',
        role: 'patient',
        phone: '+201001234567',
        dateOfBirth: '1991-02-03',
        appointmentReminders: false,
      });
    });
  });
});

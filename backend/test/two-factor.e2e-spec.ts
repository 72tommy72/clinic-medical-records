import { getModelToken } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { base32Decode, timeStep, totpCode } from '../src/modules/security/totp';
import { User } from '../src/modules/users/schemas/user.schema';
import { Factory, PASSWORD, SignedIn } from './utils/factories';
import { API, bearer, createTestApp, TestContext } from './utils/test-app';

/** The code an authenticator app would show, `offset` steps from now. */
const codeFor = (secret: string, offset = 0) =>
  totpCode(base32Decode(secret), timeStep() + offset);

/** See auth.e2e-spec.ts: FerretDB doesn't apply conditional updates atomically. */
const itNeedsAtomicUpdates = process.env.TEST_DB_NON_ATOMIC ? it.skip : it;

describe('Two-factor authentication (e2e)', () => {
  let ctx: TestContext;
  let f: Factory;
  let users: Model<User>;

  beforeAll(async () => {
    ctx = await createTestApp();
    f = new Factory(ctx);
    users = ctx.app.get<Model<User>>(getModelToken(User.name));
  });

  afterAll(() => ctx.close());

  const login = (email: string, password = PASSWORD) =>
    ctx.http().post(`${API}/auth/login`).send({ email, password });
  const second = (challengeToken: string, code: string) =>
    ctx.http().post(`${API}/auth/login/2fa`).send({ challengeToken, code });

  /** Turns 2FA on for a fresh account; returns the secret and recovery codes. */
  async function enrolled(account: SignedIn) {
    const setup = await ctx
      .http()
      .post(`${API}/users/me/2fa/setup`)
      .set(bearer(account.token))
      .send({ password: PASSWORD })
      .expect(200);
    const enabled = await ctx
      .http()
      .post(`${API}/users/me/2fa/enable`)
      .set(bearer(account.token))
      .send({ code: codeFor(setup.body.secret as string) })
      .expect(200);
    return {
      secret: setup.body.secret as string,
      otpauthUri: setup.body.otpauthUri as string,
      recoveryCodes: enabled.body.recoveryCodes as string[],
    };
  }

  it('sets up with the password and a first code; stores the secret encrypted; emails a notice', async () => {
    const doctor = await f.doctor('Dr Secure');
    await ctx
      .http()
      .post(`${API}/users/me/2fa/setup`)
      .set(bearer(doctor.token))
      .send({ password: 'wrong-password-1' })
      .expect(400);
    const other = await f.login(doctor.email); // a second device

    const { secret, otpauthUri, recoveryCodes } = await enrolled(doctor);
    expect(otpauthUri).toMatch(/^otpauth:\/\/totp\/Test%20Clinic%3A/);
    expect(recoveryCodes).toHaveLength(10);

    const stored = await users
      .findOne({ email: doctor.email })
      .select('+twoFactor')
      .lean();
    expect(stored?.twoFactorEnabled).toBe(true);
    expect(JSON.stringify(stored)).not.toContain(secret);
    expect(JSON.stringify(stored)).not.toContain(recoveryCodes[0]);
    expect(ctx.mail.lastTo(doctor.email)?.subject).toMatch(
      /two-factor authentication turned on/,
    );
    // Other devices are signed out; this one stays.
    await ctx
      .http()
      .get(`${API}/users/me`)
      .set(bearer(other.token))
      .expect(401);
    await ctx
      .http()
      .get(`${API}/users/me`)
      .set(bearer(doctor.token))
      .expect(200)
      .expect((r) => expect(r.body.twoFactorEnabled).toBe(true));
  });

  it('signs in in two steps; a code works once; the challenge is not an access token', async () => {
    const patient = await f.patient('Two Step');
    const { secret } = await enrolled(patient);

    const first = await login(patient.email).expect(200);
    expect(first.body).toEqual({
      twoFactorRequired: true,
      challengeToken: expect.any(String),
      expiresIn: 300,
    });
    expect(first.body).not.toHaveProperty('accessToken');
    await ctx
      .http()
      .get(`${API}/users/me`)
      .set(bearer(first.body.challengeToken))
      .expect(401);

    const code = codeFor(secret, 1); // one step ahead is still accepted
    const done = await second(first.body.challengeToken, code).expect(200);
    expect(done.body.accessToken).toEqual(expect.any(String));

    const again = await login(patient.email).expect(200);
    await second(again.body.challengeToken, code).expect(401); // replay
    await second('not-a-jwt', code).expect(400);
  });

  it('accepts each recovery code once', async () => {
    const patient = await f.patient('Recovery User');
    const { recoveryCodes } = await enrolled(patient);
    const challenge = async () =>
      (await login(patient.email).expect(200)).body.challengeToken as string;
    await second(await challenge(), recoveryCodes[0].toLowerCase()).expect(200);
    await second(await challenge(), recoveryCodes[0]).expect(401);
    await second(await challenge(), recoveryCodes[1]).expect(200);
  });

  it('locks the second step after five wrong codes', async () => {
    const patient = await f.patient('Guesser Target');
    const { secret } = await enrolled(patient);
    const token = (await login(patient.email).expect(200)).body
      .challengeToken as string;
    const wrong = codeFor(secret) === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) await second(token, wrong).expect(401);
    await second(token, codeFor(secret, 1)).expect(429);
  });

  it('turns off with password and code; admins can reset it for a locked-out user', async () => {
    const admin = await f.admin();
    const patient = await f.patient('Turns Off');
    const { secret } = await enrolled(patient);
    await ctx
      .http()
      .post(`${API}/users/me/2fa/disable`)
      .set(bearer(patient.token))
      .send({ password: PASSWORD, code: '123456' })
      .expect(400); // a wrong code here must not look like an ended session
    await ctx
      .http()
      .post(`${API}/users/me/2fa/disable`)
      .set(bearer(patient.token))
      .send({ password: PASSWORD, code: codeFor(secret, 1) })
      .expect(204);
    await login(patient.email)
      .expect(200)
      .expect((r) => expect(r.body.accessToken).toEqual(expect.any(String)));

    const lost = await f.patient('Lost Phone');
    await enrolled(lost);
    await ctx
      .http()
      .post(`${API}/admin/users/${lost.userId}/2fa/reset`)
      .set(bearer(lost.token))
      .send({ password: PASSWORD })
      .expect(403);
    await ctx
      .http()
      .post(`${API}/admin/users/${lost.userId}/2fa/reset`)
      .set(bearer(admin.token))
      .send({ password: 'not-my-password1' })
      .expect(400);
    await ctx
      .http()
      .post(`${API}/admin/users/${lost.userId}/2fa/reset`)
      .set(bearer(admin.token))
      .send({ password: PASSWORD })
      .expect(204);
    await ctx.http().get(`${API}/users/me`).set(bearer(lost.token)).expect(401);
    await login(lost.email)
      .expect(200)
      .expect((r) => expect(r.body.accessToken).toEqual(expect.any(String)));
    expect(ctx.mail.lastTo(lost.email)?.subject).toMatch(/turned off/);
  });

  it("won't reset another admin's second factor through the API", async () => {
    const [admin, otherAdmin] = await Promise.all([f.admin(), f.admin()]);
    await enrolled(otherAdmin);
    await ctx
      .http()
      .post(`${API}/admin/users/${otherAdmin.userId}/2fa/reset`)
      .set(bearer(admin.token))
      .send({ password: PASSWORD })
      .expect(400)
      .expect((r) => expect(r.body.message).toMatch(/CLI/));
  });

  itNeedsAtomicUpdates(
    'parallel guesses still get at most five attempts before the lock',
    async () => {
      const patient = await f.patient('Parallel Guesser');
      const { secret } = await enrolled(patient);
      const token = (await login(patient.email).expect(200)).body
        .challengeToken as string;
      const wrong = codeFor(secret) === '000000' ? '111111' : '000000';
      const results = await Promise.all(
        Array.from({ length: 15 }, () => second(token, wrong)),
      );
      expect(
        results.filter((r) => r.status === 401).length,
      ).toBeLessThanOrEqual(5);
      expect(
        results.filter((r) => r.status === 429).length,
      ).toBeGreaterThanOrEqual(10);
    },
  );

  it('refuses a second setup while on, and enable without setup', async () => {
    const patient = await f.patient('Double Setup');
    await ctx
      .http()
      .post(`${API}/users/me/2fa/enable`)
      .set(bearer(patient.token))
      .send({ code: '123456' })
      .expect(400);
    await enrolled(patient);
    await ctx
      .http()
      .post(`${API}/users/me/2fa/setup`)
      .set(bearer(patient.token))
      .send({ password: PASSWORD })
      .expect(409);
  });
});

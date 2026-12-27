import { Language } from '../src/modules/users/schemas/user.schema';
import { Factory, SignedIn, slotAt } from './utils/factories';
import {
  API,
  bearer,
  createTestApp,
  eventually,
  TestContext,
} from './utils/test-app';

describe('Notification channels: SMS, WhatsApp and push (e2e)', () => {
  let ctx: TestContext;
  let f: Factory;
  let doctor: SignedIn;
  let desk: SignedIn;
  let day = 1;

  beforeAll(async () => {
    ctx = await createTestApp();
    f = new Factory(ctx);
    [doctor, desk] = await Promise.all([
      f.doctor('Dr Channel'),
      f.receptionist(),
    ]);
  });

  afterAll(() => ctx.close());

  const http = () => ctx.http();
  const book = (patient: SignedIn) =>
    f.book(patient, doctor, slotAt(day++, 11));
  const setPrefs = (patient: SignedIn, body: Record<string, unknown>) =>
    http()
      .patch(`${API}/users/me`)
      .set(bearer(patient.token))
      .send(body)
      .expect(200);
  const register = (patient: SignedIn, token: string) =>
    http()
      .post(`${API}/users/me/devices`)
      .set(bearer(patient.token))
      .send({ token, platform: 'android' });

  it('the clinic says which channels it offers', async () => {
    ctx.whatsapp.enabled = true;
    const clinic = await http().get(`${API}/clinic`).expect(200);
    expect(clinic.body.messaging).toEqual({
      sms: true,
      whatsapp: true,
      push: true,
      defaultPhoneChannel: 'sms',
    });
    expect(clinic.body.textMessagesEnabled).toBe(true);
  });

  it('sends a WhatsApp template instead of an SMS to patients who prefer it', async () => {
    ctx.whatsapp.enabled = true;
    const patient = await f.patient('WhatsApp Patient', {
      phone: '01005550001',
      language: Language.Arabic,
    });
    await setPrefs(patient, { phoneChannel: 'whatsapp' }).then((r) =>
      expect(r.body.phoneChannel).toBe('whatsapp'),
    );
    await book(patient);
    const sent = ctx.whatsapp.sent.filter((m) => m.to === '+201005550001');
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      event: 'appointment_booked',
      lang: 'ar',
    });
    expect(sent[0].params[0]).toBe('Test Clinic');
    expect(sent[0].params[1]).toBe('Dr Channel');
    expect(sent[0].params[3]).toBe('Test Clinic'); // no branch: the clinic is the place
    expect(ctx.sms.to('01005550001')).toHaveLength(0);

    // Back to SMS.
    await setPrefs(patient, { phoneChannel: 'sms' });
    await book(patient);
    expect(ctx.sms.to('01005550001')).toHaveLength(1);
  });

  it('falls back to SMS when WhatsApp is off, and sends nothing when phone messages are off', async () => {
    ctx.whatsapp.enabled = false;
    const patient = await f.patient('Fallback Patient', {
      phone: '01005550002',
    });
    await setPrefs(patient, { phoneChannel: 'whatsapp' });
    await book(patient);
    expect(ctx.sms.to('01005550002')).toHaveLength(1);
    await setPrefs(patient, { smsNotifications: false });
    await book(patient);
    expect(ctx.sms.to('01005550002')).toHaveLength(1);
  });

  it('pushes to the devices of signed-in sessions only, and forgets dead tokens', async () => {
    const patient = await f.patient('Push Patient');
    const token = `fcm-token-${'a'.repeat(30)}`;
    const registered = await register(patient, token).expect(201);
    expect(registered.body).toMatchObject({
      platform: 'android',
      current: true,
      tokenEnding: 'aaaaaa',
    });
    await register(patient, 'short').expect(400);

    const appointment = await book(patient);
    const pushedTo = () => ctx.push.sent.filter((m) => m.token === token);
    await eventually(() => expect(pushedTo()).toHaveLength(1));
    const pushed = pushedTo();
    expect(pushed[0]).toMatchObject({
      title: 'Appointment confirmed',
      data: { type: 'appointment', id: appointment.id },
    });
    expect(pushed[0].body).toContain('Dr. Dr Channel');

    // The front desk cancels: the patient's phone hears about it.
    await http()
      .post(`${API}/appointments/${appointment.id}/cancel`)
      .set(bearer(desk.token))
      .send({ reason: 'Doctor unavailable' })
      .expect(200);
    await eventually(() => expect(pushedTo()).toHaveLength(2));
    expect(pushedTo()[1].title).toBe('Appointment cancelled');

    // Turned off in settings: nothing.
    await setPrefs(patient, { pushNotifications: false });
    await book(patient);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(pushedTo()).toHaveLength(2);
    await setPrefs(patient, { pushNotifications: true });

    // Signed out: the device stops receiving, even if the app forgot to unregister.
    await http()
      .post(`${API}/auth/logout`)
      .set(bearer(patient.token))
      .send({ refreshToken: patient.refreshToken })
      .expect(204);
    const again = await f.login(patient.email);
    await book(again);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(pushedTo()).toHaveLength(2);
    // …and the signed-out device is removed rather than kept forever.
    await http()
      .get(`${API}/users/me/devices`)
      .set(bearer(again.token))
      .expect(200, []);
    expect(
      await ctx.connection.collection('devices').countDocuments({ token }),
    ).toBe(0);

    // Registered again on the new session; FCM then reports the token dead.
    await register(again, token).expect(201);
    ctx.push.dead.add(token);
    await book(again);
    const devices = () =>
      http().get(`${API}/users/me/devices`).set(bearer(again.token));
    let remaining: unknown[] = [{}];
    for (let i = 0; i < 50 && remaining.length; i++) {
      remaining = (await devices().expect(200)).body as unknown[];
      if (remaining.length) await new Promise((r) => setTimeout(r, 20));
    }
    expect(remaining).toEqual([]);
  });

  it('a device moves to whoever signs in on it, and can be unregistered', async () => {
    const first = await f.patient('First Owner');
    const second = await f.patient('Second Owner');
    const token = `shared-phone-${'b'.repeat(30)}`;
    await register(first, token).expect(201);
    await register(second, token).expect(201);
    const firstDevices = await http()
      .get(`${API}/users/me/devices`)
      .set(bearer(first.token))
      .expect(200);
    expect(firstDevices.body).toEqual([]);
    await http()
      .delete(`${API}/users/me/devices`)
      .query({ token })
      .set(bearer(second.token))
      .expect(204);
    const secondDevices = await http()
      .get(`${API}/users/me/devices`)
      .set(bearer(second.token))
      .expect(200);
    expect(secondDevices.body).toEqual([]);
  });
});

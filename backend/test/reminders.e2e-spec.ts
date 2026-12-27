import { RemindersService } from '../src/modules/reminders/reminders.service';
import { Factory, SignedIn, slotAt } from './utils/factories';
import { API, bearer, createTestApp, TestContext } from './utils/test-app';

describe('Appointment reminders (e2e)', () => {
  let ctx: TestContext;
  let f: Factory;
  let doctor: SignedIn;
  let reminders: RemindersService;

  beforeAll(async () => {
    ctx = await createTestApp();
    f = new Factory(ctx);
    doctor = await f.doctor('Dr Remind');
    reminders = ctx.app.get(RemindersService);
  });

  afterAll(() => ctx.close());

  it('emails tomorrow’s patients once, honours opt-outs, and retries failed sends', async () => {
    const [wants, optedOut, failing] = await Promise.all([
      f.patient('Wants Reminder'),
      f.patient('No Reminders'),
      f.patient('Flaky Inbox'),
    ]);
    await ctx
      .http()
      .patch(`${API}/users/me`)
      .set(bearer(optedOut.token))
      .send({ appointmentReminders: false })
      .expect(200);
    await f.book(wants, doctor, slotAt(1, 9));
    await f.book(optedOut, doctor, slotAt(1, 10));
    await f.book(failing, doctor, slotAt(1, 11));
    await f.book(wants, doctor, slotAt(2, 9)); // day after tomorrow: not yet

    // Make the third send fail.
    const originalSend = ctx.mail.send.bind(ctx.mail);
    let calls = 0;
    ctx.mail.send = (message) => {
      calls++;
      return message.to === failing.email
        ? Promise.resolve(false)
        : originalSend(message);
    };

    const first = await reminders.sendTomorrowsReminders();
    expect(first).toEqual({ due: 3, sent: 1, skipped: 1, failed: 1 });
    expect(ctx.mail.lastTo(wants.email)?.subject).toMatch(
      /your appointment on/,
    );
    const reminderTo = (email: string) =>
      ctx.mail.sent.filter(
        (m) => m.to === email && /your appointment on/.test(m.subject),
      );
    expect(reminderTo(optedOut.email)).toHaveLength(0);

    ctx.mail.send = originalSend;
    const second = await reminders.sendTomorrowsReminders();
    expect(second).toEqual({ due: 2, sent: 1, skipped: 1, failed: 0 }); // only the failed one is retried
    expect(reminderTo(failing.email)).toHaveLength(1);
    expect(calls).toBe(2);

    const third = await reminders.sendTomorrowsReminders();
    expect(third.sent).toBe(0);
  });

  it('a rescheduled appointment gets a fresh reminder', async () => {
    const patient = await f.patient('Moved Patient');
    const appt = await f.book(patient, doctor, slotAt(1, 12));
    await reminders.sendTomorrowsReminders();
    await ctx
      .http()
      .patch(`${API}/appointments/${appt.id}`)
      .set(bearer(patient.token))
      .send({ startsAt: slotAt(1, 13).toISOString() })
      .expect(200);
    const result = await reminders.sendTomorrowsReminders();
    expect(result.sent).toBe(1);
  });
});

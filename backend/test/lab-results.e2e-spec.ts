import { getModelToken } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { DiagnosticOrder } from '../src/modules/diagnostics/schemas/diagnostic-order.schema';
import { Factory, PDF_BYTES, SignedIn, slotAt } from './utils/factories';
import {
  API,
  bearer,
  createTestApp,
  eventually,
  TestContext,
} from './utils/test-app';

/**
 * Lab staff, results held until an order is complete, alerts to the ordering doctor,
 * the order work list, and visits that can be documented again after trashing.
 */
describe('Lab staff, held results and re-documented visits (e2e)', () => {
  let ctx: TestContext;
  let f: Factory;
  let admin: SignedIn;
  let desk: SignedIn;
  let doctor: SignedIn;
  let patient: SignedIn;
  let lab: SignedIn;
  let glucose: string;
  let xray: string;
  let visitId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    f = new Factory(ctx);
    [admin, desk, doctor, patient] = await Promise.all([
      f.admin(),
      f.receptionist(),
      f.doctor('Dr Ordering'),
      f.patient('Results Patient'),
    ]);
    visitId = await f.visit(patient, doctor, 'Fatigue');
    const test = (body: Record<string, unknown>) =>
      ctx
        .http()
        .post(`${API}/diagnostics/tests`)
        .set(bearer(admin.token))
        .send(body)
        .expect(201);
    glucose = (
      await test({
        name: 'Fasting glucose',
        type: 'lab',
        unit: 'mg/dL',
        referenceLow: 70,
        referenceHigh: 99,
        criticalLow: 40,
        criticalHigh: 400,
      })
    ).body.id as string;
    xray = (await test({ name: 'Hand X-ray', type: 'imaging' })).body
      .id as string;
  });

  afterAll(() => ctx.close());

  const http = () => ctx.http();
  const order = async (priority: 'routine' | 'urgent', testIds: string[]) =>
    (
      await http()
        .post(`${API}/diagnostics/orders`)
        .set(bearer(doctor.token))
        .send({ visitId, testIds, priority })
        .expect(201)
    ).body as { id: string; items: Array<{ id: string }> };
  const result = (
    orderId: string,
    itemId: string,
    body: Record<string, unknown>,
    token = lab.token,
  ) =>
    http()
      .put(`${API}/diagnostics/orders/${orderId}/items/${itemId}/result`)
      .set(bearer(token))
      .send(body);

  it('admins create lab accounts, who set a password with the emailed code', async () => {
    const email = f.email('lab');
    const created = await http()
      .post(`${API}/admin/lab-staff`)
      .set(bearer(admin.token))
      .send({ name: 'Lab Tech', email })
      .expect(201);
    expect(created.body).toMatchObject({ role: 'lab', inviteSent: true });
    await http()
      .post(`${API}/admin/lab-staff`)
      .set(bearer(desk.token))
      .send({ name: 'Nope', email: f.email('lab') })
      .expect(403);
    await http()
      .post(`${API}/auth/reset-password`)
      .send({
        email,
        code: ctx.mail.codeFor(email),
        newPassword: 'Lab-pass-12',
      })
      .expect(200);
    lab = await f.login(email, 'Lab-pass-12');
  });

  it('lab staff see orders and enter results, and nothing else clinical', async () => {
    const routine = await order('routine', [glucose]);
    const urgent = await order('urgent', [glucose, xray]);
    const list = await http()
      .get(`${API}/diagnostics/orders`)
      .query({ open: true, sort: 'urgent_first' })
      .set(bearer(lab.token))
      .expect(200);
    expect(list.body.data.map((o: { id: string }) => o.id)).toEqual([
      urgent.id,
      routine.id,
    ]);
    expect(list.body.data[0].items[0]).toMatchObject({
      referenceLow: 70,
      referenceHigh: 99,
      criticalLow: 40,
      criticalHigh: 400,
    });
    const tests = await http()
      .get(`${API}/diagnostics/tests`)
      .set(bearer(lab.token))
      .expect(200);
    expect(tests.body.length).toBeGreaterThanOrEqual(2);

    const forbidden = await Promise.all(
      [
        http().get(`${API}/patients/${patient.patientId}`),
        http().get(`${API}/patients/${patient.patientId}/history`),
        http().get(`${API}/medical-visits`),
        http().get(`${API}/medical-visits/${visitId}`),
        http().get(`${API}/prescriptions`),
        http().get(`${API}/medical-files`),
        http().get(`${API}/appointments`),
        http().get(`${API}/billing/invoices`),
        http().get(`${API}/reception/patients`),
        http().post(`${API}/diagnostics/orders`).send({}),
      ].map((r) => r.set(bearer(lab.token))),
    );
    expect(forbidden.map((r) => r.status)).toEqual(forbidden.map(() => 403));
    // Lab staff don't cancel orders: the doctor or an admin does.
    await http()
      .post(`${API}/diagnostics/orders/${routine.id}/cancel`)
      .set(bearer(lab.token))
      .send({ reason: 'Sample lost' })
      .expect(403);
  });

  it('a critical value or a finished urgent order from the lab alerts the ordering doctor, without names', async () => {
    const urgent = await order('urgent', [glucose, xray]);
    const before = ctx.mail.sent.length;
    const critical = await result(urgent.id, urgent.items[0].id, {
      value: '450',
    }).expect(200);
    expect(critical.body.items[0].result).toMatchObject({
      flag: 'critical_high',
      resultedBy: { id: lab.userId, name: 'Lab Tech' },
    });
    await eventually(() =>
      expect(
        ctx.mail.sent
          .slice(before)
          .some(
            (m) => m.to === doctor.email && /Critical result/.test(m.subject),
          ),
      ).toBe(true),
    );
    await result(urgent.id, urgent.items[1].id, {
      report: 'No fracture.',
    }).expect(200);
    await eventually(() =>
      expect(
        ctx.mail.sent
          .slice(before)
          .some(
            (m) =>
              m.to === doctor.email && /Urgent results ready/.test(m.subject),
          ),
      ).toBe(true),
    );
    const toDoctor = ctx.mail.sent
      .slice(before)
      .filter((m) => m.to === doctor.email);
    for (const m of toDoctor) expect(m.text).not.toContain('Results Patient');

    // The doctor's own entries don't alert them.
    const mine = await order('urgent', [glucose]);
    const quiet = ctx.mail.sent.length;
    await result(mine.id, mine.items[0].id, { value: '35' }, doctor.token)
      .expect(200)
      .expect((r) => expect(r.body.items[0].result.flag).toBe('critical_low'));
    await new Promise((r) => setTimeout(r, 100));
    expect(
      ctx.mail.sent.slice(quiet).filter((m) => m.to === doctor.email),
    ).toEqual([]);
  });

  it('result files stay hidden from the patient until the order is complete', async () => {
    const pending = await order('routine', [glucose, xray]);
    const upload = await http()
      .post(`${API}/diagnostics/orders/${pending.id}/files`)
      .set(bearer(lab.token))
      .field('description', 'Hand X-ray film')
      .attach('file', PDF_BYTES, {
        filename: 'xray.pdf',
        contentType: 'application/pdf',
      })
      .expect(201);
    const fileId = upload.body.id as string;
    expect(upload.body.heldForOrderId).toBe(pending.id);
    await result(pending.id, pending.items[1].id, {
      report: 'Normal bones.',
      fileIds: [fileId],
    }).expect(200);

    const asPatient = (path: string) =>
      http().get(`${API}${path}`).set(bearer(patient.token));
    const files = await asPatient('/medical-files').expect(200);
    expect(files.body.data.map((x: { id: string }) => x.id)).not.toContain(
      fileId,
    );
    await asPatient(`/medical-files/${fileId}`).expect(404);
    await asPatient(`/medical-files/${fileId}/download`).expect(404);
    const history = await asPatient(
      `/patients/${patient.patientId}/history`,
    ).expect(200);
    const files0 = history.body.data.flatMap(
      (v: { files: Array<{ id: string }> }) => v.files.map((x) => x.id),
    );
    expect(files0).not.toContain(fileId);
    // The doctor sees it all along.
    await http()
      .get(`${API}/medical-files/${fileId}`)
      .set(bearer(doctor.token))
      .expect(200)
      .expect((r) => expect(r.body.heldForOrderId).toBe(pending.id));

    await result(pending.id, pending.items[0].id, { value: '88' }).expect(200);
    await asPatient(`/medical-files/${fileId}`)
      .expect(200)
      .expect((r) => expect(r.body.heldForOrderId).toBeNull());
  });

  it('filters the order list by status, priority, test and date', async () => {
    const q = (query: Record<string, string>) =>
      http()
        .get(`${API}/diagnostics/orders`)
        .query(query)
        .set(bearer(doctor.token))
        .expect(200)
        .then(
          (r) =>
            r.body.data as Array<{
              status: string;
              priority: string;
              items: Array<{ testId: string }>;
            }>,
        );
    const several = await q({ status: 'completed,in_progress' });
    expect(several.length).toBeGreaterThan(0);
    expect(
      several.every((o) => ['completed', 'in_progress'].includes(o.status)),
    ).toBe(true);
    const urgentOnly = await q({ priority: 'urgent' });
    expect(urgentOnly.every((o) => o.priority === 'urgent')).toBe(true);
    const withXray = await q({ testId: xray });
    expect(withXray.length).toBeGreaterThan(0);
    expect(withXray.every((o) => o.items.some((i) => i.testId === xray))).toBe(
      true,
    );
    expect(await q({ to: '2020-01-01' })).toEqual([]);
    await http()
      .get(`${API}/diagnostics/orders`)
      .query({ status: 'done' })
      .set(bearer(doctor.token))
      .expect(400);
    // The trend chart carries the doctor and the limits.
    const trend = await http()
      .get(`${API}/patients/${patient.patientId}/results`)
      .query({ testId: glucose })
      .set(bearer(doctor.token))
      .expect(200);
    expect(trend.body.data[0]).toMatchObject({
      doctor: { name: 'Dr Ordering' },
      referenceLow: 70,
      referenceHigh: 99,
      criticalHigh: 400,
    });
  });

  it('a trashed visit releases its appointment, which can be documented again', async () => {
    const appointmentId = await f.pastAppointment(patient, doctor, 30);
    const document = () =>
      http()
        .post(`${API}/appointments/${appointmentId}/visit`)
        .set(bearer(doctor.token))
        .send({ complaint: 'Headache', diagnosis: 'Tension headache' });
    const first = (await document().expect(201)).body.id as string;
    await document().expect(409);
    await http()
      .delete(`${API}/medical-visits/${first}`)
      .set(bearer(doctor.token))
      .expect(204);
    const second = (await document().expect(201)).body.id as string;
    expect(second).not.toBe(first);
    // Restoring the first would leave two visits for one appointment.
    await http()
      .post(`${API}/admin/trash/medical-visits/${first}/restore`)
      .set(bearer(admin.token))
      .expect(409);
    await http()
      .delete(`${API}/medical-visits/${second}`)
      .set(bearer(doctor.token))
      .expect(204);
    await http()
      .post(`${API}/admin/trash/medical-visits/${first}/restore`)
      .set(bearer(admin.token))
      .expect(200);
  });

  it('purging a visit purges its lab orders too', async () => {
    const purgedVisit = await f.visit(patient, doctor, 'To purge');
    const created = await http()
      .post(`${API}/diagnostics/orders`)
      .set(bearer(doctor.token))
      .send({ visitId: purgedVisit, testIds: [glucose] })
      .expect(201);
    await http()
      .delete(`${API}/medical-visits/${purgedVisit}`)
      .set(bearer(doctor.token))
      .expect(204);
    await http()
      .delete(`${API}/admin/trash/medical-visits/${purgedVisit}`)
      .set(bearer(admin.token))
      .expect(204);
    const orders = ctx.app.get<Model<DiagnosticOrder>>(
      getModelToken(DiagnosticOrder.name),
    );
    expect(await orders.exists({ _id: created.body.id })).toBeNull();
    // A desk can't bill an order of a trashed visit either.
    const trashedVisit = await f.visit(patient, doctor, 'Trashed');
    const onTrashed = await http()
      .post(`${API}/diagnostics/orders`)
      .set(bearer(doctor.token))
      .send({ visitId: trashedVisit, testIds: [glucose] })
      .expect(201);
    await http()
      .delete(`${API}/medical-visits/${trashedVisit}`)
      .set(bearer(doctor.token))
      .expect(204);
    await http()
      .post(`${API}/billing/invoices`)
      .set(bearer(desk.token))
      .send({
        patientId: patient.patientId,
        orderId: onTrashed.body.id,
        lines: [{ description: 'Glucose', unitPrice: 5000 }],
      })
      .expect(404);
  });

  it('lists appointments with several statuses at once', async () => {
    const booked = await f.book(patient, doctor, slotAt(3, 10));
    const cancelled = await f.book(patient, doctor, slotAt(3, 11));
    await http()
      .post(`${API}/appointments/${cancelled.id}/cancel`)
      .set(bearer(patient.token))
      .send({})
      .expect(200);
    const list = await http()
      .get(`${API}/appointments`)
      .query({ status: 'scheduled,cancelled', limit: 100 })
      .set(bearer(patient.token))
      .expect(200);
    const ids = list.body.data.map((a: { id: string }) => a.id);
    expect(ids).toEqual(expect.arrayContaining([booked.id, cancelled.id]));
    expect(
      list.body.data.every((a: { status: string }) =>
        ['scheduled', 'cancelled'].includes(a.status),
      ),
    ).toBe(true);
    const cancelledOnly = await http()
      .get(`${API}/appointments`)
      .query({ status: 'cancelled' })
      .set(bearer(patient.token))
      .expect(200);
    expect(cancelledOnly.body.data[0]).toMatchObject({
      id: cancelled.id,
      cancelledBy: 'patient',
    });
  });
});

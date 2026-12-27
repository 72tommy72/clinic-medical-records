import { Factory, SignedIn } from './utils/factories';
import { API, bearer, createTestApp, TestContext } from './utils/test-app';

describe('Lab and imaging orders (e2e)', () => {
  let ctx: TestContext;
  let f: Factory;
  let admin: SignedIn;
  let desk: SignedIn;
  let doctor: SignedIn;
  let otherDoctor: SignedIn;
  let patient: SignedIn;
  let otherPatient: SignedIn;
  let hba1c: string;
  let xray: string;
  let unpriced: string;
  let visitId: string;
  let orderId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    f = new Factory(ctx);
    [admin, desk, doctor, otherDoctor, patient, otherPatient] =
      await Promise.all([
        f.admin(),
        f.receptionist(),
        f.doctor('Dr Orders'),
        f.doctor('Dr Stranger'),
        f.patient('Lab Patient'),
        f.patient('Other Lab Patient'),
      ]);
    visitId = await f.visit(patient, doctor, 'Type 2 diabetes follow-up');
  });

  afterAll(() => ctx.close());

  const http = () => ctx.http();
  const test = (body: Record<string, unknown>) =>
    http().post(`${API}/diagnostics/tests`).set(bearer(admin.token)).send(body);
  const result = (
    order: string,
    item: string,
    body: Record<string, unknown>,
    token = doctor.token,
  ) =>
    http()
      .put(`${API}/diagnostics/orders/${order}/items/${item}/result`)
      .set(bearer(token))
      .send(body);

  it('admins keep the test list; doctors read it; the front desk does not', async () => {
    const price = await http()
      .post(`${API}/billing/services`)
      .set(bearer(admin.token))
      .send({ name: 'HbA1c test', price: 25000 })
      .expect(201);
    hba1c = (
      await test({
        name: 'HbA1c',
        type: 'lab',
        unit: '%',
        referenceLow: 4,
        referenceHigh: 5.6,
        criticalHigh: 14,
        billingServiceId: price.body.id,
      }).expect(201)
    ).body.id as string;
    const xrayPrice = await http()
      .post(`${API}/billing/services`)
      .set(bearer(admin.token))
      .send({ name: 'Chest X-ray', price: 30000 })
      .expect(201);
    xray = (
      await test({
        name: 'Chest X-ray',
        type: 'imaging',
        billingServiceId: xrayPrice.body.id,
      }).expect(201)
    ).body.id as string;
    unpriced = (await test({ name: 'Urine analysis', type: 'lab' }).expect(201))
      .body.id as string;
    await test({ name: 'hba1c', type: 'lab' }).expect(409);
    await test({
      name: 'Bad range',
      type: 'lab',
      referenceLow: 10,
      referenceHigh: 5,
    }).expect(400);

    const list = await http()
      .get(`${API}/diagnostics/tests`)
      .query({ type: 'lab' })
      .set(bearer(doctor.token))
      .expect(200);
    expect(list.body.map((t: { name: string }) => t.name)).toEqual([
      'HbA1c',
      'Urine analysis',
    ]);
    await http()
      .get(`${API}/diagnostics/tests`)
      .set(bearer(desk.token))
      .expect(403);

    // A price-list link must exist; null removes it.
    const edit = (body: Record<string, unknown>) =>
      http()
        .patch(`${API}/diagnostics/tests/${unpriced}`)
        .set(bearer(admin.token))
        .send(body);
    await edit({ billingServiceId: '0'.repeat(24) }).expect(400);
    await edit({ billingServiceId: price.body.id })
      .expect(200)
      .expect((r) => expect(r.body.billingServiceId).toBe(price.body.id));
    await edit({ billingServiceId: null })
      .expect(200)
      .expect((r) => expect(r.body.billingServiceId).toBeNull());
  });

  it('the doctor who wrote the visit orders tests on it', async () => {
    const order = (token: string, body: Record<string, unknown> = {}) =>
      http()
        .post(`${API}/diagnostics/orders`)
        .set(bearer(token))
        .send({ visitId, testIds: [hba1c, xray], ...body });
    const created = await order(doctor.token, {
      priority: 'urgent',
      clinicalNotes: 'Poor control, cough for 3 weeks',
    }).expect(201);
    orderId = created.body.id as string;
    expect(created.body).toMatchObject({
      status: 'ordered',
      priority: 'urgent',
      items: [
        { name: 'HbA1c', unit: '%', referenceRange: '4–5.6', result: null },
        { name: 'Chest X-ray', type: 'imaging', result: null },
      ],
    });
    await order(otherDoctor.token).expect(404); // not their patient
    await order(desk.token).expect(403);
    await order(doctor.token, { testIds: ['0'.repeat(24)] }).expect(400);
  });

  it('results are flagged; the patient sees them once the order is complete, and is told', async () => {
    const order = await http()
      .get(`${API}/diagnostics/orders/${orderId}`)
      .set(bearer(doctor.token))
      .expect(200);
    const [a1c, chest] = order.body.items as Array<{ id: string }>;

    await result(orderId, a1c.id, { value: '7.2' }, otherDoctor.token).expect(
      404,
    );
    await result(orderId, a1c.id, {}).expect(400);
    const partial = await result(orderId, a1c.id, {
      value: '7.2',
      comment: 'Above target',
    }).expect(200);
    expect(partial.body.status).toBe('in_progress');
    expect(partial.body.items[0].result).toMatchObject({
      value: '7.2',
      numericValue: 7.2,
      flag: 'high',
    });

    // Not complete: the patient sees the order but no results yet…
    const early = await http()
      .get(`${API}/diagnostics/orders/${orderId}`)
      .set(bearer(patient.token))
      .expect(200);
    expect(early.body.items[0].result).toBeNull();
    // …nor in the record an admin exports for them.
    const exported = await http()
      .get(`${API}/patients/${patient.patientId}/export`)
      .query({ format: 'json' })
      .set(bearer(admin.token))
      .expect(200);
    const exportedOrder = (
      exported.body.visits as Array<{
        orders: Array<{ id: string; items: Array<{ result: unknown }> }>;
      }>
    )
      .flatMap((v) => v.orders)
      .find((o) => o.id === orderId)!;
    expect(exportedOrder.items[0].result).toBeNull();
    // A value is text, even next to a report.
    await result(orderId, a1c.id, { report: 'x', value: 7.2 }).expect(400);

    const file = await f.file(doctor, visitId);
    const foreign = await f.file(
      doctor,
      await f.visit(otherPatient, doctor, 'Other'),
    );
    await result(orderId, chest.id, {
      report: 'Clear lung fields.',
      fileIds: [foreign],
    }).expect(400);
    const done = await result(orderId, chest.id, {
      report: 'Clear lung fields. No consolidation.',
      abnormal: false,
      fileIds: [file],
    }).expect(200);
    expect(done.body.status).toBe('completed');
    expect(done.body.items[1].result).toMatchObject({
      value: 'See report',
      flag: 'normal',
      fileIds: [file],
    });

    const email = ctx.mail.lastTo(patient.email)!;
    expect(email.subject).toContain('your results are ready');
    expect(email.text).not.toContain('7.2'); // no results in the email

    const seen = await http()
      .get(`${API}/diagnostics/orders/${orderId}`)
      .set(bearer(patient.token))
      .expect(200);
    expect(seen.body.items[0].result.value).toBe('7.2');

    // A correction doesn't tell the patient twice.
    const sentBefore = ctx.mail.sent.filter(
      (m) => m.to === patient.email,
    ).length;
    await result(orderId, a1c.id, { value: '7.4' }).expect(200);
    expect(ctx.mail.sent.filter((m) => m.to === patient.email).length).toBe(
      sentBefore,
    );
  });

  it('shows results over time, in the history and in the export', async () => {
    const trend = await http()
      .get(`${API}/patients/me/results`)
      .query({ testId: hba1c })
      .set(bearer(patient.token))
      .expect(200);
    expect(trend.body.data).toEqual([
      expect.objectContaining({
        name: 'HbA1c',
        value: '7.4',
        numericValue: 7.4,
        unit: '%',
        flag: 'high',
        referenceRange: '4–5.6',
      }),
    ]);
    await http()
      .get(`${API}/patients/${patient.patientId}/results`)
      .set(bearer(otherDoctor.token))
      .expect(404);
    await http()
      .get(`${API}/patients/${patient.patientId}/results`)
      .set(bearer(desk.token))
      .expect(403);

    const history = await http()
      .get(`${API}/patients/me/history`)
      .set(bearer(patient.token))
      .expect(200);
    const visit = history.body.data.find(
      (v: { id: string }) => v.id === visitId,
    );
    expect(visit.orders).toHaveLength(1);

    const page = await http()
      .get(`${API}/patients/me/export`)
      .set(bearer(patient.token))
      .expect(200);
    expect(page.text).toContain('HbA1c: 7.4 %');
    expect(page.text).toContain('<strong>High</strong>');
    expect(page.text).toContain('Clear lung fields. No consolidation.');
  });

  it('only the patient, treating doctors and admins read orders', async () => {
    const read = (token: string) =>
      http().get(`${API}/diagnostics/orders/${orderId}`).set(bearer(token));
    await read(otherPatient.token).expect(404);
    await read(otherDoctor.token).expect(404);
    await read(admin.token).expect(200);
    await read(desk.token).expect(403);
    const mine = await http()
      .get(`${API}/diagnostics/orders`)
      .set(bearer(doctor.token))
      .expect(200);
    expect(mine.body.data.map((o: { id: string }) => o.id)).toContain(orderId);
    const theirs = await http()
      .get(`${API}/diagnostics/orders`)
      .query({ patientId: patient.patientId })
      .set(bearer(otherPatient.token))
      .expect(404);
    expect(theirs.body).toBeDefined();
  });

  it('cancels unfinished orders only', async () => {
    const cancel = (id: string) =>
      http()
        .post(`${API}/diagnostics/orders/${id}/cancel`)
        .set(bearer(doctor.token))
        .send({ reason: 'Done elsewhere' });
    await cancel(orderId).expect(409);
    const fresh = await http()
      .post(`${API}/diagnostics/orders`)
      .set(bearer(doctor.token))
      .send({ visitId, testIds: [unpriced] })
      .expect(201);
    await cancel(fresh.body.id)
      .expect(200)
      .expect((r) => expect(r.body.status).toBe('cancelled'));
    await result(fresh.body.id, fresh.body.items[0].id, {
      value: 'Negative',
    }).expect(409);

    // Once a result is in, the order is finished rather than cancelled (the result
    // stays in the record): a test that can't be done is entered as not performed.
    const partly = await http()
      .post(`${API}/diagnostics/orders`)
      .set(bearer(doctor.token))
      .send({ visitId, testIds: [hba1c, unpriced] })
      .expect(201);
    await result(partly.body.id, partly.body.items[0].id, {
      value: '6.1',
    }).expect(200);
    const refused = await cancel(partly.body.id).expect(409);
    expect(refused.body.message).toMatch(/Not performed/);
    await result(partly.body.id, partly.body.items[1].id, {
      value: 'Not performed',
      comment: 'Sample haemolysed',
    })
      .expect(200)
      .expect((r) => expect(r.body.status).toBe('completed'));
  });

  it('the front desk bills an order from its tests’ prices, once', async () => {
    const bill = (body: Record<string, unknown>) =>
      http()
        .post(`${API}/billing/invoices`)
        .set(bearer(desk.token))
        .send({ patientId: patient.patientId, ...body });
    // The desk finds what to bill: test names and prices, never results or notes.
    const billable = (token = desk.token) =>
      http()
        .get(`${API}/billing/billable-orders`)
        .query({ patientId: patient.patientId })
        .set(bearer(token));
    const before = await billable().expect(200);
    expect(
      (before.body as Array<{ id: string }>).find((o) => o.id === orderId),
    ).toMatchObject({
      total: 55000,
      doctor: { name: 'Dr Orders' },
      tests: [
        { name: 'HbA1c', price: 25000 },
        { name: 'Chest X-ray', price: 30000 },
      ],
    });
    // No results or notes: only names and prices (timestamps aside, which may hold
    // any digits).
    const listed = JSON.stringify(
      (before.body as Array<{ tests: unknown[] }>).map((o) => o.tests),
    );
    expect(listed).not.toContain('7.4');
    expect(JSON.stringify(before.body)).not.toContain('Poor control');
    expect(Object.keys(before.body[0]).sort()).toEqual([
      'doctor',
      'id',
      'orderedAt',
      'status',
      'tests',
      'total',
    ]);
    await billable(patient.token).expect(403);
    await billable(doctor.token).expect(403);

    const invoice = await bill({ orderId }).expect(201);
    expect(invoice.body).toMatchObject({
      orderId,
      total: 55000,
      doctor: { name: 'Dr Orders' },
    });
    expect(
      invoice.body.lines.map((l: { description: string }) => l.description),
    ).toEqual(['HbA1c test', 'Chest X-ray']);
    await bill({ orderId }).expect(409);
    const after = await billable().expect(200);
    expect(
      (after.body as Array<{ id: string }>).map((o) => o.id),
    ).not.toContain(orderId);

    const unpricedOrder = await http()
      .post(`${API}/diagnostics/orders`)
      .set(bearer(doctor.token))
      .send({ visitId, testIds: [unpriced] })
      .expect(201);
    await bill({ orderId: unpricedOrder.body.id }).expect(400);
    await bill({ orderId, patientId: otherPatient.patientId }).expect(404);
  });
});

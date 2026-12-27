import { Factory, SignedIn } from './utils/factories';
import {
  API,
  bearer,
  createTestApp,
  eventually,
  TestContext,
} from './utils/test-app';

/**
 * The back office around invoices: previews, duplicates, who did what, the desk's
 * cash-up, refund and void notices, and the insurance claim corrections.
 */
describe('Billing back office (e2e)', () => {
  let ctx: TestContext;
  let f: Factory;
  let admin: SignedIn;
  let desk: SignedIn;
  let otherDesk: SignedIn;
  let doctor: SignedIn;
  let patient: SignedIn;
  let insured: SignedIn;
  let insurerId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    f = new Factory(ctx);
    [admin, desk, otherDesk, doctor, patient, insured] = await Promise.all([
      f.admin('Back Office'),
      f.receptionist('Desk One'),
      f.receptionist('Desk Two'),
      f.doctor('Dr Billing'),
      f.patient('Billed Patient'),
      f.patient('Covered Patient'),
    ]);
    await ctx
      .http()
      .patch(`${API}/doctors/${doctor.doctorId}`)
      .set(bearer(admin.token))
      .send({ consultationFee: 40000 })
      .expect(200);
    insurerId = (
      await ctx
        .http()
        .post(`${API}/billing/insurers`)
        .set(bearer(admin.token))
        .send({ name: 'Nile Health', defaultCoveragePercent: 80 })
        .expect(201)
    ).body.id as string;
    await ctx
      .http()
      .put(`${API}/reception/patients/${insured.patientId}/insurance`)
      .set(bearer(desk.token))
      .send({ insurerId, memberNumber: 'NH-1' })
      .expect(200);
  });

  afterAll(() => ctx.close());

  const http = () => ctx.http();
  const lines = (unitPrice: number) => [{ description: 'Dressing', unitPrice }];
  const invoice = (body: Record<string, unknown>, token = desk.token) =>
    http().post(`${API}/billing/invoices`).set(bearer(token)).send(body);
  const pay = (id: string, amount: number, token = desk.token) =>
    http()
      .post(`${API}/billing/invoices/${id}/payments`)
      .set(bearer(token))
      .send({ amount, method: 'cash' })
      .expect(200);
  const claim = (id: string, step: string, body: Record<string, unknown>) =>
    http()
      .post(`${API}/billing/invoices/${id}/claim/${step}`)
      .set(bearer(admin.token))
      .send(body);

  it('previews an invoice without numbering it, and names the invoice a duplicate would clash with', async () => {
    const appointmentId = await f.pastAppointment(patient, doctor, 5);
    const preview = await http()
      .post(`${API}/billing/invoices/preview`)
      .set(bearer(desk.token))
      .send({ patientId: patient.patientId, appointmentId })
      .expect(200);
    expect(preview.body).toMatchObject({
      total: 40000,
      patientShare: 40000,
      insurerShare: 0,
      existingInvoice: null,
      doctor: { name: 'Dr Billing' },
      lines: [{ description: 'Consultation — Dr. Dr Billing', total: 40000 }],
    });
    const created = await invoice({
      patientId: patient.patientId,
      appointmentId,
    }).expect(201);
    expect(created.body.number).toMatch(/-000001$/); // the preview took no number
    const again = await invoice({
      patientId: patient.patientId,
      appointmentId,
    }).expect(409);
    expect(again.body.details).toEqual({
      invoiceId: created.body.id,
      number: created.body.number,
    });
    const previewAgain = await http()
      .post(`${API}/billing/invoices/preview`)
      .set(bearer(desk.token))
      .send({ patientId: patient.patientId, appointmentId })
      .expect(200);
    expect(previewAgain.body.existingInvoice).toEqual({
      id: created.body.id,
      number: created.body.number,
    });
    // Insurance is split in the preview too.
    const covered = await http()
      .post(`${API}/billing/invoices/preview`)
      .set(bearer(desk.token))
      .send({ patientId: insured.patientId, lines: lines(10000) })
      .expect(200);
    expect(covered.body).toMatchObject({
      insurerShare: 8000,
      patientShare: 2000,
      coverage: { insurerName: 'Nile Health', percent: 80 },
    });
    await http()
      .post(`${API}/billing/invoices/preview`)
      .set(bearer(patient.token))
      .send({ patientId: patient.patientId, lines: lines(100) })
      .expect(403);
  });

  it('shows staff who issued an invoice and who took each payment (not to patients)', async () => {
    const created = await invoice({
      patientId: patient.patientId,
      lines: lines(5000),
    }).expect(201);
    await pay(created.body.id, 2000);
    const staffView = await http()
      .get(`${API}/billing/invoices/${created.body.id}`)
      .set(bearer(admin.token))
      .expect(200);
    expect(staffView.body.issuedBy).toEqual({
      id: desk.userId,
      name: 'Desk One',
    });
    expect(staffView.body.payments[0].by).toEqual({
      id: desk.userId,
      name: 'Desk One',
    });
    const patientView = await http()
      .get(`${API}/billing/invoices/${created.body.id}`)
      .set(bearer(patient.token))
      .expect(200);
    expect(patientView.body.issuedBy).toBeNull();
    expect(patientView.body.payments[0].by).toBeNull();
  });

  it('searches the price list by name', async () => {
    for (const name of ['ECG', 'Echo scan', 'Blood draw'])
      await http()
        .post(`${API}/billing/services`)
        .set(bearer(admin.token))
        .send({ name, price: 1000 })
        .expect(201);
    const found = await http()
      .get(`${API}/billing/services`)
      .query({ search: 'ec' })
      .set(bearer(desk.token))
      .expect(200);
    expect(found.body.data.map((s: { name: string }) => s.name)).toEqual([
      'ECG',
      'Echo scan',
    ]);
    const regexSafe = await http()
      .get(`${API}/billing/services`)
      .query({ search: '.*' })
      .set(bearer(desk.token))
      .expect(200);
    expect(regexSafe.body.data).toEqual([]);
  });

  it("closes the till: each cashier's money by method; receptionists see only their own", async () => {
    const a = await invoice({
      patientId: patient.patientId,
      lines: lines(3000),
    }).expect(201);
    const b = await invoice(
      { patientId: patient.patientId, lines: lines(7000) },
      otherDesk.token,
    ).expect(201);
    await pay(a.body.id, 3000);
    await pay(b.body.id, 7000, otherDesk.token);
    await http()
      .post(`${API}/billing/invoices/${b.body.id}/refunds`)
      .set(bearer(admin.token))
      .send({ amount: 1000, method: 'cash', note: 'Goodwill' })
      .expect(200);

    const own = await http()
      .get(`${API}/billing/reports/desk`)
      .set(bearer(otherDesk.token))
      .query({ cashierId: desk.userId }) // ignored for receptionists
      .expect(200);
    expect(own.body.cashiers).toEqual([
      expect.objectContaining({
        cashier: { id: otherDesk.userId, name: 'Desk Two' },
        received: 7000,
        net: 7000,
      }),
    ]);
    expect(
      own.body.entries.every(
        (e: { cashier: { id: string } }) => e.cashier.id === otherDesk.userId,
      ),
    ).toBe(true);

    const all = await http()
      .get(`${API}/billing/reports/desk`)
      .set(bearer(admin.token))
      .expect(200);
    const byName = Object.fromEntries(
      all.body.cashiers.map((c: { cashier: { name: string } }) => [
        c.cashier.name,
        c,
      ]),
    );
    expect(byName['Back Office']).toMatchObject({ refunded: 1000, net: -1000 });
    expect(byName['Desk Two']).toMatchObject({ received: 7000 });
    expect(all.body.totals.received).toBeGreaterThanOrEqual(10000);
    expect(all.body.byMethod).toEqual(
      expect.arrayContaining([expect.objectContaining({ method: 'cash' })]),
    );
    const one = await http()
      .get(`${API}/billing/reports/desk`)
      .query({ cashierId: desk.userId })
      .set(bearer(admin.token))
      .expect(200);
    expect(
      one.body.cashiers.map((c: { cashier: { id: string } }) => c.cashier.id),
    ).toEqual([desk.userId]);
    const past = await http()
      .get(`${API}/billing/reports/desk`)
      .query({ date: '2020-01-01' })
      .set(bearer(admin.token))
      .expect(200);
    expect(past.body.totals.entries).toBe(0);
    await http()
      .get(`${API}/billing/reports/desk`)
      .query({ date: '01-01-2020' })
      .set(bearer(admin.token))
      .expect(400);
    await http()
      .get(`${API}/billing/reports/desk`)
      .set(bearer(patient.token))
      .expect(403);
  });

  it('tells the patient about a refund and a voided invoice, but not about a correction', async () => {
    const paid = await invoice({
      patientId: patient.patientId,
      lines: lines(6000),
    }).expect(201);
    await pay(paid.body.id, 6000);
    const before = ctx.mail.sent.length;
    await http()
      .post(`${API}/billing/invoices/${paid.body.id}/refunds`)
      .set(bearer(admin.token))
      .send({ amount: 2000, method: 'cash', note: 'Partial refund' })
      .expect(200);
    await eventually(() =>
      expect(
        ctx.mail.sent
          .slice(before)
          .some((m) => m.to === patient.email && /refunded/.test(m.subject)),
      ).toBe(true),
    );
    const beforeCorrection = ctx.mail.sent.length;
    await http()
      .post(`${API}/billing/invoices/${paid.body.id}/refunds`)
      .set(bearer(admin.token))
      .send({
        amount: 1000,
        method: 'cash',
        note: 'Typed wrong',
        correction: true,
      })
      .expect(200);
    await new Promise((r) => setTimeout(r, 100));
    expect(
      ctx.mail.sent
        .slice(beforeCorrection)
        .filter((m) => /refunded/.test(m.subject)),
    ).toEqual([]);

    const unpaid = await invoice({
      patientId: patient.patientId,
      lines: lines(900),
    }).expect(201);
    await http()
      .post(`${API}/billing/invoices/${unpaid.body.id}/void`)
      .set(bearer(admin.token))
      .send({ reason: 'Issued twice' })
      .expect(200);
    await eventually(() =>
      expect(ctx.mail.lastTo(patient.email)?.subject).toMatch(
        new RegExp(`invoice ${unpaid.body.number as string} cancelled`),
      ),
    );
  });

  describe('insurance claims', () => {
    const covered = async (unitPrice = 10000) =>
      (
        await invoice({
          patientId: insured.patientId,
          lines: lines(unitPrice),
        }).expect(201)
      ).body as { id: string; patientShare: number };

    it('reopens a partly approved claim: the declined part comes off the patient again', async () => {
      const inv = await covered();
      await claim(inv.id, 'submit', {}).expect(200);
      const decided = await claim(inv.id, 'decision', {
        approvedAmount: 5000,
      }).expect(200);
      expect(decided.body).toMatchObject({
        patientShare: 5000,
        claim: { status: 'partially_approved' },
      });
      const reopened = await claim(inv.id, 'reopen', {
        note: 'Insurer reviewing the appeal',
      }).expect(200);
      expect(reopened.body).toMatchObject({
        patientShare: 2000,
        status: 'unpaid',
        claim: { status: 'submitted', approvedAmount: null, due: 8000 },
      });
      await claim(inv.id, 'reopen', {}).expect(409);
    });

    it('corrects an insurer payment recorded by mistake', async () => {
      const inv = await covered();
      await pay(inv.id, 2000);
      await claim(inv.id, 'decision', { approvedAmount: 8000 }).expect(200);
      const settled = await claim(inv.id, 'payments', {
        amount: 8000,
        method: 'bank_transfer',
      }).expect(200);
      expect(settled.body).toMatchObject({
        status: 'paid',
        claim: { status: 'paid', due: 0 },
      });
      await claim(inv.id, 'payments', {
        amount: 9000,
        method: 'bank_transfer',
        correction: true,
      }).expect(400);
      const corrected = await claim(inv.id, 'payments', {
        amount: 3000,
        method: 'bank_transfer',
        correction: true,
        note: 'Belonged to another claim',
      }).expect(200);
      expect(corrected.body).toMatchObject({
        status: 'awaiting_insurer',
        claim: {
          status: 'approved',
          paidAmount: 5000,
          due: 3000,
          paidAt: null,
        },
      });
      expect(corrected.body.payments.at(-1)).toMatchObject({
        kind: 'correction',
        payer: 'insurer',
        amount: 3000,
        by: { name: 'Back Office' },
      });
    });

    it('writes off what the insurer won’t pay, or moves it to the patient', async () => {
      const absorbed = await covered();
      await pay(absorbed.id, 2000);
      await claim(absorbed.id, 'decision', { approvedAmount: 8000 }).expect(
        200,
      );
      await claim(absorbed.id, 'payments', {
        amount: 6000,
        method: 'bank_transfer',
      }).expect(200);
      const off = await claim(absorbed.id, 'write-off', {
        note: 'Insurer short-paid; not chasing',
      }).expect(200);
      expect(off.body).toMatchObject({
        status: 'paid',
        patientShare: 2000,
        claim: {
          status: 'written_off',
          writtenOffAmount: 2000,
          writtenOffToPatient: false,
          due: 0,
        },
      });
      await claim(absorbed.id, 'write-off', { note: 'Again' }).expect(409);

      const charged = await covered();
      await claim(charged.id, 'submit', {}).expect(200);
      const before = ctx.mail.sent.length;
      const moved = await claim(charged.id, 'write-off', {
        note: 'Not covered after all',
        chargePatient: true,
      }).expect(200);
      expect(moved.body).toMatchObject({
        patientShare: 10000,
        balance: 10000,
        status: 'unpaid',
        claim: { writtenOffAmount: 8000, writtenOffToPatient: true },
      });
      await eventually(() =>
        expect(
          ctx.mail.sent.slice(before).some((m) => m.to === insured.email),
        ).toBe(true),
      );

      const revenue = await http()
        .get(`${API}/billing/reports/revenue`)
        .set(bearer(admin.token))
        .expect(200);
      expect(revenue.body.writtenOff).toBeGreaterThanOrEqual(2000);
      expect(revenue.body.insurance.writtenOff).toBe(revenue.body.writtenOff);
      const nile = revenue.body.insurance.byInsurer.find(
        (i: { insurerName: string }) => i.insurerName === 'Nile Health',
      );
      expect(nile.writtenOff).toBe(revenue.body.writtenOff);
      expect(nile.declined).toBeGreaterThanOrEqual(8000);
      // billed + overpaid = collected + credited + outstanding + writtenOff
      const r = revenue.body;
      expect(r.billed + r.overpaid).toBe(
        r.collected + r.credited + r.outstanding + r.writtenOff,
      );
    });

    it('sums claims by status, and gives admins each insurer’s open claims and patients', async () => {
      const summary = await http()
        .get(`${API}/billing/claims/summary`)
        .query({ insurerId })
        .set(bearer(admin.token))
        .expect(200);
      expect(summary.body.totals.claims).toBeGreaterThanOrEqual(4);
      const statuses = summary.body.byStatus.map(
        (s: { status: string }) => s.status,
      );
      expect(statuses).toEqual(
        expect.arrayContaining(['submitted', 'approved', 'written_off']),
      );
      const totals = summary.body.byStatus.reduce(
        (sum: number, s: { claims: number }) => sum + s.claims,
        0,
      );
      expect(totals).toBe(summary.body.totals.claims);
      await http()
        .get(`${API}/billing/claims/summary`)
        .set(bearer(desk.token))
        .expect(403);

      const asAdmin = await http()
        .get(`${API}/billing/insurers`)
        .set(bearer(admin.token))
        .expect(200);
      expect(asAdmin.body[0]).toMatchObject({
        name: 'Nile Health',
        insuredPatients: 1,
        openClaims: expect.any(Number),
        claimsDue: expect.any(Number),
      });
      expect(asAdmin.body[0].openClaims).toBeGreaterThanOrEqual(2);
      const asDesk = await http()
        .get(`${API}/billing/insurers`)
        .set(bearer(desk.token))
        .expect(200);
      expect(asDesk.body[0]).toMatchObject({
        insuredPatients: null,
        openClaims: null,
        claimsDue: null,
      });
    });
  });
});

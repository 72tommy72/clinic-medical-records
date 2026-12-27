// This file's clinic charges VAT: set before the app's configuration is loaded.
import './utils/env-with-tax';
import { DateTime } from 'luxon';
import { Factory, SignedIn } from './utils/factories';
import { API, bearer, createTestApp, TestContext } from './utils/test-app';

describe('Insurance claims and tax (e2e)', () => {
  let ctx: TestContext;
  let f: Factory;
  let admin: SignedIn;
  let desk: SignedIn;
  let insured: SignedIn;
  let uninsured: SignedIn;
  let insurerId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    f = new Factory(ctx);
    [admin, desk, insured, uninsured] = await Promise.all([
      f.admin(),
      f.receptionist(),
      f.patient('Insured Patient'),
      f.patient('Paying Patient'),
    ]);
  });

  afterAll(() => ctx.close());

  const http = () => ctx.http();
  const invoice = (body: Record<string, unknown>) =>
    http().post(`${API}/billing/invoices`).set(bearer(desk.token)).send(body);
  const pay = (id: string, amount: number) =>
    http()
      .post(`${API}/billing/invoices/${id}/payments`)
      .set(bearer(desk.token))
      .send({ amount, method: 'cash' });
  const claim = (id: string, step: string, body: Record<string, unknown>) =>
    http()
      .post(`${API}/billing/invoices/${id}/claim/${step}`)
      .set(bearer(admin.token))
      .send(body);

  describe('tax', () => {
    it('charges VAT on taxable items only, after their share of the discount', async () => {
      const peel = await http()
        .post(`${API}/billing/services`)
        .set(bearer(admin.token))
        .send({ name: 'Cosmetic peel', price: 60000, taxable: true })
        .expect(201);
      expect(peel.body.taxable).toBe(true);
      const clinic = await http().get(`${API}/clinic`).expect(200);
      expect(clinic.body.taxRatePercent).toBe(14);

      const res = await invoice({
        patientId: uninsured.patientId,
        lines: [
          { description: 'Consultation', unitPrice: 40000 },
          { serviceId: peel.body.id },
        ],
        discount: 10000,
      }).expect(201);
      expect(res.body).toMatchObject({
        subtotal: 100000,
        discount: 10000,
        taxRate: 14,
        tax: 7560,
        total: 97560,
        patientShare: 97560,
        insurerShare: 0,
        coverage: null,
        claim: null,
      });
      expect(
        res.body.lines.map((l: { taxable: boolean }) => l.taxable),
      ).toEqual([false, true]);
      const page = await http()
        .get(`${API}/billing/invoices/${res.body.id}/print`)
        .set(bearer(desk.token))
        .expect(200);
      expect(page.text).toContain('VAT 14%');
      expect(page.text).toContain('Tax reg. no.: 123-456-789');

      const untaxed = await invoice({
        patientId: uninsured.patientId,
        lines: [{ description: 'Certificate', unitPrice: 5000 }],
      }).expect(201);
      expect(untaxed.body).toMatchObject({ tax: 0, taxRate: 0, total: 5000 });
    });
  });

  describe('insurance', () => {
    it('admins keep the insurers; the front desk records the patient card', async () => {
      const created = await http()
        .post(`${API}/billing/insurers`)
        .set(bearer(admin.token))
        .send({ name: 'Misr Insurance', defaultCoveragePercent: 80 })
        .expect(201);
      insurerId = created.body.id as string;
      await http()
        .post(`${API}/billing/insurers`)
        .set(bearer(admin.token))
        .send({ name: 'misr insurance', defaultCoveragePercent: 50 })
        .expect(409);
      await http()
        .post(`${API}/billing/insurers`)
        .set(bearer(desk.token))
        .send({ name: 'X', defaultCoveragePercent: 50 })
        .expect(403);
      const list = await http()
        .get(`${API}/billing/insurers`)
        .set(bearer(desk.token))
        .expect(200);
      expect(list.body.map((i: { name: string }) => i.name)).toEqual([
        'Misr Insurance',
      ]);

      const card = await http()
        .put(`${API}/reception/patients/${insured.patientId}/insurance`)
        .set(bearer(desk.token))
        .send({ insurerId, memberNumber: 'MI-778812' })
        .expect(200);
      expect(card.body.insurance).toEqual({
        insurerId,
        insurerName: 'Misr Insurance',
        memberNumber: 'MI-778812',
        coveragePercent: null,
        validUntil: null,
      });
      await http()
        .put(`${API}/reception/patients/${insured.patientId}/insurance`)
        .set(bearer(desk.token))
        .send({ insurerId: '0'.repeat(24), memberNumber: 'X-1' })
        .expect(404);
      const me = await http()
        .get(`${API}/patients/me`)
        .set(bearer(insured.token))
        .expect(200);
      expect(me.body.insurance.memberNumber).toBe('MI-778812');
    });

    it('splits the invoice, and follows the claim to a partial approval and payment', async () => {
      const res = await invoice({
        patientId: insured.patientId,
        lines: [{ description: 'Consultation', unitPrice: 35000 }],
      }).expect(201);
      const id = res.body.id as string;
      expect(res.body).toMatchObject({
        total: 35000,
        insurerShare: 28000,
        patientShare: 7000,
        balance: 7000,
        status: 'unpaid',
        coverage: {
          insurerId,
          insurerName: 'Misr Insurance',
          memberNumber: 'MI-778812',
          percent: 80,
        },
        claim: { status: 'pending', amount: 28000, due: 28000 },
      });

      await pay(id, 7001).expect(400); // more than the patient's share
      await pay(id, 7000)
        .expect(200)
        .expect((r) => expect(r.body.status).toBe('awaiting_insurer'));

      await claim(id, 'payments', {
        amount: 1,
        method: 'bank_transfer',
      }).expect(409); // not approved yet
      await claim(id, 'submit', { reference: 'CLM-2026-0091' })
        .expect(200)
        .expect((r) =>
          expect(r.body.claim).toMatchObject({
            status: 'submitted',
            reference: 'CLM-2026-0091',
          }),
        );
      await claim(id, 'decision', { approvedAmount: 30000 }).expect(400);
      const decided = await claim(id, 'decision', {
        approvedAmount: 20000,
        note: 'Consultation cap 200 EGP',
      }).expect(200);
      expect(decided.body).toMatchObject({
        patientShare: 15000,
        insurerShare: 20000,
        balance: 8000,
        status: 'partially_paid',
        claim: {
          status: 'partially_approved',
          approvedAmount: 20000,
          due: 20000,
        },
      });
      const notice = ctx.mail.lastTo(insured.email)!;
      expect(notice.subject).toContain('amount due');
      expect(notice.text).toContain('Misr Insurance did not cover');

      await pay(id, 8000)
        .expect(200)
        .expect((r) => expect(r.body.status).toBe('awaiting_insurer'));
      await claim(id, 'payments', {
        amount: 25000,
        method: 'bank_transfer',
      }).expect(400); // more than approved
      const settled = await claim(id, 'payments', {
        amount: 20000,
        method: 'bank_transfer',
        reference: 'TRX-55120',
      }).expect(200);
      expect(settled.body).toMatchObject({
        status: 'paid',
        claim: { status: 'paid', paidAmount: 20000, due: 0 },
      });
      expect(settled.body.payments.at(-1)).toMatchObject({
        payer: 'insurer',
        amount: 20000,
      });
      // The patient doesn't see the insurer's reasons.
      const seen = await http()
        .get(`${API}/billing/invoices/${id}`)
        .set(bearer(insured.token))
        .expect(200);
      expect(seen.body.claim.note).toBeNull();

      const revenue = await http()
        .get(`${API}/billing/reports/revenue`)
        .set(bearer(admin.token))
        .expect(200);
      expect(revenue.body.insurance).toMatchObject({
        billed: 28000,
        paid: 20000,
        outstanding: 0,
        declined: 8000,
      });
      expect(revenue.body.insurance.byInsurer[0]).toMatchObject({
        insurerName: 'Misr Insurance',
        claims: 1,
        claimed: 28000,
        approved: 20000,
        paid: 20000,
      });
      expect(revenue.body.billed).toBe(
        revenue.body.collected +
          revenue.body.credited +
          revenue.body.outstanding,
      );
    });

    it('a rejected claim leaves everything to the patient', async () => {
      const res = await invoice({
        patientId: insured.patientId,
        lines: [{ description: 'X-ray', unitPrice: 20000 }],
      }).expect(201);
      const rejected = await claim(res.body.id, 'decision', {
        approvedAmount: 0,
        note: 'Not covered',
      }).expect(200);
      expect(rejected.body).toMatchObject({
        patientShare: 20000,
        balance: 20000,
        status: 'unpaid',
        claim: { status: 'rejected', due: 0 },
      });
      await claim(res.body.id, 'decision', { approvedAmount: 0 }).expect(409);
    });

    it('bills the patient alone when asked, or when the card has expired', async () => {
      const without = await invoice({
        patientId: insured.patientId,
        lines: [{ description: 'Certificate', unitPrice: 5000 }],
        useInsurance: false,
      }).expect(201);
      expect(without.body).toMatchObject({
        coverage: null,
        patientShare: 5000,
      });

      const yesterday = DateTime.now()
        .setZone('Africa/Cairo')
        .minus({ days: 1 })
        .toISODate();
      await http()
        .put(`${API}/reception/patients/${insured.patientId}/insurance`)
        .set(bearer(desk.token))
        .send({
          insurerId,
          memberNumber: 'MI-778812',
          coveragePercent: 50,
          validUntil: yesterday,
        })
        .expect(200);
      const expired = await invoice({
        patientId: insured.patientId,
        lines: [{ description: 'Dressing', unitPrice: 8000 }],
      }).expect(201);
      expect(expired.body.coverage).toBeNull();
      await invoice({
        patientId: insured.patientId,
        lines: [{ description: 'Dressing', unitPrice: 8000 }],
        useInsurance: true,
      }).expect(400);

      // A valid card with its own coverage percentage.
      await http()
        .put(`${API}/reception/patients/${insured.patientId}/insurance`)
        .set(bearer(desk.token))
        .send({ insurerId, memberNumber: 'MI-778812', coveragePercent: 50 })
        .expect(200);
      const half = await invoice({
        patientId: insured.patientId,
        lines: [{ description: 'Dressing', unitPrice: 8001 }],
      }).expect(201);
      expect(half.body).toMatchObject({
        insurerShare: 4001,
        patientShare: 4000,
      });
    });

    it('voiding cancels the claim, unless the insurer has already paid', async () => {
      const res = await invoice({
        patientId: insured.patientId,
        lines: [{ description: 'Scan', unitPrice: 10000 }],
      }).expect(201);
      const voided = await http()
        .post(`${API}/billing/invoices/${res.body.id}/void`)
        .set(bearer(admin.token))
        .send({ reason: 'Wrong patient' })
        .expect(200);
      expect(voided.body.claim.status).toBe('cancelled');

      const paidByInsurer = await invoice({
        patientId: insured.patientId,
        lines: [{ description: 'Scan', unitPrice: 10000 }],
      }).expect(201);
      await claim(paidByInsurer.body.id, 'decision', {
        approvedAmount: 5000,
      }).expect(200);
      await claim(paidByInsurer.body.id, 'payments', {
        amount: 5000,
        method: 'bank_transfer',
      }).expect(200);
      await http()
        .post(`${API}/billing/invoices/${paidByInsurer.body.id}/void`)
        .set(bearer(admin.token))
        .send({ reason: 'Wrong patient' })
        .expect(409);
    });

    it('admins list claims by status and insurer; the front desk does not', async () => {
      const pending = await http()
        .get(`${API}/billing/claims`)
        .query({ status: 'pending', insurerId })
        .set(bearer(admin.token))
        .expect(200);
      expect(
        pending.body.data.every(
          (i: { claim: { status: string } }) => i.claim.status === 'pending',
        ),
      ).toBe(true);
      const paid = await http()
        .get(`${API}/billing/claims`)
        .query({ status: 'paid' })
        .set(bearer(admin.token))
        .expect(200);
      expect(paid.body.data).toHaveLength(2);
      await http()
        .get(`${API}/billing/claims`)
        .set(bearer(desk.token))
        .expect(403);
    });

    it("renaming an insurer updates patients' cards", async () => {
      await http()
        .patch(`${API}/billing/insurers/${insurerId}`)
        .set(bearer(admin.token))
        .send({ name: 'Misr Insurance Co.' })
        .expect(200);
      const contact = await http()
        .get(`${API}/reception/patients/${insured.patientId}`)
        .set(bearer(desk.token))
        .expect(200);
      expect(contact.body.insurance.insurerName).toBe('Misr Insurance Co.');
      await http()
        .delete(`${API}/reception/patients/${insured.patientId}/insurance`)
        .set(bearer(desk.token))
        .expect(200)
        .expect((r) => expect(r.body.insurance).toBeNull());
    });
  });
});

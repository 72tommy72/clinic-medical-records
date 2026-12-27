import { DateTime } from 'luxon';
import { Factory, SignedIn, slotAt } from './utils/factories';
import { API, bearer, createTestApp, TestContext } from './utils/test-app';

/** See auth.e2e-spec.ts: FerretDB doesn't apply conditional updates atomically. */
const itNeedsAtomicUpdates = process.env.TEST_DB_NON_ATOMIC ? it.skip : it;

describe('Billing (e2e)', () => {
  let ctx: TestContext;
  let f: Factory;
  let admin: SignedIn;
  let desk: SignedIn;
  let doctor: SignedIn;
  let patient: SignedIn;
  let otherPatient: SignedIn;
  let ecgId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    f = new Factory(ctx);
    [admin, desk, doctor, patient, otherPatient] = await Promise.all([
      f.admin(),
      f.receptionist(),
      f.doctor('Dr Billing'),
      f.patient('Paying Patient'),
      f.patient('Other Payer'),
    ]);
  });

  afterAll(() => ctx.close());

  const http = () => ctx.http();
  const createInvoice = (body: Record<string, unknown>, token = desk.token) =>
    http().post(`${API}/billing/invoices`).set(bearer(token)).send(body);
  const pay = (id: string, body: Record<string, unknown>, token = desk.token) =>
    http()
      .post(`${API}/billing/invoices/${id}/payments`)
      .set(bearer(token))
      .send(body);

  describe('setup', () => {
    it('publishes the clinic currency, and admins set consultation fees', async () => {
      const clinic = await http().get(`${API}/clinic`).expect(200);
      expect(clinic.body).toMatchObject({
        currency: 'EGP',
        currencyDecimals: 2,
        name: 'Test Clinic',
      });

      await http()
        .patch(`${API}/doctors/${doctor.doctorId}`)
        .set(bearer(admin.token))
        .send({ consultationFee: 35000 })
        .expect(200);
      await http()
        .patch(`${API}/doctors/me`)
        .set(bearer(doctor.token))
        .send({ consultationFee: 1 })
        .expect(400); // doctors don't set their own price
      const profile = await http()
        .get(`${API}/doctors/${doctor.doctorId}`)
        .expect(200);
      expect(profile.body.consultationFee).toBe(35000);

      const newDoctor = (consultationFee: number) =>
        http()
          .post(`${API}/admin/doctors`)
          .set(bearer(admin.token))
          .send({
            name: 'Dr Priced',
            email: `priced${consultationFee}@test.local`,
            specialization: 'Dermatology',
            consultationFee,
          });
      await newDoctor(1e12).expect(400); // above the largest amount
      const created = await newDoctor(40000).expect(201);
      const listed = await http()
        .get(`${API}/admin/doctors`)
        .query({ limit: 100 })
        .set(bearer(admin.token))
        .expect(200);
      expect(
        listed.body.data.find((d: { id: string }) => d.id === created.body.id),
      ).toMatchObject({ consultationFee: 40000 });
    });

    it('admins keep the price list; the front desk reads it', async () => {
      const ecg = await http()
        .post(`${API}/billing/services`)
        .set(bearer(admin.token))
        .send({ name: 'ECG', price: 12050 })
        .expect(201);
      ecgId = ecg.body.id as string;
      await http()
        .post(`${API}/billing/services`)
        .set(bearer(admin.token))
        .send({ name: 'ecg', price: 1 })
        .expect(409);
      await http()
        .post(`${API}/billing/services`)
        .set(bearer(desk.token))
        .send({ name: 'X-ray', price: 1 })
        .expect(403);
      const retired = await http()
        .post(`${API}/billing/services`)
        .set(bearer(admin.token))
        .send({ name: 'Old test', price: 500 })
        .expect(201);
      await http()
        .patch(`${API}/billing/services/${retired.body.id}`)
        .set(bearer(admin.token))
        .send({ active: false })
        .expect(200);
      const list = await http()
        .get(`${API}/billing/services`)
        .query({ active: true })
        .set(bearer(desk.token))
        .expect(200);
      expect(list.body.data.map((s: { name: string }) => s.name)).toEqual([
        'ECG',
      ]);
    });
  });

  describe('invoices and payments', () => {
    let appointmentId: string;
    let invoiceId: string;

    it("bills an appointment at the doctor's fee, once, with a yearly sequence number", async () => {
      appointmentId = (await f.book(patient, doctor, slotAt(2, 9))).id;
      const res = await createInvoice({
        patientId: patient.patientId,
        appointmentId,
      }).expect(201);
      invoiceId = res.body.id as string;
      expect(res.body).toMatchObject({
        number: expect.stringMatching(/^INV-\d{4}-000001$/),
        status: 'unpaid',
        subtotal: 35000,
        total: 35000,
        balance: 35000,
        currency: 'EGP',
        doctor: { name: 'Dr Billing' },
        lines: [
          {
            description: 'Consultation — Dr. Dr Billing',
            quantity: 1,
            unitPrice: 35000,
            total: 35000,
          },
        ],
      });
      await createInvoice({
        patientId: patient.patientId,
        appointmentId,
      }).expect(409);
      await createInvoice({
        patientId: otherPatient.patientId,
        appointmentId,
      }).expect(404); // not their appointment
    });

    it('builds invoices from the price list and free lines, with a discount', async () => {
      const res = await createInvoice({
        patientId: patient.patientId,
        lines: [
          { serviceId: ecgId, quantity: 2 },
          { description: 'Medical certificate', unitPrice: 5000 },
        ],
        discount: 4100,
      }).expect(201);
      expect(res.body).toMatchObject({
        number: expect.stringMatching(/-000002$/),
        subtotal: 29100,
        discount: 4100,
        total: 25000,
      });
      await createInvoice({
        patientId: patient.patientId,
        lines: [{ description: 'Too much off', unitPrice: 100 }],
        discount: 200,
      }).expect(400);
      await createInvoice({ patientId: patient.patientId }).expect(400);
      await createInvoice(
        {
          patientId: patient.patientId,
          lines: [{ description: 'x', unitPrice: 1 }],
        },
        doctor.token,
      ).expect(403);
    });

    it('takes partial and full payments, emails a receipt, and refuses overpayment', async () => {
      await pay(invoiceId, { amount: 40000, method: 'cash' }).expect(400);
      const part = await pay(invoiceId, {
        amount: 15000,
        method: 'card',
        reference: 'POS-7781',
      }).expect(200);
      expect(part.body).toMatchObject({
        status: 'partially_paid',
        amountPaid: 15000,
        balance: 20000,
      });
      const receipt = ctx.mail.lastTo(patient.email)!;
      expect(receipt.subject).toMatch(/payment of .*150\.00 received/);
      expect(receipt.text).toMatch(/Remaining balance: .*200\.00/);

      const full = await pay(invoiceId, {
        amount: 20000,
        method: 'wallet',
      }).expect(200);
      expect(full.body).toMatchObject({ status: 'paid', balance: 0 });
      expect(full.body.payments).toHaveLength(2);
      await pay(invoiceId, { amount: 1, method: 'cash' }).expect(409);
      await pay(invoiceId, { amount: 1, method: 'crypto' }).expect(400);
    });

    it('takes online payments once per gateway transaction', async () => {
      const inv = await createInvoice({
        patientId: patient.patientId,
        lines: [{ description: 'Online consult', unitPrice: 10000 }],
      }).expect(201);
      await pay(inv.body.id, { amount: 4000, method: 'online' }).expect(400); // reference required
      await pay(inv.body.id, {
        amount: 4000,
        method: 'online',
        reference: 'TX-1001',
      }).expect(200);
      await pay(inv.body.id, {
        amount: 4000,
        method: 'online',
        reference: 'TX-1001',
      }).expect(409); // a retried webhook
      await pay(inv.body.id, {
        amount: 6000,
        method: 'online',
        reference: 'TX-1002',
      })
        .expect(200)
        .expect((r) => expect(r.body.status).toBe('paid'));
    });

    it('escapes everything on the printable invoice; errors stay JSON', async () => {
      const inv = await createInvoice({
        patientId: patient.patientId,
        lines: [{ description: '<script>alert(1)</script>', unitPrice: 100 }],
        notes: '<img src=x onerror=alert(2)>',
      }).expect(201);
      const page = await http()
        .get(`${API}/billing/invoices/${inv.body.id}/print`)
        .set(bearer(desk.token))
        .expect(200);
      expect(page.text).not.toMatch(/<script>alert|<img src=x/);
      expect(page.text).toContain('&lt;script&gt;');
      const missing = await http()
        .get(`${API}/billing/invoices/${'0'.repeat(24)}/print`)
        .set(bearer(desk.token))
        .expect(404);
      expect(missing.headers['content-type']).toMatch(/application\/json/);
    });

    it('admins refund (with a reason) and void unpaid invoices; the appointment can then be billed again', async () => {
      const refund = (body: Record<string, unknown>, token = admin.token) =>
        http()
          .post(`${API}/billing/invoices/${invoiceId}/refunds`)
          .set(bearer(token))
          .send(body);
      await refund(
        { amount: 100, method: 'cash', note: 'x' },
        desk.token,
      ).expect(403);
      await refund({ amount: 100, method: 'cash' }).expect(400); // reason required
      await refund({ amount: 99999, method: 'cash', note: 'Too much' }).expect(
        400,
      );
      // A refund is money given back and not owed again.
      await refund({ amount: 15000, method: 'card', note: 'Partial' })
        .expect(200)
        .expect((r) =>
          expect(r.body).toMatchObject({
            status: 'paid',
            amountPaid: 20000,
            amountRefunded: 15000,
            balance: 0,
          }),
        );
      await http()
        .post(`${API}/billing/invoices/${invoiceId}/void`)
        .set(bearer(admin.token))
        .send({ reason: 'Billed by mistake' })
        .expect(409); // money still held
      await refund({ amount: 20000, method: 'wallet', note: 'Rest' })
        .expect(200)
        .expect((r) =>
          expect(r.body).toMatchObject({
            status: 'refunded',
            amountPaid: 0,
            amountRefunded: 35000,
            balance: 0,
          }),
        );
      await pay(invoiceId, { amount: 1, method: 'cash' }).expect(409); // nothing is owed
      await refund({ amount: 1, method: 'cash', note: 'More' }).expect(400); // nothing held

      // The patient sees the refunds, not the staff's notes.
      const seen = await http()
        .get(`${API}/billing/invoices/${invoiceId}`)
        .set(bearer(patient.token))
        .expect(200);
      expect(
        seen.body.payments.map((p: { note: string | null }) => p.note),
      ).toEqual([null, null, null, null]);
      const staff = await http()
        .get(`${API}/billing/invoices/${invoiceId}`)
        .set(bearer(admin.token))
        .expect(200);
      expect(
        staff.body.payments.map((p: { note: string | null }) => p.note),
      ).toContain('Partial');

      await http()
        .post(`${API}/billing/invoices/${invoiceId}/void`)
        .set(bearer(admin.token))
        .send({ reason: 'Billed by mistake' })
        .expect(200)
        .expect((r) =>
          expect(r.body).toMatchObject({ status: 'void', balance: 0 }),
        );
      await pay(invoiceId, { amount: 1, method: 'cash' }).expect(409);
      await refund({ amount: 1, method: 'cash', note: 'Void' }).expect(409);
      await createInvoice({
        patientId: patient.patientId,
        appointmentId,
      }).expect(201);
    });

    it('admins correct a payment recorded by mistake: the amount is owed again', async () => {
      const inv = await createInvoice({
        patientId: patient.patientId,
        lines: [{ description: 'Dressing', unitPrice: 10000 }],
      }).expect(201);
      await pay(inv.body.id, { amount: 10000, method: 'cash' }).expect(200);
      const corrected = await http()
        .post(`${API}/billing/invoices/${inv.body.id}/refunds`)
        .set(bearer(admin.token))
        .send({
          amount: 4000,
          method: 'cash',
          note: 'Recorded 100.00, the patient paid 60.00',
          correction: true,
        })
        .expect(200);
      expect(corrected.body).toMatchObject({
        status: 'partially_paid',
        amountPaid: 6000,
        amountRefunded: 0,
        balance: 4000,
      });
      expect(corrected.body.payments[1]).toMatchObject({
        kind: 'correction',
        amount: 4000,
      });
      await pay(inv.body.id, { amount: 4000, method: 'card' })
        .expect(200)
        .expect((r) => expect(r.body.status).toBe('paid'));
    });

    it('refuses to bill a cancelled appointment', async () => {
      const appt = await f.book(patient, doctor, slotAt(3, 9));
      await http()
        .post(`${API}/appointments/${appt.id}/cancel`)
        .set(bearer(desk.token))
        .send({})
        .expect(200);
      await createInvoice({
        patientId: patient.patientId,
        appointmentId: appt.id,
      }).expect(409);
    });

    itNeedsAtomicUpdates(
      'two desks paying the same balance at once: one wins',
      async () => {
        const inv = await createInvoice({
          patientId: patient.patientId,
          lines: [{ description: 'Dressing', unitPrice: 8000 }],
        }).expect(201);
        const results = await Promise.all([
          pay(inv.body.id, { amount: 8000, method: 'cash' }),
          pay(inv.body.id, { amount: 8000, method: 'cash' }),
        ]);
        expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
      },
    );
  });

  describe('access', () => {
    it('patients see and print only their own invoices; doctors see none', async () => {
      const mine = await http()
        .get(`${API}/billing/invoices`)
        .set(bearer(patient.token))
        .expect(200);
      expect(mine.body.data.length).toBeGreaterThanOrEqual(3);
      const theirs = await http()
        .get(`${API}/billing/invoices`)
        .query({ patientId: patient.patientId })
        .set(bearer(otherPatient.token))
        .expect(200);
      expect(theirs.body.data).toEqual([]); // the filter can't widen a patient's scope

      const id = mine.body.data[0].id as string;
      await http()
        .get(`${API}/billing/invoices/${id}`)
        .set(bearer(otherPatient.token))
        .expect(404);
      const page = await http()
        .get(`${API}/billing/invoices/${id}/print`)
        .set(bearer(patient.token))
        .expect(200);
      expect(page.headers['content-type']).toMatch(/text\/html/);
      expect(page.text).toContain(mine.body.data[0].number);
      await pay(id, { amount: 1, method: 'cash' }, patient.token).expect(403);
      await http()
        .get(`${API}/billing/invoices`)
        .set(bearer(doctor.token))
        .expect(403);
    });

    it('admins get the revenue report; the front desk does not', async () => {
      const report = await http()
        .get(`${API}/billing/reports/revenue`)
        .set(bearer(admin.token))
        .expect(200);
      expect(report.body).toMatchObject({
        currency: 'EGP',
        timezone: 'Africa/Cairo',
      });
      expect(report.body.billed).toBe(
        report.body.collected + report.body.credited + report.body.outstanding,
      );
      // Clinic-local dates: a range of today's date only includes today.
      const today = DateTime.now().setZone('Africa/Cairo').toISODate()!;
      const day = await http()
        .get(`${API}/billing/reports/revenue`)
        .query({ from: today })
        .set(bearer(admin.token))
        .expect(200);
      expect(day.body.from).toBe(
        DateTime.fromISO(today, { zone: 'Africa/Cairo' }).toUTC().toISO(),
      );
      expect(report.body.received).toBeGreaterThanOrEqual(35000);
      expect(report.body.refunded).toBe(35000);
      expect(
        report.body.byMethod.find(
          (m: { method: string }) => m.method === 'card',
        ),
      ).toMatchObject({ received: 19000, refunded: 15000 }); // 150.00 + 40.00 by card
      await http()
        .get(`${API}/billing/reports/revenue`)
        .set(bearer(desk.token))
        .expect(403);
    });

    it('audits billing actions', async () => {
      const logs = await http()
        .get(`${API}/admin/audit-logs`)
        .query({ entity: 'invoice', action: 'payment' })
        .set(bearer(admin.token))
        .expect(200);
      expect(logs.body.data.length).toBeGreaterThanOrEqual(2);
    });
  });
});

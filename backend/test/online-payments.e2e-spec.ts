// Online payment is on for this file: set before the app's configuration is loaded.
import './utils/env-with-paymob';
import { paymobTransactionHmac } from '../src/infrastructure/payments/paymob.gateway';
import { Factory, SignedIn } from './utils/factories';
import { API, bearer, createTestApp, TestContext } from './utils/test-app';

/** FerretDB (used for quick local runs) doesn't make findOneAndUpdate atomic. */
const itNeedsAtomicUpdates = process.env.TEST_DB_NON_ATOMIC ? it.skip : it;

describe('Online payments with Paymob (e2e)', () => {
  let ctx: TestContext;
  let f: Factory;
  let admin: SignedIn;
  let desk: SignedIn;
  let patient: SignedIn;
  let stranger: SignedIn;
  const realFetch = global.fetch;
  /** What the fake Paymob answered to each call. */
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
  let nextOrderId = 900_000;
  /** How the fake Paymob answers refunds. */
  let refundMode: 'ok' | 'refused' | 'no-answer' | 'slow' = 'ok';

  beforeAll(async () => {
    global.fetch = jest.fn((input: string | URL, init?: RequestInit) => {
      const url = input.toString();
      const body = JSON.parse(
        typeof init?.body === 'string' ? init.body : '{}',
      ) as Record<string, unknown>;
      calls.push({ url, body });
      const reply = (status: number, json: unknown) =>
        Promise.resolve({
          ok: status < 300,
          status,
          json: () => Promise.resolve(json),
        } as Response);
      if (url.endsWith('/v1/intention/'))
        return reply(201, {
          id: `pi_${nextOrderId}`,
          client_secret: `csk_${nextOrderId}`,
          intention_order_id: ++nextOrderId,
        });
      if (url.endsWith('/api/acceptance/void_refund/refund')) {
        if (refundMode === 'refused')
          return reply(400, { detail: 'Refund not allowed' });
        if (refundMode === 'no-answer')
          return Promise.reject(new Error('The operation was aborted'));
        if (refundMode === 'slow')
          return new Promise<Response>((resolve) =>
            setTimeout(
              () => void reply(200, { success: true }).then(resolve),
              300,
            ),
          );
        return reply(200, { success: true, pending: false });
      }
      return reply(404, {});
    }) as typeof fetch;
    ctx = await createTestApp();
    f = new Factory(ctx);
    [admin, desk, patient, stranger] = await Promise.all([
      f.admin(),
      f.receptionist(),
      f.patient('Online Payer'),
      f.patient('Someone Else'),
    ]);
  });

  afterAll(async () => {
    global.fetch = realFetch;
    await ctx.close();
  });

  const http = () => ctx.http();
  const newInvoice = async (unitPrice = 35000) =>
    (
      await http()
        .post(`${API}/billing/invoices`)
        .set(bearer(desk.token))
        .send({
          patientId: patient.patientId,
          lines: [{ description: 'Consultation', unitPrice }],
        })
        .expect(201)
    ).body as { id: string; number: string };
  const checkout = (invoiceId: string, token = patient.token) =>
    http()
      .post(`${API}/billing/invoices/${invoiceId}/checkout`)
      .set(bearer(token));
  /** A transaction callback as Paymob sends it, signed (or not) with the HMAC secret. */
  const callback = (
    orderId: number,
    amount: number,
    overrides: Record<string, unknown> = {},
    secret = 'test-hmac-secret',
  ) => {
    const obj = {
      id: 5_000_000 + orderId,
      pending: false,
      amount_cents: amount,
      success: true,
      is_auth: false,
      is_capture: false,
      is_standalone_payment: true,
      is_voided: false,
      is_refunded: false,
      is_3d_secure: true,
      integration_id: 4411,
      has_parent_transaction: false,
      error_occured: false,
      currency: 'EGP',
      created_at: '2026-09-26T12:26:24.469855',
      owner: 302852,
      order: { id: orderId, merchant_order_id: null },
      source_data: { pan: '2346', type: 'card', sub_type: 'MasterCard' },
      ...overrides,
    };
    return http()
      .post(`${API}/payments/paymob/webhook`)
      .query({ hmac: paymobTransactionHmac(obj, secret) })
      .send({ type: 'TRANSACTION', obj });
  };

  it('the clinic says online payment is available', async () => {
    const clinic = await http().get(`${API}/clinic`).expect(200);
    expect(clinic.body.onlinePayments).toBe(true);
  });

  it('opens a Paymob checkout for the balance, for the patient or the desk only', async () => {
    const invoice = await newInvoice();
    const res = await checkout(invoice.id).expect(201);
    expect(res.body).toMatchObject({
      amount: 35000,
      currency: 'EGP',
      checkoutUrl: expect.stringMatching(
        /^https:\/\/accept\.paymob\.test\/unifiedcheckout\/\?publicKey=egy_pk_test_public&clientSecret=csk_/,
      ),
    });
    const sent = calls.at(-1)!;
    expect(sent.body).toMatchObject({
      amount: 35000,
      currency: 'EGP',
      payment_methods: [4411, 4412],
      special_reference: expect.stringMatching(/^op_/),
      notification_url: 'http://localhost:3000/api/v1/payments/paymob/webhook',
    });
    await checkout(invoice.id, stranger.token).expect(404);
    await checkout(invoice.id, desk.token).expect(201);

    const status = await http()
      .get(`${API}/billing/online-payments/${res.body.paymentId}`)
      .set(bearer(patient.token))
      .expect(200);
    expect(status.body).toMatchObject({ status: 'pending', amount: 35000 });
    await http()
      .get(`${API}/billing/online-payments/${res.body.paymentId}`)
      .set(bearer(stranger.token))
      .expect(404);
  });

  it('records the payment from a signed callback, once', async () => {
    const invoice = await newInvoice(20000);
    const opened = await checkout(invoice.id).expect(201);
    const orderId = nextOrderId;

    await callback(orderId, 20000, {}, 'wrong-secret').expect(401);
    await callback(orderId, 20000).expect(200, { received: true });
    await callback(orderId, 20000).expect(200); // Paymob retries: harmless

    const paid = await http()
      .get(`${API}/billing/invoices/${invoice.id}`)
      .set(bearer(patient.token))
      .expect(200);
    expect(paid.body).toMatchObject({ status: 'paid', balance: 0 });
    expect(
      paid.body.payments.filter(
        (p: { method: string }) => p.method === 'online',
      ),
    ).toEqual([
      expect.objectContaining({
        kind: 'payment',
        amount: 20000,
        reference: String(5_000_000 + orderId),
      }),
    ]);
    const status = await http()
      .get(`${API}/billing/online-payments/${opened.body.paymentId}`)
      .set(bearer(patient.token))
      .expect(200);
    expect(status.body).toMatchObject({
      status: 'succeeded',
      transactionId: String(5_000_000 + orderId),
    });
    expect(ctx.mail.lastTo(patient.email)!.subject).toMatch(/200\.00/);
    await checkout(invoice.id).expect(409); // nothing left to pay
  });

  it('ignores failed transactions and amounts that do not match', async () => {
    const invoice = await newInvoice(15000);
    const opened = await checkout(invoice.id).expect(201);
    const orderId = nextOrderId;
    await callback(orderId, 15000, { success: false }).expect(200);
    const failed = await http()
      .get(`${API}/billing/online-payments/${opened.body.paymentId}`)
      .set(bearer(patient.token))
      .expect(200);
    expect(failed.body.status).toBe('failed');

    const second = await checkout(invoice.id).expect(201);
    await callback(nextOrderId, 100).expect(200); // not the amount asked for
    await callback(123456789, 15000).expect(200); // unknown order: acknowledged
    const unpaid = await http()
      .get(`${API}/billing/invoices/${invoice.id}`)
      .set(bearer(desk.token))
      .expect(200);
    expect(unpaid.body.status).toBe('unpaid');

    // The mismatch waits for an admin, with what the gateway reported.
    const attempts = await http()
      .get(`${API}/billing/invoices/${invoice.id}/online-payments`)
      .set(bearer(desk.token))
      .expect(200);
    expect(attempts.body.map((p: { status: string }) => p.status)).toEqual([
      'needs_review',
      'failed',
    ]);
    expect(attempts.body[0]).toMatchObject({
      id: second.body.paymentId,
      reportedAmount: 100,
      reportedCurrency: 'EGP',
    });
    const mine = await http()
      .get(`${API}/billing/invoices/${invoice.id}/online-payments`)
      .set(bearer(patient.token))
      .expect(200);
    expect(mine.body[0]).toMatchObject({
      status: 'needs_review',
      reportedAmount: null,
    });
    await http()
      .get(`${API}/billing/invoices/${invoice.id}/online-payments`)
      .set(bearer(stranger.token))
      .expect(404);
    const review = await http()
      .get(`${API}/billing/online-payments`)
      .query({ status: 'needs_review' })
      .set(bearer(admin.token))
      .expect(200);
    expect(review.body.data.map((p: { id: string }) => p.id)).toContain(
      second.body.paymentId,
    );
    await http()
      .get(`${API}/billing/online-payments`)
      .set(bearer(desk.token))
      .expect(403);
    const resolve = (id: string) =>
      http()
        .post(`${API}/billing/online-payments/${id}/resolve`)
        .set(bearer(admin.token))
        .send({ note: 'Refunded the 1.00 in the Paymob dashboard' });
    await resolve(second.body.paymentId)
      .expect(200)
      .expect((r) =>
        expect(r.body).toMatchObject({
          status: 'resolved',
          reviewNote: 'Refunded the 1.00 in the Paymob dashboard',
        }),
      );
    await resolve(second.body.paymentId).expect(409);
    await resolve('0'.repeat(24)).expect(404);
  });

  it('describes the checkout with the clinic and the invoice number only', async () => {
    const invoice = await newInvoice(5000);
    await checkout(invoice.id).expect(201);
    const intention = calls
      .filter((c) => c.url.endsWith('/v1/intention/'))
      .at(-1)!;
    expect(JSON.stringify(intention.body)).toContain(
      `Test Clinic · ${invoice.number}`,
    );
    const clinic = await http().get(`${API}/clinic`).expect(200);
    expect(clinic.body.paymentProvider).toBe('paymob');
  });

  it('a late online payment after a desk payment shows as overpaid and is refunded through Paymob', async () => {
    const invoice = await newInvoice(10000);
    await checkout(invoice.id).expect(201);
    const orderId = nextOrderId;
    await http()
      .post(`${API}/billing/invoices/${invoice.id}/payments`)
      .set(bearer(desk.token))
      .send({ amount: 10000, method: 'cash' })
      .expect(200);
    await callback(orderId, 10000).expect(200);
    const overpaid = await http()
      .get(`${API}/billing/invoices/${invoice.id}`)
      .set(bearer(admin.token))
      .expect(200);
    expect(overpaid.body).toMatchObject({
      amountPaid: 20000,
      balance: 0,
      overpaid: 10000,
    });
    const revenue = await http()
      .get(`${API}/billing/reports/revenue`)
      .set(bearer(admin.token))
      .expect(200);
    expect(revenue.body.overpaid).toBe(10000);
    expect(revenue.body.billed + revenue.body.overpaid).toBe(
      revenue.body.collected + revenue.body.credited + revenue.body.outstanding,
    );

    const transactionId = String(5_000_000 + orderId);
    const refund = (body: Record<string, unknown>) =>
      http()
        .post(`${API}/billing/invoices/${invoice.id}/refunds`)
        .set(bearer(admin.token))
        .send({ method: 'online', note: 'Paid twice', ...body });
    await refund({ amount: 10000 }).expect(400); // which transaction?
    await refund({ amount: 20000, reference: transactionId }).expect(400);
    refundMode = 'refused';
    await refund({ amount: 10000, reference: transactionId }).expect(502);
    refundMode = 'ok';
    const refunded = await refund({
      amount: 10000,
      reference: transactionId,
    }).expect(200);
    // Giving back the overpayment settled nothing: the invoice is paid, not refunded.
    expect(refunded.body).toMatchObject({
      amountPaid: 10000,
      amountRefunded: 10000,
      amountCredited: 0,
      overpaid: 0,
      balance: 0,
      status: 'paid',
      refundInProgress: false,
    });
    expect(calls.at(-1)).toEqual({
      url: 'https://accept.paymob.test/api/acceptance/void_refund/refund',
      body: { transaction_id: Number(transactionId), amount_cents: 10000 },
    });
  });

  /** An invoice paid in full online; returns it with the transaction id. */
  const paidOnline = async (amount: number) => {
    const invoice = await newInvoice(amount);
    await checkout(invoice.id).expect(201);
    const orderId = nextOrderId;
    await callback(orderId, amount).expect(200);
    return { invoice, transactionId: String(5_000_000 + orderId) };
  };
  const refundCalls = () =>
    calls.filter((c) => c.url.endsWith('/void_refund/refund')).length;

  // Two requests racing for the lock: needs a MongoDB with atomic findOneAndUpdate.
  itNeedsAtomicUpdates(
    'never sends the same online refund twice, even when two admins click at once',
    async () => {
      const { invoice, transactionId } = await paidOnline(12000);
      const before = refundCalls();
      refundMode = 'slow';
      const send = () =>
        http()
          .post(`${API}/billing/invoices/${invoice.id}/refunds`)
          .set(bearer(admin.token))
          .send({
            method: 'online',
            amount: 12000,
            reference: transactionId,
            note: 'Cancelled visit',
          });
      const results = await Promise.all([send(), send()]);
      refundMode = 'ok';
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
      expect(refundCalls() - before).toBe(1);
      const after = await http()
        .get(`${API}/billing/invoices/${invoice.id}`)
        .set(bearer(admin.token))
        .expect(200);
      expect(after.body).toMatchObject({
        amountPaid: 0,
        amountRefunded: 12000,
        amountCredited: 12000,
        status: 'refunded',
        refundInProgress: false,
      });
    },
  );

  it('holds refunds when Paymob does not answer, until the dashboard is checked', async () => {
    const { invoice, transactionId } = await paidOnline(9000);
    const refund = (body: Record<string, unknown>) =>
      http()
        .post(`${API}/billing/invoices/${invoice.id}/refunds`)
        .set(bearer(admin.token))
        .send({ note: 'Refund', amount: 9000, ...body });
    refundMode = 'no-answer';
    const lost = await refund({
      method: 'online',
      reference: transactionId,
    }).expect(502);
    expect(lost.body.message).toMatch(/dashboard/);
    refundMode = 'ok';
    // It may have gone through: no second refund, online or cash, for now.
    await refund({ method: 'online', reference: transactionId }).expect(409);
    await refund({ method: 'cash' }).expect(409);
    const held = await http()
      .get(`${API}/billing/invoices/${invoice.id}`)
      .set(bearer(admin.token))
      .expect(200);
    expect(held.body).toMatchObject({
      refundInProgress: true,
      amountPaid: 9000,
    });
    const asPatient = await http()
      .get(`${API}/billing/invoices/${invoice.id}`)
      .set(bearer(patient.token))
      .expect(200);
    expect(asPatient.body.refundInProgress).toBe(false);

    // The dashboard shows it went through: recorded without asking Paymob again.
    const calls = refundCalls();
    const recorded = await refund({
      method: 'online',
      reference: transactionId,
      doneAtProvider: true,
    }).expect(200);
    expect(refundCalls()).toBe(calls);
    expect(recorded.body).toMatchObject({
      amountPaid: 0,
      amountRefunded: 9000,
      status: 'refunded',
      refundInProgress: false,
    });
  });

  it('a refund hold lapses after 15 minutes', async () => {
    const { invoice, transactionId } = await paidOnline(7000);
    refundMode = 'no-answer';
    const refund = () =>
      http()
        .post(`${API}/billing/invoices/${invoice.id}/refunds`)
        .set(bearer(admin.token))
        .send({
          amount: 7000,
          method: 'online',
          reference: transactionId,
          note: 'Refund',
        });
    await refund().expect(502);
    refundMode = 'ok';
    await refund().expect(409);
    await ctx.connection
      .collection('invoices')
      .updateOne(
        { number: invoice.number },
        { $set: { 'refundLock.at': new Date(Date.now() - 16 * 60_000) } },
      );
    await refund().expect(200);
  });

  it('frees an online transaction corrected as a mistake, so it can be recorded again', async () => {
    const invoice = await newInvoice(8000);
    const pay = () =>
      http()
        .post(`${API}/billing/invoices/${invoice.id}/payments`)
        .set(bearer(desk.token))
        .send({ amount: 8000, method: 'online', reference: 'TX-777' });
    await pay().expect(200);
    await pay().expect(409);
    const correct = (body: Record<string, unknown>) =>
      http()
        .post(`${API}/billing/invoices/${invoice.id}/refunds`)
        .set(bearer(admin.token))
        .send({
          amount: 8000,
          method: 'online',
          correction: true,
          note: 'Wrong invoice',
          ...body,
        });
    await correct({}).expect(400); // which transaction?
    const before = refundCalls();
    await correct({ reference: 'TX-777' }).expect(200);
    expect(refundCalls()).toBe(before); // a correction moves no money
    await pay().expect(200);
  });

  it('an overpayment given back stays given back when the insurer declines later', async () => {
    const insurer = await http()
      .post(`${API}/billing/insurers`)
      .set(bearer(admin.token))
      .send({ name: 'Nile Health', defaultCoveragePercent: 80 })
      .expect(201);
    const covered = await f.patient('Covered Payer');
    await http()
      .put(`${API}/reception/patients/${covered.patientId}/insurance`)
      .set(bearer(desk.token))
      .send({ insurerId: insurer.body.id, memberNumber: 'NH-1' })
      .expect(200);
    const created = await http()
      .post(`${API}/billing/invoices`)
      .set(bearer(desk.token))
      .send({
        patientId: covered.patientId,
        lines: [{ description: 'Consultation', unitPrice: 10000 }],
      })
      .expect(201);
    const id = created.body.id as string;
    expect(created.body.patientShare).toBe(2000);
    // The patient pays 20 online while the desk takes the same 20 in cash.
    await checkout(id, covered.token).expect(201);
    const orderId = nextOrderId;
    await http()
      .post(`${API}/billing/invoices/${id}/payments`)
      .set(bearer(desk.token))
      .send({ amount: 2000, method: 'cash' })
      .expect(200);
    await callback(orderId, 2000).expect(200);
    await http()
      .post(`${API}/billing/invoices/${id}/refunds`)
      .set(bearer(admin.token))
      .send({
        amount: 2000,
        method: 'online',
        reference: String(5_000_000 + orderId),
        note: 'Paid twice',
      })
      .expect(200)
      .expect((r) =>
        expect(r.body).toMatchObject({ overpaid: 0, amountCredited: 0 }),
      );
    // The insurer rejects its 80: the patient owes 100 − the 20 kept.
    const rejected = await http()
      .post(`${API}/billing/invoices/${id}/claim/decision`)
      .set(bearer(admin.token))
      .send({ approvedAmount: 0 })
      .expect(200);
    expect(rejected.body).toMatchObject({
      patientShare: 10000,
      balance: 8000,
      status: 'partially_paid',
    });
    const notice = ctx.mail.lastTo(covered.email)!;
    expect(notice.text).toMatch(/did not cover EGP\s80\.00/);
    expect(notice.text).toMatch(/You now owe EGP\s80\.00/);
    const revenue = await http()
      .get(`${API}/billing/reports/revenue`)
      .set(bearer(admin.token))
      .expect(200);
    expect(revenue.body.billed + revenue.body.overpaid).toBe(
      revenue.body.collected + revenue.body.credited + revenue.body.outstanding,
    );
  });
});

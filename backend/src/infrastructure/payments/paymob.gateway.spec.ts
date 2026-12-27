import { GatewayError } from './payment-gateway';
import { PaymobGateway, paymobTransactionHmac } from './paymob.gateway';

const gateway = new PaymobGateway({
  apiUrl: 'https://accept.paymob.com',
  secretKey: 'egy_sk_test_123',
  publicKey: 'egy_pk_test_456',
  hmacSecret: 'HMAC-SECRET',
  integrationIds: [4411, 4412],
});

/** A transaction callback shaped like Paymob's. */
function callback(overrides: Record<string, unknown> = {}) {
  return {
    type: 'TRANSACTION',
    obj: {
      id: 192036465,
      pending: false,
      amount_cents: 35000,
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
      order: { id: 217503754, merchant_order_id: 'op_abc' },
      source_data: { pan: '2346', type: 'card', sub_type: 'MasterCard' },
      ...overrides,
    },
  };
}

describe('PaymobGateway', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  it('accepts a correctly signed callback and reduces it to the event', () => {
    const body = callback();
    const hmac = paymobTransactionHmac(body.obj, 'HMAC-SECRET');
    expect(gateway.verifyCallback({ hmac }, body)).toEqual({
      transactionId: '192036465',
      providerOrderId: '217503754',
      reference: 'op_abc',
      amount: 35000,
      currency: 'EGP',
      succeeded: true,
      pending: false,
    });
  });

  it('refuses a wrong or missing signature, and a changed amount', () => {
    const body = callback();
    const hmac = paymobTransactionHmac(body.obj, 'HMAC-SECRET');
    expect(gateway.verifyCallback({}, body)).toBeNull();
    expect(gateway.verifyCallback({ hmac: 'ab'.repeat(64) }, body)).toBeNull();
    expect(gateway.verifyCallback({ hmac: 'not hex' }, body)).toBeNull();
    const tampered = callback({ amount_cents: 1 });
    expect(gateway.verifyCallback({ hmac }, tampered)).toBeNull();
  });

  it('signs the documented fields in order, booleans as true/false', () => {
    const obj = callback().obj;
    const message =
      '35000' +
      '2026-09-26T12:26:24.469855' +
      'EGP' +
      'false' +
      'false' +
      '192036465' +
      '4411' +
      'true' +
      'false' +
      'false' +
      'false' +
      'true' +
      'false' +
      '217503754' +
      '302852' +
      'false' +
      '2346' +
      'MasterCard' +
      'card' +
      'true';
    const { createHmac } =
      jest.requireActual<typeof import('crypto')>('crypto');
    expect(paymobTransactionHmac(obj, 's')).toBe(
      createHmac('sha512', 's').update(message).digest('hex'),
    );
  });

  it('does not count a failed or pending transaction as paid', () => {
    for (const overrides of [
      { success: false },
      { pending: true, success: false },
      { is_refunded: true },
      { is_voided: true },
      // The refund's own transaction, and an authorization not captured yet.
      { has_parent_transaction: true, is_refund: true },
      { is_auth: true },
    ]) {
      const body = callback(overrides);
      const hmac = paymobTransactionHmac(body.obj, 'HMAC-SECRET');
      expect(gateway.verifyCallback({ hmac }, body)?.succeeded).toBe(false);
    }
  });

  it('creates an intention and builds the unified checkout link', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: () =>
        Promise.resolve({
          id: 'pi_test_1',
          client_secret: 'egy_csk_test_789',
          intention_order_id: 217503754,
        }),
    });
    global.fetch = fetchMock;
    const session = await gateway.createCheckout({
      reference: 'op_abc',
      amount: 35000,
      currency: 'EGP',
      description: 'Invoice INV-2026-000012',
      customer: { name: 'Mona Adel', email: 'mona@example.com', phone: null },
      notificationUrl: 'https://api.clinic.test/api/v1/payments/paymob/webhook',
      redirectionUrl: 'https://app.clinic.test/payments/result?id=op_abc',
      expiresInMinutes: 60,
    });
    expect(session).toEqual({
      checkoutUrl:
        'https://accept.paymob.com/unifiedcheckout/?publicKey=egy_pk_test_456&clientSecret=egy_csk_test_789',
      providerOrderId: '217503754',
      providerIntentionId: 'pi_test_1',
    });
    const [url, init] = fetchMock.mock.calls[0] as [
      string,
      { headers: Record<string, string>; body: string },
    ];
    expect(url).toBe('https://accept.paymob.com/v1/intention/');
    expect(init.headers.Authorization).toBe('Token egy_sk_test_123');
    expect(JSON.parse(init.body)).toMatchObject({
      amount: 35000,
      currency: 'EGP',
      payment_methods: [4411, 4412],
      special_reference: 'op_abc',
      billing_data: {
        first_name: 'Mona',
        last_name: 'Adel',
        email: 'mona@example.com',
        phone_number: 'NA',
      },
      expiration: 3600,
    });
  });

  it('counts the capture of an authorization as the payment', () => {
    const body = callback({ has_parent_transaction: true, is_capture: true });
    const hmac = paymobTransactionHmac(body.obj, 'HMAC-SECRET');
    expect(gateway.verifyCallback({ hmac }, body)?.succeeded).toBe(true);
  });

  it('turns a refusal or an outage into a GatewayError', async () => {
    const respond = (status: number, body: unknown) =>
      jest.fn().mockResolvedValue({
        ok: status < 400,
        status,
        json: () => Promise.resolve(body),
      });
    global.fetch = respond(400, { detail: 'Transaction not found' });
    await expect(gateway.refund('1', 100)).rejects.toMatchObject({
      uncertain: false,
    });
    // HTTP 200 with an unsuccessful refund transaction is a refusal too.
    global.fetch = respond(200, {
      success: false,
      data: { message: 'Refund amount exceeds' },
    });
    await expect(gateway.refund('1', 100)).rejects.toMatchObject({
      message: 'The payment provider refused the refund: Refund amount exceeds',
      uncertain: false,
    });
    // No answer or a server error: Paymob may have refunded anyway.
    global.fetch = jest.fn().mockRejectedValue(new Error('down'));
    await expect(gateway.refund('1', 100)).rejects.toMatchObject({
      uncertain: true,
    });
    global.fetch = respond(502, {});
    await expect(gateway.refund('1', 100)).rejects.toBeInstanceOf(GatewayError);
    await expect(gateway.refund('1', 100)).rejects.toMatchObject({
      uncertain: true,
    });
    global.fetch = respond(200, { success: true, pending: false });
    await expect(gateway.refund('1', 100)).resolves.toBeUndefined();
  });
});

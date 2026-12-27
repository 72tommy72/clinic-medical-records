import { Logger } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';
import {
  CheckoutRequest,
  CheckoutSession,
  GatewayError,
  PaymentGateway,
  TransactionEvent,
} from './payment-gateway';

/** The fields Paymob signs in a transaction callback, in this order. */
const HMAC_FIELDS = [
  'amount_cents',
  'created_at',
  'currency',
  'error_occured',
  'has_parent_transaction',
  'id',
  'integration_id',
  'is_3d_secure',
  'is_auth',
  'is_capture',
  'is_refunded',
  'is_standalone_payment',
  'is_voided',
  'order.id',
  'owner',
  'pending',
  'source_data.pan',
  'source_data.sub_type',
  'source_data.type',
  'success',
] as const;

type Json = Record<string, unknown>;

const pick = (obj: Json, path: string): unknown =>
  path
    .split('.')
    .reduce<unknown>(
      (value, key) =>
        value && typeof value === 'object' ? (value as Json)[key] : undefined,
      obj,
    );

const asText = (value: unknown): string => {
  if (value === null || value === undefined) return '';
  if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  )
    return String(value);
  return JSON.stringify(value);
};

/** The HMAC Paymob sends with a transaction callback (exported for tests). */
export function paymobTransactionHmac(obj: Json, secret: string): string {
  const message = HMAC_FIELDS.map((field) => asText(pick(obj, field))).join('');
  return createHmac('sha512', secret).update(message).digest('hex');
}

export interface PaymobConfig {
  apiUrl: string;
  secretKey: string;
  publicKey: string;
  hmacSecret: string;
  integrationIds: number[];
}

/**
 * Paymob (Accept) through its Intention API and Unified Checkout: the clinic creates
 * an intention for the amount, sends the patient to Paymob's page, and learns the
 * result from the HMAC-signed transaction callback.
 */
export class PaymobGateway extends PaymentGateway {
  readonly name = 'paymob';
  private readonly logger = new Logger(PaymobGateway.name);

  constructor(private readonly config: PaymobConfig) {
    super();
  }

  isEnabled(): boolean {
    return true;
  }

  async createCheckout(request: CheckoutRequest): Promise<CheckoutSession> {
    const [first, ...rest] = request.customer.name.trim().split(/\s+/);
    const response = await this.call('/v1/intention/', {
      amount: request.amount,
      currency: request.currency,
      payment_methods: this.config.integrationIds,
      items: [
        {
          name: request.description.slice(0, 50),
          amount: request.amount,
          description: request.description,
          quantity: 1,
        },
      ],
      billing_data: {
        first_name: first || 'Patient',
        last_name: rest.join(' ') || '-',
        email: request.customer.email,
        phone_number: request.customer.phone ?? 'NA',
      },
      special_reference: request.reference,
      notification_url: request.notificationUrl,
      redirection_url: request.redirectionUrl,
      expiration: request.expiresInMinutes * 60,
    });
    const body = response as {
      client_secret?: string;
      id?: string;
      intention_order_id?: number | string;
    };
    if (!body.client_secret || !body.intention_order_id)
      throw new GatewayError('Paymob did not return a checkout');
    const base = this.config.apiUrl.replace(/\/+$/, '');
    return {
      checkoutUrl: `${base}/unifiedcheckout/?publicKey=${encodeURIComponent(this.config.publicKey)}&clientSecret=${encodeURIComponent(body.client_secret)}`,
      providerOrderId: String(body.intention_order_id),
      providerIntentionId: body.id ?? null,
    };
  }

  verifyCallback(
    query: Record<string, unknown>,
    body: unknown,
  ): TransactionEvent | null {
    const hmac = typeof query.hmac === 'string' ? query.hmac : '';
    const obj =
      body && typeof body === 'object'
        ? ((body as Json).obj as Json | undefined)
        : undefined;
    if (!hmac || !obj || typeof obj !== 'object') return null;
    const expected = Buffer.from(
      paymobTransactionHmac(obj, this.config.hmacSecret),
      'hex',
    );
    const given = Buffer.from(hmac, 'hex');
    if (given.length !== expected.length || !timingSafeEqual(given, expected))
      return null;
    const flag = (path: string) => pick(obj, path) === true;
    const order = pick(obj, 'order') as Json | undefined;
    return {
      transactionId: asText(obj.id),
      providerOrderId: order?.id !== undefined ? asText(order.id) : null,
      reference:
        typeof order?.merchant_order_id === 'string'
          ? order.merchant_order_id
          : null,
      amount: Number(obj.amount_cents),
      currency: asText(obj.currency),
      // A payment the patient made: not an authorization waiting for capture, and not
      // a refund or void (those are transactions of their own, with a parent). A
      // capture of an earlier authorization is the payment.
      succeeded:
        flag('success') &&
        !flag('pending') &&
        !flag('is_voided') &&
        !flag('is_refunded') &&
        !flag('is_refund') &&
        !flag('is_void') &&
        !flag('is_auth') &&
        (!flag('has_parent_transaction') || flag('is_capture')),
      pending: flag('pending'),
    };
  }

  async refund(transactionId: string, amount: number): Promise<void> {
    const body = (await this.call('/api/acceptance/void_refund/refund', {
      transaction_id: Number(transactionId),
      amount_cents: amount,
    })) as Json;
    // The refund is a transaction of its own: HTTP 200 with success false is a refusal.
    if (body.success !== true) {
      const data = body.data as Json | undefined;
      const detail = asText(data?.message ?? body.detail ?? '');
      this.logger.error(
        `Paymob refund of ${transactionId} refused ${detail}`.trim(),
      );
      throw new GatewayError(
        `The payment provider refused the refund${detail ? `: ${detail}` : ''}`,
      );
    }
    if (body.pending === true)
      this.logger.warn(
        `Paymob refund of ${transactionId} is pending at the provider`,
      );
  }

  private async call(path: string, payload: unknown): Promise<unknown> {
    let response: Response;
    try {
      response = await fetch(
        `${this.config.apiUrl.replace(/\/+$/, '')}${path}`,
        {
          method: 'POST',
          headers: {
            Authorization: `Token ${this.config.secretKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(15_000),
        },
      );
    } catch (error) {
      this.logger.error(`Paymob ${path} unreachable`, error as Error);
      // No answer (or none in time): Paymob may still have done it.
      throw new GatewayError('The payment provider did not answer', true);
    }
    const body: unknown = await response.json().catch(() => ({}));
    if (!response.ok) {
      const detail =
        body && typeof body === 'object'
          ? asText((body as Json).detail ?? (body as Json).message ?? '')
          : '';
      this.logger.error(
        `Paymob ${path} failed: HTTP ${response.status} ${detail}`.trim(),
      );
      throw new GatewayError(
        `The payment provider refused the request (HTTP ${response.status})`,
        response.status >= 500,
      );
    }
    return body;
  }
}

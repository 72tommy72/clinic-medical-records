/** What the clinic asks the gateway to charge. Amounts in the currency's minor unit. */
export interface CheckoutRequest {
  /** Our unique reference for this attempt (Paymob's special_reference). */
  reference: string;
  amount: number;
  currency: string;
  description: string;
  customer: { name: string; email: string; phone: string | null };
  /** Where the gateway posts the result (our webhook). */
  notificationUrl: string;
  /** Where the patient's browser goes afterwards. */
  redirectionUrl: string;
  expiresInMinutes: number;
}

export interface CheckoutSession {
  checkoutUrl: string;
  /** The gateway's order id; its callbacks carry it. */
  providerOrderId: string;
  providerIntentionId: string | null;
}

/** A verified transaction callback, reduced to what the clinic needs. */
export interface TransactionEvent {
  transactionId: string;
  providerOrderId: string | null;
  reference: string | null;
  amount: number;
  currency: string;
  /** Captured and final: not pending, voided or refunded. */
  succeeded: boolean;
  pending: boolean;
}

export class GatewayError extends Error {
  /**
   * @param uncertain true when the provider may have acted anyway (no answer in time,
   * a server error): a refund must then be checked in the provider's dashboard
   * before it is tried again.
   */
  constructor(
    message: string,
    readonly uncertain = false,
  ) {
    super(message);
  }
}

/**
 * An online payment provider. The app talks to it only through this class, so a
 * provider other than Paymob (Fawry, Stripe…) is one more implementation.
 */
export abstract class PaymentGateway {
  abstract readonly name: string;
  abstract isEnabled(): boolean;
  abstract createCheckout(request: CheckoutRequest): Promise<CheckoutSession>;
  /**
   * Checks the callback's signature; returns the event, or null when the signature
   * is wrong (the request did not come from the provider).
   */
  abstract verifyCallback(
    query: Record<string, unknown>,
    body: unknown,
  ): TransactionEvent | null;
  /**
   * Gives money back on a captured transaction. Throws GatewayError when refused (or,
   * with `uncertain`, when the outcome is unknown).
   */
  abstract refund(transactionId: string, amount: number): Promise<void>;
}

/** PAYMENT_PROVIDER=none: online payment is off. */
export class DisabledPaymentGateway extends PaymentGateway {
  readonly name = 'none';

  isEnabled(): boolean {
    return false;
  }

  createCheckout(): Promise<CheckoutSession> {
    return Promise.reject(new GatewayError('Online payment is not enabled'));
  }

  verifyCallback(): TransactionEvent | null {
    return null;
  }

  refund(): Promise<void> {
    return Promise.reject(new GatewayError('Online payment is not enabled'));
  }
}

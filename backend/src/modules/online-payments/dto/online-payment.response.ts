import type { OnlinePaymentStatus } from '../schemas/online-payment.schema';

export class CheckoutResponse {
  /** Poll GET /billing/online-payments/:id after the patient comes back. */
  paymentId!: string;
  /** Send the patient's browser here (the gateway's payment page). */
  checkoutUrl!: string;
  amount!: number;
  currency!: string;
  expiresAt!: Date;
}

export class OnlinePaymentResponse {
  id!: string;
  invoiceId!: string;
  amount!: number;
  currency!: string;
  /** expired: still pending after the checkout link stopped working. */
  status!: OnlinePaymentStatus | 'expired';
  provider!: string;
  transactionId!: string | null;
  createdAt!: Date;
  completedAt!: Date | null;
  expiresAt!: Date;
  /** Needs review: what the gateway reported instead (staff only; null otherwise). */
  reportedAmount!: number | null;
  reportedCurrency!: string | null;
  /** How an admin resolved it (staff only). */
  reviewNote!: string | null;
  reviewedAt!: Date | null;
}

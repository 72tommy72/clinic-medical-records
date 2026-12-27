import { ClaimStatus, InvoiceStatus } from './schemas/invoice.schema';

export interface LineInput {
  description: string;
  quantity: number;
  unitPrice: number;
  /** VAT applies to this line (when the clinic charges tax). */
  taxable?: boolean;
}

/** Rounds half up; amounts here are never negative. */
const round = (n: number) => Math.floor(n + 0.5);

/**
 * Line totals, subtotal, tax and total, all in minor units (integers).
 * The discount applies to the whole subtotal; the taxable part of it is taxed after
 * its share of the discount. `taxRatePercent` may have two decimals (14, 5.5).
 */
export function computeTotals<T extends LineInput>(
  lines: T[],
  discount: number,
  taxRatePercent = 0,
) {
  const priced = lines.map((l) => ({
    ...l,
    taxable: l.taxable ?? false,
    total: l.quantity * l.unitPrice,
  }));
  const subtotal = priced.reduce((sum, l) => sum + l.total, 0);
  if (discount > subtotal)
    throw new RangeError('The discount is larger than the subtotal');
  const taxableSubtotal = priced
    .filter((l) => l.taxable)
    .reduce((sum, l) => sum + l.total, 0);
  const taxableDiscount = subtotal
    ? round((discount * taxableSubtotal) / subtotal)
    : 0;
  const basisPoints = Math.round(taxRatePercent * 100);
  const tax = round(
    ((taxableSubtotal - taxableDiscount) * basisPoints) / 10_000,
  );
  return {
    lines: priced,
    subtotal,
    taxableSubtotal,
    tax,
    total: subtotal - discount + tax,
  };
}

/** The insurer's part of a total at a coverage percentage (the patient pays the rest). */
export function insurerShareOf(total: number, coveragePercent: number): number {
  return round((total * coveragePercent) / 100);
}

export interface ClaimAmounts {
  status: ClaimStatus;
  amount: number;
  approvedAmount: number | null;
  paidAmount: number;
}

/** What the insurer still owes on a claim (0 once rejected, written off or cancelled). */
export function insurerDue(claim: ClaimAmounts | null | undefined): number {
  if (!claim) return 0;
  if (
    claim.status === ClaimStatus.Rejected ||
    claim.status === ClaimStatus.WrittenOff ||
    claim.status === ClaimStatus.Cancelled
  )
    return 0;
  const owed = claim.approvedAmount ?? claim.amount;
  return Math.max(0, owed - claim.paidAmount);
}

/** What the patient still owes. `amountCredited`: refunds that settled part of it. */
export function balanceOf(
  patientShare: number,
  amountPaid: number,
  amountCredited: number,
): number {
  return Math.max(0, patientShare - amountPaid - amountCredited);
}

/** Held beyond the patient's share, to be given back. */
export function overpaidOf(
  patientShare: number,
  amountPaid: number,
  amountCredited: number,
): number {
  return Math.max(0, amountPaid + amountCredited - patientShare);
}

/**
 * The part of a refund that settles the invoice: a refund gives money back and is not
 * owed again, so it settles its part like a payment does — except the part that only
 * returns money held beyond the patient's share (an overpayment), which settles
 * nothing. Fixed when the refund is made, so a later change of the patient's share
 * (an insurer declining part of a claim) does not turn a returned overpayment into a
 * write-off.
 */
export function creditOfRefund(
  patientShare: number,
  amountPaid: number,
  amountCredited: number,
  refund: number,
): number {
  return Math.max(
    0,
    refund - overpaidOf(patientShare, amountPaid, amountCredited),
  );
}

/** Status from the amounts (never "void": that is set explicitly). */
export function statusFor(
  patientShare: number,
  amountPaid: number,
  amountCredited: number,
  insurerOwes = 0,
): InvoiceStatus {
  if (balanceOf(patientShare, amountPaid, amountCredited) > 0)
    return amountPaid > 0 || amountCredited > 0
      ? InvoiceStatus.PartiallyPaid
      : InvoiceStatus.Unpaid;
  if (insurerOwes > 0) return InvoiceStatus.AwaitingInsurer;
  return amountPaid === 0 && amountCredited > 0
    ? InvoiceStatus.Refunded
    : InvoiceStatus.Paid;
}

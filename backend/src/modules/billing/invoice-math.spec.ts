import {
  balanceOf,
  computeTotals,
  creditOfRefund,
  overpaidOf,
  insurerDue,
  insurerShareOf,
  statusFor,
} from './invoice-math';
import { ClaimStatus, InvoiceStatus } from './schemas/invoice.schema';

describe('invoice math', () => {
  it('adds lines in minor units and applies the discount', () => {
    const result = computeTotals(
      [
        { description: 'Consultation', quantity: 1, unitPrice: 35000 },
        { description: 'ECG', quantity: 2, unitPrice: 12050 },
      ],
      5000,
    );
    expect(result.lines.map((l) => l.total)).toEqual([35000, 24100]);
    expect(result.subtotal).toBe(59100);
    expect(result.total).toBe(54100);
  });

  it('refuses a discount above the subtotal', () => {
    expect(() =>
      computeTotals([{ description: 'x', quantity: 1, unitPrice: 100 }], 101),
    ).toThrow(RangeError);
  });

  it('derives the status from what was paid', () => {
    expect(statusFor(1000, 0, 0)).toBe(InvoiceStatus.Unpaid);
    expect(statusFor(1000, 400, 0)).toBe(InvoiceStatus.PartiallyPaid);
    expect(statusFor(1000, 1000, 0)).toBe(InvoiceStatus.Paid);
    expect(statusFor(0, 0, 0)).toBe(InvoiceStatus.Paid);
    // Refunds are not owed again: part refunded → still settled.
    expect(statusFor(1000, 700, 300)).toBe(InvoiceStatus.Paid);
    // Everything paid given back.
    expect(statusFor(1000, 0, 1000)).toBe(InvoiceStatus.Refunded);
    // Half paid, then that half refunded: the other half is still owed.
    expect(statusFor(1000, 0, 500)).toBe(InvoiceStatus.PartiallyPaid);
  });

  it('treats giving back an overpayment as settling nothing', () => {
    // Paid 200 on a 100 share (desk + a late online payment): 100 held beyond it.
    expect(overpaidOf(10000, 20000, 0)).toBe(10000);
    // Giving that 100 back credits nothing…
    expect(creditOfRefund(10000, 20000, 0, 10000)).toBe(0);
    expect(balanceOf(10000, 10000, 0)).toBe(0);
    expect(overpaidOf(10000, 10000, 0)).toBe(0);
    // …giving back 150 credits the 50 beyond the overpayment.
    expect(creditOfRefund(10000, 20000, 0, 15000)).toBe(5000);
    // An ordinary partial refund is a credit.
    expect(creditOfRefund(35000, 35000, 0, 15000)).toBe(15000);
    expect(overpaidOf(35000, 20000, 15000)).toBe(0);
  });

  it('keeps a returned overpayment returned when the insurer declines later', () => {
    // Share 30: paid 30 at the desk and 30 online; the extra 30 given back (no credit).
    const credit = creditOfRefund(3000, 6000, 0, 3000);
    expect(credit).toBe(0);
    // The insurer rejects its 70: the patient now owes 100 − 30 paid = 70.
    expect(balanceOf(10000, 3000, credit)).toBe(7000);
  });

  it('never owes a refunded amount again', () => {
    expect(balanceOf(1000, 0, 0)).toBe(1000);
    expect(balanceOf(1000, 400, 0)).toBe(600);
    expect(balanceOf(1000, 700, 300)).toBe(0);
    expect(balanceOf(1000, 0, 500)).toBe(500);
    expect(balanceOf(1000, 0, 1000)).toBe(0);
  });

  it('taxes only taxable lines, after their share of the discount', () => {
    const result = computeTotals(
      [
        { description: 'Consultation', quantity: 1, unitPrice: 40000 },
        {
          description: 'Cosmetic peel',
          quantity: 1,
          unitPrice: 60000,
          taxable: true,
        },
      ],
      10000, // 10% off everything: 6000 of it on the taxable line
      14,
    );
    expect(result.taxableSubtotal).toBe(60000);
    expect(result.tax).toBe(7560); // 14% of 54000
    expect(result.total).toBe(100000 - 10000 + 7560);
    // No tax when the clinic charges none, whatever the flags.
    expect(
      computeTotals(
        [{ description: 'x', quantity: 1, unitPrice: 1000, taxable: true }],
        0,
        0,
      ).tax,
    ).toBe(0);
    // Two-decimal rates round half up to the piastre.
    expect(
      computeTotals(
        [{ description: 'x', quantity: 1, unitPrice: 999, taxable: true }],
        0,
        5.5,
      ).tax,
    ).toBe(55); // 54.945
  });

  it('splits a total between the insurer and the patient', () => {
    expect(insurerShareOf(35000, 80)).toBe(28000);
    expect(insurerShareOf(33333, 50)).toBe(16667);
    expect(insurerShareOf(35000, 0)).toBe(0);
  });

  it('knows what an insurer still owes', () => {
    const claim = {
      status: ClaimStatus.Submitted,
      amount: 28000,
      approvedAmount: null,
      paidAmount: 0,
    };
    expect(insurerDue(null)).toBe(0);
    expect(insurerDue(claim)).toBe(28000);
    expect(
      insurerDue({
        ...claim,
        status: ClaimStatus.PartiallyApproved,
        approvedAmount: 20000,
        paidAmount: 5000,
      }),
    ).toBe(15000);
    expect(
      insurerDue({ ...claim, status: ClaimStatus.Rejected, approvedAmount: 0 }),
    ).toBe(0);
  });

  it('waits for the insurer once the patient has paid their part', () => {
    expect(statusFor(7000, 7000, 0, 28000)).toBe(InvoiceStatus.AwaitingInsurer);
    expect(statusFor(7000, 0, 0, 28000)).toBe(InvoiceStatus.Unpaid);
    expect(statusFor(7000, 7000, 0, 0)).toBe(InvoiceStatus.Paid);
    // Fully covered: nothing for the patient to pay.
    expect(statusFor(0, 0, 0, 35000)).toBe(InvoiceStatus.AwaitingInsurer);
  });
});

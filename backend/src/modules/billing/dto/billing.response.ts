import { BranchSummary } from '../../branches/dto/branch.response';
import { DoctorSummary } from '../../doctors/dto/doctor.response';
import { PatientSummary } from '../../patients/dto/patient.response';
import type {
  ClaimStatus,
  InvoiceStatus,
  Payer,
  PaymentKind,
  PaymentMethod,
} from '../schemas/invoice.schema';

export class BillingServiceResponse {
  id!: string;
  name!: string;
  /** Minor units. */
  price!: number;
  currency!: string;
  taxable!: boolean;
  active!: boolean;
}

export class InvoiceLineResponse {
  description!: string;
  quantity!: number;
  unitPrice!: number;
  total!: number;
  serviceId!: string | null;
  taxable!: boolean;
}

/** A staff member (who issued an invoice or took a payment). */
export class StaffSummary {
  id!: string;
  name!: string;
}

export class InvoicePaymentResponse {
  id!: string;
  kind!: PaymentKind;
  /** Who paid (or was paid back): the patient or the insurer. */
  payer!: Payer;
  amount!: number;
  method!: PaymentMethod;
  reference!: string | null;
  /** Staff note (the reason, for a refund); null for patients. */
  note!: string | null;
  at!: Date;
  /** Who recorded it (null for patients). */
  by!: StaffSummary | null;
}

export class InvoiceCoverageResponse {
  insurerId!: string;
  insurerName!: string;
  memberNumber!: string;
  percent!: number;
}

export class InvoiceClaimResponse {
  status!: ClaimStatus;
  /** Claimed from the insurer. */
  amount!: number;
  /** What the insurer accepted (null until it decides). */
  approvedAmount!: number | null;
  paidAmount!: number;
  /** What the insurer still owes. */
  due!: number;
  reference!: string | null;
  note!: string | null;
  submittedAt!: Date | null;
  decidedAt!: Date | null;
  paidAt!: Date | null;
  /** What was left unpaid when the claim was written off (0 otherwise). */
  writtenOffAmount!: number;
  /** The written-off amount moved to the patient's share. */
  writtenOffToPatient!: boolean;
  writtenOffAt!: Date | null;
}

/** All amounts in the currency's minor unit. */
export class InvoiceResponse {
  id!: string;
  number!: string;
  patient!: PatientSummary;
  doctor!: DoctorSummary | null;
  branch!: BranchSummary | null;
  appointmentId!: string | null;
  /** The lab/imaging order billed, if any. */
  orderId!: string | null;
  lines!: InvoiceLineResponse[];
  subtotal!: number;
  discount!: number;
  /** VAT rate in percent (0: none). */
  taxRate!: number;
  tax!: number;
  /** subtotal − discount + tax. */
  total!: number;
  /** The patient's insurance on this invoice (null: the patient pays everything). */
  coverage!: InvoiceCoverageResponse | null;
  /** The patient's part of the total. */
  patientShare!: number;
  /** The insurer's part (0 without insurance). */
  insurerShare!: number;
  claim!: InvoiceClaimResponse | null;
  /** The patient's payments minus refunds. */
  amountPaid!: number;
  /** Given back to the patient. */
  amountRefunded!: number;
  /** The part of the refunds that settled the invoice (not owed again). */
  amountCredited!: number;
  /** What the patient still owes: patientShare − amountPaid − amountCredited (0 when void). */
  balance!: number;
  /** An online refund is being processed at the payment gateway (other refunds wait). */
  refundInProgress!: boolean;
  /**
   * Paid beyond the patient's share (an online payment that arrived after the patient
   * paid at the desk, or on a void invoice): an admin refunds it.
   */
  overpaid!: number;
  status!: InvoiceStatus;
  currency!: string;
  payments!: InvoicePaymentResponse[];
  notes!: string | null;
  issuedAt!: Date;
  /** Who issued it (null for patients). */
  issuedBy!: StaffSummary | null;
  voidedAt!: Date | null;
  voidReason!: string | null;
}

/** An invoice as it would be issued: totals, VAT and the insurance split, nothing saved. */
export class InvoicePreviewResponse {
  patient!: PatientSummary;
  doctor!: DoctorSummary | null;
  branch!: BranchSummary | null;
  appointmentId!: string | null;
  orderId!: string | null;
  lines!: InvoiceLineResponse[];
  subtotal!: number;
  discount!: number;
  taxRate!: number;
  tax!: number;
  total!: number;
  coverage!: InvoiceCoverageResponse | null;
  patientShare!: number;
  insurerShare!: number;
  currency!: string;
  /** Already billed: creating this invoice would answer 409 with the same details. */
  existingInvoice!: { id: string; number: string } | null;
}

export class ClaimStatusTotals {
  status!: ClaimStatus;
  claims!: number;
  claimed!: number;
  approved!: number;
  paid!: number;
  due!: number;
  writtenOff!: number;
}

/** Claims by status, for the back office's overview. */
export class ClaimsSummaryResponse {
  insurerId!: string | null;
  from!: Date | null;
  to!: Date | null;
  currency!: string;
  totals!: {
    claims: number;
    claimed: number;
    approved: number;
    paid: number;
    /** Still owed by insurers. */
    due: number;
    /** Declined by insurers (or written off to patients) and moved to patients. */
    declined: number;
    /** Absorbed by the clinic. */
    writtenOff: number;
  };
  byStatus!: ClaimStatusTotals[];
}

export class DeskMethodTotals {
  method!: PaymentMethod;
  received!: number;
  refunded!: number;
  /** Payments recorded by mistake and reversed. */
  corrected!: number;
  /** received − refunded − corrected. */
  net!: number;
}

export class DeskEntryResponse {
  invoiceId!: string;
  invoiceNumber!: string;
  kind!: PaymentKind;
  method!: PaymentMethod;
  amount!: number;
  reference!: string | null;
  at!: Date;
  cashier!: StaffSummary;
}

export class DeskCashierReport {
  cashier!: StaffSummary;
  entries!: number;
  received!: number;
  refunded!: number;
  corrected!: number;
  net!: number;
  byMethod!: DeskMethodTotals[];
}

/** One day's patient money by cashier and method, for closing the till. */
export class DeskReportResponse {
  /** YYYY-MM-DD (clinic timezone). */
  date!: string;
  from!: Date;
  to!: Date;
  timezone!: string;
  currency!: string;
  branchId!: string | null;
  totals!: {
    entries: number;
    received: number;
    refunded: number;
    corrected: number;
    net: number;
  };
  byMethod!: DeskMethodTotals[];
  cashiers!: DeskCashierReport[];
  /** Every entry of the day, oldest first. */
  entries!: DeskEntryResponse[];
}

export class RevenueByMethod {
  method!: PaymentMethod;
  received!: number;
  refunded!: number;
}

export class RevenueByDoctor {
  doctor!: DoctorSummary | null;
  invoices!: number;
  billed!: number;
  collected!: number;
}

export class RevenueByBranch {
  /** Null: invoices without a branch. */
  branch!: BranchSummary | null;
  invoices!: number;
  billed!: number;
  collected!: number;
}

export class RevenueByDay {
  date!: string;
  billed!: number;
  received!: number;
}

export class RevenueByInsurer {
  insurerId!: string;
  insurerName!: string;
  claims!: number;
  /** Claimed from the insurer. */
  claimed!: number;
  /** Accepted by the insurer (so far). */
  approved!: number;
  paid!: number;
  due!: number;
  /** Declined (or written off to patients) and moved to patients. */
  declined!: number;
  /** Written off by the clinic. */
  writtenOff!: number;
}

export class RevenueInsurance {
  /** The insurers' shares of the range's invoices. */
  billed!: number;
  paid!: number;
  /** Still owed by insurers. */
  outstanding!: number;
  /** Declined by insurers (or written off to patients) and moved to patients. */
  declined!: number;
  /** Left unpaid by insurers and absorbed by the clinic. */
  writtenOff!: number;
  byInsurer!: RevenueByInsurer[];
}

export class RevenueResponse {
  from!: Date;
  to!: Date;
  /** The branch filter applied, if any. */
  branchId!: string | null;
  timezone!: string;
  currency!: string;
  /** Invoices issued in the range (void ones excluded). */
  invoices!: number;
  billed!: number;
  discounts!: number;
  /** VAT on those invoices. */
  tax!: number;
  /** Held on those invoices: patient payments minus refunds, plus insurer payments. */
  collected!: number;
  /** Refunded on those invoices (not owed any more). */
  credited!: number;
  /** Still owed by patients and insurers. */
  outstanding!: number;
  /** Insurers' unpaid parts the clinic wrote off. */
  writtenOff!: number;
  /**
   * Held beyond patients' shares, to be given back.
   * billed + overpaid = collected + credited + outstanding + writtenOff.
   */
  overpaid!: number;
  insurance!: RevenueInsurance;
  /** Money that moved in the range, whenever the invoice was issued. */
  received!: number;
  refunded!: number;
  byMethod!: RevenueByMethod[];
  byDoctor!: RevenueByDoctor[];
  byBranch!: RevenueByBranch[];
  byDay!: RevenueByDay[];
}

/** A lab/imaging order the front desk can bill: what it costs, never its results. */
export class BillableOrderTestResponse {
  name!: string;
  /** The price-list item's price (minor units), or null when the test has none. */
  price!: number | null;
}

export class BillableOrderResponse {
  /** Pass as `orderId` to POST /billing/invoices. */
  id!: string;
  orderedAt!: Date;
  doctor!: DoctorSummary | null;
  /** ordered, in_progress or completed (billing doesn't wait for results). */
  status!: string;
  tests!: BillableOrderTestResponse[];
  /** Sum of the priced tests, before VAT and insurance. */
  total!: number;
}

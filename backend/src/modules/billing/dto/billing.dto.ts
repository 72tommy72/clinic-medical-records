import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsISO8601,
  IsMongoId,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import {
  ClaimStatus,
  InvoiceStatus,
  PAYMENT_METHODS,
} from '../schemas/invoice.schema';
import type { PaymentMethod } from '../schemas/invoice.schema';
import { MAX_AMOUNT } from '../../../common/i18n/money';

const trim = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );

/** Every amount is an integer in the currency's minor unit (35000 = EGP 350.00). */

export class CreateBillingServiceDto {
  @trim()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @IsInt()
  @Min(0)
  @Max(MAX_AMOUNT)
  price!: number;

  /** VAT applies to this item (when the clinic charges tax; TAX_RATE_PERCENT). */
  @IsOptional()
  @IsBoolean()
  taxable?: boolean;
}

export class UpdateBillingServiceDto {
  @IsOptional()
  @trim()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_AMOUNT)
  price?: number;

  @IsOptional()
  @IsBoolean()
  taxable?: boolean;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class ListBillingServicesQueryDto extends PaginationQueryDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    value === 'true' ? true : value === 'false' ? false : value,
  )
  @IsBoolean()
  active?: boolean;

  /** Part of the name (any case). */
  @IsOptional()
  @trim()
  @IsString()
  @MaxLength(60)
  search?: string;
}

/** A line from the price list (serviceId) or written by hand (description + unitPrice). */
export class InvoiceLineDto {
  @IsOptional()
  @IsMongoId()
  serviceId?: string;

  @ValidateIf((o: InvoiceLineDto) => !o.serviceId)
  @trim()
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  description?: string;

  @ValidateIf((o: InvoiceLineDto) => !o.serviceId)
  @IsInt()
  @Min(0)
  @Max(MAX_AMOUNT)
  unitPrice?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  quantity?: number;

  /** Free lines only (price-list items carry their own flag): VAT applies. */
  @IsOptional()
  @IsBoolean()
  taxable?: boolean;
}

export class CreateInvoiceDto {
  @IsMongoId()
  patientId!: string;

  /** Bill an appointment (once). Without lines, the doctor's consultation fee is used. */
  @IsOptional()
  @IsMongoId()
  appointmentId?: string;

  /**
   * Bill a lab/imaging order (once). Without lines, each test's price-list item is
   * used.
   */
  @IsOptional()
  @IsMongoId()
  orderId?: string;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => InvoiceLineDto)
  lines?: InvoiceLineDto[];

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_AMOUNT)
  discount?: number;

  @IsOptional()
  @trim()
  @IsString()
  @MaxLength(500)
  notes?: string;

  /**
   * The branch that issues it. Defaults to the appointment's branch, then to the
   * receptionist's own branch.
   */
  @IsOptional()
  @IsMongoId()
  branchId?: string;

  /**
   * Bill the patient's insurer for its share. Defaults to true when the patient has a
   * valid insurance card; false bills the patient for everything.
   */
  @IsOptional()
  @IsBoolean()
  useInsurance?: boolean;
}

export class PaymentDto {
  @IsInt()
  @Min(1)
  @Max(MAX_AMOUNT)
  amount!: number;

  @IsIn(PAYMENT_METHODS)
  method!: PaymentMethod;

  @IsOptional()
  @trim()
  @IsString()
  @MaxLength(100)
  reference?: string;

  @IsOptional()
  @trim()
  @IsString()
  @MaxLength(300)
  note?: string;
}

export class RefundDto {
  @IsInt()
  @Min(1)
  @Max(MAX_AMOUNT)
  amount!: number;

  @IsIn(PAYMENT_METHODS)
  method!: PaymentMethod;

  @IsOptional()
  @trim()
  @IsString()
  @MaxLength(100)
  reference?: string;

  /** Required: why the money was given back (or what the mistake was). */
  @trim()
  @IsString()
  @MinLength(2)
  @MaxLength(300)
  note!: string;

  /**
   * True to reverse a payment recorded by mistake (wrong amount or wrong invoice):
   * no money goes back and the amount is owed again. Otherwise the money is given
   * back and is not owed again.
   */
  @IsOptional()
  @IsBoolean()
  correction?: boolean;

  /**
   * Online only: the refund was already made in the payment provider's dashboard (for
   * example after the provider didn't answer): it is recorded without asking the
   * provider again, and clears the hold on the invoice.
   */
  @IsOptional()
  @IsBoolean()
  doneAtProvider?: boolean;
}

/** The claim was sent to the insurer. */
export class SubmitClaimDto {
  /** The insurer's claim number, if it gave one. */
  @IsOptional()
  @trim()
  @IsString()
  @MaxLength(100)
  reference?: string;
}

/** The insurer's answer: what it accepts to pay (0 = rejected). */
export class ClaimDecisionDto {
  @IsInt()
  @Min(0)
  @Max(MAX_AMOUNT)
  approvedAmount!: number;

  @IsOptional()
  @trim()
  @IsString()
  @MaxLength(100)
  reference?: string;

  /** Why part or all of it was declined (shown to staff). */
  @IsOptional()
  @trim()
  @IsString()
  @MaxLength(300)
  note?: string;
}

/** Money received from the insurer (usually a bank transfer covering many claims). */
export class ClaimPaymentDto {
  @IsInt()
  @Min(1)
  @Max(MAX_AMOUNT)
  amount!: number;

  @IsIn(PAYMENT_METHODS)
  method!: PaymentMethod;

  @IsOptional()
  @trim()
  @IsString()
  @MaxLength(100)
  reference?: string;

  /**
   * Reverses an insurer payment recorded by mistake (up to what the insurer has paid);
   * the amount is owed by the insurer again.
   */
  @IsOptional()
  @IsBoolean()
  correction?: boolean;

  @IsOptional()
  @trim()
  @IsString()
  @MaxLength(300)
  note?: string;
}

/** The insurer reconsiders a rejected or partly approved claim. */
export class ReopenClaimDto {
  @IsOptional()
  @trim()
  @IsString()
  @MaxLength(300)
  note?: string;
}

/** The insurer won't pay what is left of the claim. */
export class WriteOffClaimDto {
  @trim()
  @IsString()
  @MinLength(2)
  @MaxLength(300)
  note!: string;

  /** Move the unpaid part to the patient's share (they are told) instead of absorbing it. */
  @IsOptional()
  @IsBoolean()
  chargePatient?: boolean;
}

export class ClaimsSummaryQueryDto {
  @IsOptional()
  @IsMongoId()
  insurerId?: string;

  /** Issued from (inclusive). */
  @IsOptional()
  @IsISO8601()
  from?: string;

  /** Issued before (exclusive). */
  @IsOptional()
  @IsISO8601()
  to?: string;
}

/** The desk's cash-up for one day. */
export class DeskReportQueryDto {
  /** YYYY-MM-DD in the clinic's timezone (default: today). */
  @IsOptional()
  @IsISO8601({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'date must be YYYY-MM-DD' })
  date?: string;

  /** Admins: one cashier's entries. Receptionists always get their own. */
  @IsOptional()
  @IsMongoId()
  cashierId?: string;

  /** Invoices of one branch. */
  @IsOptional()
  @IsMongoId()
  branchId?: string;
}

export class ListClaimsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(ClaimStatus)
  status?: ClaimStatus;

  @IsOptional()
  @IsMongoId()
  insurerId?: string;

  /** Issued from (inclusive). */
  @IsOptional()
  @IsISO8601()
  from?: string;

  /** Issued before (exclusive). */
  @IsOptional()
  @IsISO8601()
  to?: string;
}

export class VoidInvoiceDto {
  @trim()
  @IsString()
  @MinLength(2)
  @MaxLength(300)
  reason!: string;
}

export class ListInvoicesQueryDto extends PaginationQueryDto {
  /** Staff only; patients always see their own. */
  @IsOptional()
  @IsMongoId()
  patientId?: string;

  @IsOptional()
  @IsMongoId()
  doctorId?: string;

  @IsOptional()
  @IsEnum(InvoiceStatus)
  status?: InvoiceStatus;

  /** Issued from (ISO date-time, inclusive). */
  @IsOptional()
  @IsISO8601()
  from?: string;

  /** Issued before (ISO date-time, exclusive). */
  @IsOptional()
  @IsISO8601()
  to?: string;

  @IsOptional()
  @IsMongoId()
  branchId?: string;
}

export class RevenueQueryDto {
  /** ISO date-time, inclusive. Defaults to 30 days before `to`. */
  @IsOptional()
  @IsISO8601()
  from?: string;

  /** ISO date-time, exclusive. Defaults to now. */
  @IsOptional()
  @IsISO8601()
  to?: string;

  /** One branch's invoices and money. */
  @IsOptional()
  @IsMongoId()
  branchId?: string;
}

export class RevenueExportQueryDto extends RevenueQueryDto {
  /** Which table of the report: by day (default), doctor, branch, method or insurer. */
  @IsOptional()
  @IsIn(['day', 'doctor', 'branch', 'method', 'insurer'])
  by?: 'day' | 'doctor' | 'branch' | 'method' | 'insurer';
}

export class BillableOrdersQueryDto {
  @IsMongoId()
  patientId!: string;
}

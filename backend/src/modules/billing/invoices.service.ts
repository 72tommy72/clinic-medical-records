import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  StreamableFile,
} from '@nestjs/common';
import {
  batches,
  csvAmount,
  csvDateTime,
  csvFile,
  CsvValue,
} from '../../common/csv/csv';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { DateTime } from 'luxon';
import { FilterQuery, Model, mongo, Types } from 'mongoose';
import type { Env } from '../../config/env';
import { FRONT_DESK_ROLES, Role } from '../../common/constants/role.enum';
import { buildPage, Paginated, skipFor } from '../../common/dto/paginated';
import { toLang, type Lang } from '../../common/i18n/i18n';
import { dateRange } from '../../common/mongo/date-range';
import { isValidObjectId } from '../../common/mongo/object-id';
import type { Actor } from '../../common/types/authenticated-user';
import {
  GatewayError,
  PaymentGateway,
} from '../../infrastructure/payments/payment-gateway';
import { AppointmentsService } from '../appointments/appointments.service';
import { AppointmentStatus } from '../appointments/schemas/appointment.schema';
import { AuditService } from '../audit/audit.service';
import { BranchesService } from '../branches/branches.service';
import { DiagnosticOrdersService } from '../diagnostics/diagnostic-orders.service';
import { DoctorsService } from '../doctors/doctors.service';
import { InsurersService } from '../insurance/insurers.service';
import { NotificationsService } from '../notifications/notifications.service';
import type { PatientLean } from '../patients/patients.service';
import { PatientsService } from '../patients/patients.service';
import { UsersService } from '../users/users.service';
import { BillingServicesService } from './billing-services.service';
import {
  ClaimDecisionDto,
  ClaimPaymentDto,
  ClaimsSummaryQueryDto,
  CreateInvoiceDto,
  InvoiceLineDto,
  ListClaimsQueryDto,
  ListInvoicesQueryDto,
  PaymentDto,
  RefundDto,
  ReopenClaimDto,
  SubmitClaimDto,
  WriteOffClaimDto,
} from './dto/billing.dto';
import {
  BillableOrderResponse,
  ClaimsSummaryResponse,
  ClaimStatusTotals,
  InvoicePreviewResponse,
  InvoiceResponse,
} from './dto/billing.response';
import type { InsurerResponse } from '../insurance/dto/insurance.response';
import { renderInvoiceHtml } from './invoice-print.template';
import {
  balanceOf,
  computeTotals,
  creditOfRefund,
  insurerDue,
  insurerShareOf,
  LineInput,
  overpaidOf,
  statusFor,
} from './invoice-math';
import { Counter } from './schemas/counter.schema';
import {
  ClaimStatus,
  Invoice,
  InvoiceClaim,
  InvoiceCoverage,
  InvoicePayment,
  InvoiceStatus,
  Payer,
  PaymentKind,
  PaymentMethod,
} from './schemas/invoice.schema';

export type InvoiceLean = Invoice & { _id: Types.ObjectId };

/** Moved from the insurer to the patient: declined in the decision, or written off to them. */
export function declinedOf(claim: InvoiceClaim): number {
  const inDecision =
    claim.approvedAmount !== null && claim.approvedAmount !== undefined
      ? claim.amount - claim.approvedAmount
      : 0;
  return (
    inDecision + (claim.writtenOffToPatient ? (claim.writtenOffAmount ?? 0) : 0)
  );
}

type PricedLine = LineInput & { service?: Types.ObjectId };

const isDuplicateKey = (error: unknown) =>
  error instanceof mongo.MongoServerError && error.code === 11000;

/** How long an online refund holds the invoice if it is never recorded (a crash). */
export const REFUND_LOCK_MINUTES = 15;
const REFUND_IN_PROGRESS =
  'An online refund of this invoice is in progress; try again in a moment';

/** Everything an invoice would hold, before it is saved. */
interface InvoiceDraft {
  patient: PatientLean;
  appointment: Types.ObjectId | null;
  doctor: Types.ObjectId | null;
  branch: Types.ObjectId | null;
  order: Types.ObjectId | null;
  totals: ReturnType<typeof computeTotals<PricedLine>>;
  discount: number;
  coverage: InvoiceCoverage | null;
  insurerShare: number;
  patientShare: number;
  claim: InvoiceClaim | null;
}

/** An invoice already issued for the same appointment or order. */
interface ExistingInvoice {
  invoiceId: string;
  number: string;
  of: 'appointment' | 'order';
}

/** Claims the insurer has not settled yet. */
const OPEN_CLAIM_STATUSES = [
  ClaimStatus.Pending,
  ClaimStatus.Submitted,
  ClaimStatus.Approved,
  ClaimStatus.PartiallyApproved,
];

/** The patient amounts after a payment, refund or correction. */
interface Amounts {
  amountPaid: number;
  amountRefunded: number;
  amountCredited: number;
}

/**
 * Invoices, payments, refunds and insurance claims. The front desk bills and takes
 * payments; admins also refund, void and handle claims; patients read their own
 * invoices. Every change is a conditional update on the amounts as read, so two desks
 * working on the same invoice at once can't both succeed on stale numbers.
 */
@Injectable()
export class InvoicesService {
  private readonly logger = new Logger(InvoicesService.name);
  private readonly currency: string;
  private readonly zone: string;
  private readonly clinicName: string;
  private readonly defaultLang: Lang;
  private readonly taxRate: number;
  private readonly taxId: string;

  constructor(
    @InjectModel(Invoice.name) private readonly invoices: Model<Invoice>,
    @InjectModel(Counter.name) private readonly counters: Model<Counter>,
    private readonly catalog: BillingServicesService,
    private readonly appointments: AppointmentsService,
    private readonly patients: PatientsService,
    private readonly doctors: DoctorsService,
    private readonly users: UsersService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly branches: BranchesService,
    private readonly insurers: InsurersService,
    private readonly gateway: PaymentGateway,
    private readonly diagnostics: DiagnosticOrdersService,
    config: ConfigService<Env, true>,
  ) {
    this.currency = config.get('CURRENCY', { infer: true });
    this.zone = config.get('APP_TIMEZONE', { infer: true });
    this.clinicName = config.get('CLINIC_NAME', { infer: true });
    this.defaultLang = config.get('DEFAULT_LANGUAGE', { infer: true });
    this.taxRate = config.get('TAX_RATE_PERCENT', { infer: true });
    this.taxId = config.get('CLINIC_TAX_ID', { infer: true });
  }

  // ── Issuing ───────────────────────────────────────────────────────────────

  /**
   * What an invoice for `dto` would hold, worked out without saving anything (no
   * number is taken). Throws what issuing it would throw, except for a duplicate.
   */
  private async draft(
    actor: Actor,
    dto: CreateInvoiceDto,
  ): Promise<InvoiceDraft> {
    const patient = await this.patients.findById(dto.patientId);
    if (!patient) throw new NotFoundException('Patient not found');
    let appointment: Types.ObjectId | null = null;
    let doctor: Types.ObjectId | null = null;
    let branch: Types.ObjectId | null = null;
    if (dto.appointmentId) {
      const found = await this.appointments.findActiveById(dto.appointmentId);
      if (!found || found.patient.toString() !== dto.patientId)
        throw new NotFoundException('Appointment not found');
      if (found.status === AppointmentStatus.Cancelled)
        throw new ConflictException('A cancelled appointment cannot be billed');
      appointment = found._id;
      doctor = found.doctor;
      branch = found.branch ?? null;
    }
    branch = await this.issuingBranch(actor, dto.branchId, branch);

    let order: Types.ObjectId | null = null;
    let orderLines: InvoiceLineDto[] | null = null;
    if (dto.orderId) {
      const billing = await this.diagnostics.forBilling(
        dto.orderId,
        dto.patientId,
      );
      order = billing.order._id;
      doctor = doctor ?? billing.order.doctor;
      if (!dto.lines && !billing.serviceIds.length)
        throw new BadRequestException(
          `None of the order's tests has a price (${billing.unpriced.join(', ')}); add the lines yourself or set the tests' prices`,
        );
      orderLines = billing.serviceIds.map((serviceId) => ({ serviceId }));
    }

    const lines: PricedLine[] | null = dto.lines
      ? await this.resolveLines(dto.lines)
      : orderLines
        ? await this.resolveLines(orderLines)
        : doctor
          ? await this.consultationLine(doctor)
          : null;
    if (!lines)
      throw new BadRequestException(
        'Add at least one line, or bill an appointment',
      );
    let totals: ReturnType<typeof computeTotals<PricedLine>>;
    try {
      totals = computeTotals(lines, dto.discount ?? 0, this.taxRate);
    } catch (error) {
      throw new BadRequestException((error as Error).message);
    }
    const coverage = await this.coverageFor(patient, dto.useInsurance);
    const insurerShare = coverage
      ? insurerShareOf(totals.total, coverage.percent)
      : 0;
    const patientShare = totals.total - insurerShare;
    const claim: InvoiceClaim | null =
      coverage && insurerShare > 0
        ? {
            status: ClaimStatus.Pending,
            amount: insurerShare,
            approvedAmount: null,
            paidAmount: 0,
            reference: null,
            note: null,
            submittedAt: null,
            decidedAt: null,
            paidAt: null,
            writtenOffAmount: 0,
            writtenOffToPatient: false,
            writtenOffAt: null,
          }
        : null;
    return {
      patient,
      appointment,
      doctor,
      branch,
      order,
      totals,
      discount: dto.discount ?? 0,
      coverage: claim ? coverage : null,
      insurerShare: claim ? insurerShare : 0,
      patientShare: claim ? patientShare : totals.total,
      claim,
    };
  }

  /** The live invoice already billing this appointment or order, if any. */
  private async existingFor(
    appointment: Types.ObjectId | null,
    order: Types.ObjectId | null,
  ): Promise<ExistingInvoice | null> {
    const found = async (key: 'appointmentKey' | 'orderKey', id: string) =>
      this.invoices
        .findOne({ [key]: id })
        .select('number')
        .lean<{ _id: Types.ObjectId; number: string }>();
    const byAppointment = appointment
      ? await found('appointmentKey', appointment.toString())
      : null;
    if (byAppointment)
      return {
        invoiceId: byAppointment._id.toString(),
        number: byAppointment.number,
        of: 'appointment',
      };
    const byOrder = order ? await found('orderKey', order.toString()) : null;
    return byOrder
      ? {
          invoiceId: byOrder._id.toString(),
          number: byOrder.number,
          of: 'order',
        }
      : null;
  }

  /** 409 naming the invoice that already bills it, so the desk can open that one. */
  private duplicate(existing: ExistingInvoice): ConflictException {
    return new ConflictException({
      message: `This ${existing.of} already has an invoice (${existing.number})`,
      details: { invoiceId: existing.invoiceId, number: existing.number },
    });
  }

  /** What an invoice would come to (lines, VAT, the insurance split), without issuing it. */
  async preview(
    actor: Actor,
    dto: CreateInvoiceDto,
  ): Promise<InvoicePreviewResponse> {
    const d = await this.draft(actor, dto);
    const [existing, patients, doctors, branches] = await Promise.all([
      this.existingFor(d.appointment, d.order),
      this.patients.summaries([d.patient._id]),
      this.doctors.summaries(d.doctor ? [d.doctor] : []),
      this.branches.summaries([d.branch]),
    ]);
    return {
      patient: patients.get(d.patient._id.toString()) ?? {
        id: d.patient._id.toString(),
        name: 'Unknown',
        medicalRecordNumber: null,
      },
      doctor: d.doctor ? (doctors.get(d.doctor.toString()) ?? null) : null,
      branch: d.branch ? (branches.get(d.branch.toString()) ?? null) : null,
      appointmentId: d.appointment?.toString() ?? null,
      orderId: d.order?.toString() ?? null,
      lines: d.totals.lines.map((l) => ({
        description: l.description,
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        total: l.total,
        serviceId: l.service?.toString() ?? null,
        taxable: l.taxable,
      })),
      subtotal: d.totals.subtotal,
      discount: d.discount,
      taxRate: d.totals.tax ? this.taxRate : 0,
      tax: d.totals.tax,
      total: d.totals.total,
      coverage: d.coverage
        ? {
            insurerId: d.coverage.insurer.toString(),
            insurerName: d.coverage.insurerName,
            memberNumber: d.coverage.memberNumber,
            percent: d.coverage.percent,
          }
        : null,
      patientShare: d.patientShare,
      insurerShare: d.insurerShare,
      currency: this.currency,
      existingInvoice: existing
        ? { id: existing.invoiceId, number: existing.number }
        : null,
    };
  }

  /** 409 with `details: { invoiceId, number }` when the appointment or order is already billed. */
  async create(actor: Actor, dto: CreateInvoiceDto): Promise<InvoiceResponse> {
    const d = await this.draft(actor, dto);
    // Checked before a number is taken, so an ordinary duplicate does not leave a gap
    // in the sequence. The unique appointmentKey/orderKey indexes still decide a race.
    const existing = await this.existingFor(d.appointment, d.order);
    if (existing) throw this.duplicate(existing);

    let created: InvoiceLean;
    try {
      created = (
        await this.invoices.create({
          number: await this.nextNumber(),
          patient: d.patient._id,
          appointment: d.appointment,
          appointmentKey: d.appointment?.toString(),
          order: d.order,
          orderKey: d.order?.toString(),
          doctor: d.doctor,
          branch: d.branch,
          lines: d.totals.lines.map((l) => ({
            description: l.description,
            quantity: l.quantity,
            unitPrice: l.unitPrice,
            total: l.total,
            service: l.service ?? null,
            taxable: l.taxable,
          })),
          subtotal: d.totals.subtotal,
          discount: d.discount,
          taxRate: d.totals.tax ? this.taxRate : 0,
          tax: d.totals.tax,
          total: d.totals.total,
          coverage: d.coverage,
          patientShare: d.patientShare,
          claim: d.claim,
          amountPaid: 0,
          amountRefunded: 0,
          amountCredited: 0,
          status: statusFor(d.patientShare, 0, 0, insurerDue(d.claim)),
          currency: this.currency,
          notes: dto.notes ?? null,
          issuedAt: new Date(),
          issuedBy: new Types.ObjectId(actor.id),
        })
      ).toObject<InvoiceLean>();
    } catch (error) {
      if (isDuplicateKey(error)) {
        const raced = await this.existingFor(d.appointment, d.order);
        if (raced) throw this.duplicate(raced);
        throw new ConflictException(
          'The invoice could not be numbered; try again',
        );
      }
      throw error;
    }
    await this.audit.record(actor, {
      action: 'create',
      entity: 'invoice',
      entityId: created._id,
      patientId: created.patient,
      metadata: {
        number: created.number,
        total: created.total,
        insurerShare: d.insurerShare,
      },
    });
    return this.toResponse(created, actor);
  }

  // ── Reading ───────────────────────────────────────────────────────────────

  private async listFilter(
    actor: Actor,
    query: ListInvoicesQueryDto,
  ): Promise<FilterQuery<Invoice>> {
    const filter: FilterQuery<Invoice> = { ...(await this.scope(actor)) };
    if (actor.role !== Role.Patient && query.patientId) {
      // A doctor may narrow to one of their own patients only; anyone else's id
      // answers 404 rather than an empty list that would confirm it exists.
      if (
        actor.role === Role.Doctor &&
        !(await this.appointments.hasCareRelation(
          actor.doctorId ?? '',
          query.patientId,
        ))
      )
        throw new NotFoundException('Patient not found');
      filter.patient = new Types.ObjectId(query.patientId);
    }
    if (query.doctorId) filter.doctor = new Types.ObjectId(query.doctorId);
    if (query.branchId) filter.branch = new Types.ObjectId(query.branchId);
    if (query.status) filter.status = query.status;
    if (query.from || query.to)
      filter.issuedAt = dateRange(query.from, query.to, this.zone);
    return filter;
  }

  async list(
    actor: Actor,
    query: ListInvoicesQueryDto,
  ): Promise<Paginated<InvoiceResponse>> {
    const filter = await this.listFilter(actor, query);
    const [rows, total] = await Promise.all([
      this.invoices
        .find(filter)
        .sort({ issuedAt: -1, _id: -1 })
        .skip(skipFor(query.page, query.limit))
        .limit(query.limit)
        .lean<InvoiceLean[]>(),
      this.invoices.countDocuments(filter),
    ]);
    await this.audit.record(actor, {
      action: 'list',
      entity: 'invoice',
      patientId: filter.patient as Types.ObjectId | undefined,
    });
    return buildPage(
      await this.toResponses(rows, actor),
      total,
      query.page,
      query.limit,
    );
  }

  private claimsFilter(
    query: Pick<ListClaimsQueryDto, 'status' | 'insurerId' | 'from' | 'to'>,
  ): FilterQuery<Invoice> {
    const filter: FilterQuery<Invoice> = {
      claim: { $ne: null },
      status: { $ne: InvoiceStatus.Void },
    };
    if (query.status) filter['claim.status'] = query.status;
    if (query.insurerId)
      filter['coverage.insurer'] = new Types.ObjectId(query.insurerId);
    if (query.from || query.to)
      filter.issuedAt = dateRange(query.from, query.to, this.zone);
    return filter;
  }

  /** Admin: invoices with an insurance claim, by claim status and insurer. */
  async listClaims(
    actor: Actor,
    query: ListClaimsQueryDto,
  ): Promise<Paginated<InvoiceResponse>> {
    const filter = this.claimsFilter(query);
    const [rows, total] = await Promise.all([
      this.invoices
        .find(filter)
        .sort({ issuedAt: 1, _id: 1 })
        .skip(skipFor(query.page, query.limit))
        .limit(query.limit)
        .lean<InvoiceLean[]>(),
      this.invoices.countDocuments(filter),
    ]);
    await this.audit.record(actor, {
      action: 'list',
      entity: 'invoice',
      metadata: { claims: query.status ?? 'all' },
    });
    return buildPage(
      await this.toResponses(rows, actor),
      total,
      query.page,
      query.limit,
    );
  }

  /** Admin: claims by status, with what is claimed, approved, paid, due and written off. */
  async claimsSummary(
    actor: Actor,
    query: ClaimsSummaryQueryDto,
  ): Promise<ClaimsSummaryResponse> {
    const rows = await this.invoices
      .find(this.claimsFilter(query))
      .select('claim')
      .lean<Array<{ claim: InvoiceClaim }>>();
    const byStatus = new Map<ClaimStatus, ClaimStatusTotals>();
    const totals = {
      claims: 0,
      claimed: 0,
      approved: 0,
      paid: 0,
      due: 0,
      declined: 0,
      writtenOff: 0,
    };
    for (const { claim } of rows) {
      const due = insurerDue(claim);
      const approved =
        claim.status === ClaimStatus.Rejected ? 0 : (claim.approvedAmount ?? 0);
      const absorbed = claim.writtenOffToPatient
        ? 0
        : (claim.writtenOffAmount ?? 0);
      const row = byStatus.get(claim.status) ?? {
        status: claim.status,
        claims: 0,
        claimed: 0,
        approved: 0,
        paid: 0,
        due: 0,
        writtenOff: 0,
      };
      row.claims++;
      row.claimed += claim.amount;
      row.approved += approved;
      row.paid += claim.paidAmount;
      row.due += due;
      row.writtenOff += absorbed;
      byStatus.set(claim.status, row);
      totals.claims++;
      totals.claimed += claim.amount;
      totals.approved += approved;
      totals.paid += claim.paidAmount;
      totals.due += due;
      totals.writtenOff += absorbed;
      totals.declined += declinedOf(claim);
    }
    await this.audit.record(actor, {
      action: 'list',
      entity: 'invoice',
      metadata: { claims: 'summary' },
    });
    const order = Object.values(ClaimStatus);
    return {
      insurerId: query.insurerId ?? null,
      from: query.from ? new Date(query.from) : null,
      to: query.to ? new Date(query.to) : null,
      currency: this.currency,
      totals,
      byStatus: [...byStatus.values()].sort(
        (a, b) => order.indexOf(a.status) - order.indexOf(b.status),
      ),
    };
  }

  /**
   * Admins: the insurer list with how many patients carry each card, how many claims
   * are open and what each insurer still owes.
   */
  async insurersWithTotals(
    rows: InsurerResponse[],
  ): Promise<InsurerResponse[]> {
    const [insured, open] = await Promise.all([
      this.patients.insuredCounts(),
      this.invoices
        .find({
          'claim.status': { $in: OPEN_CLAIM_STATUSES },
          status: { $ne: InvoiceStatus.Void },
        })
        .select('coverage.insurer claim')
        .lean<
          Array<{
            coverage: { insurer: Types.ObjectId } | null;
            claim: InvoiceClaim;
          }>
        >(),
    ]);
    const claims = new Map<string, { open: number; due: number }>();
    for (const r of open) {
      const id = r.coverage?.insurer?.toString();
      if (!id) continue;
      const row = claims.get(id) ?? { open: 0, due: 0 };
      row.open++;
      row.due += insurerDue(r.claim);
      claims.set(id, row);
    }
    return rows.map((r) => ({
      ...r,
      insuredPatients: insured.get(r.id) ?? 0,
      openClaims: claims.get(r.id)?.open ?? 0,
      claimsDue: claims.get(r.id)?.due ?? 0,
    }));
  }

  // ── Spreadsheets ──────────────────────────────────────────────────────────

  /** The invoices of a list query as CSV, oldest first (front desk and admins). */
  async exportCsv(
    actor: Actor,
    query: ListInvoicesQueryDto,
  ): Promise<StreamableFile> {
    const filter = this.listFilter(actor, query);
    await this.audit.record(actor, {
      action: 'export',
      entity: 'invoice',
      metadata: { csv: 'invoices' },
    });
    const money = (n: number, r: InvoiceResponse) => csvAmount(n, r.currency);
    return csvFile(
      'invoices.csv',
      [
        'Number',
        'Issued',
        'Branch',
        'Patient',
        'Doctor',
        'Status',
        'Currency',
        'Subtotal',
        'Discount',
        'Tax',
        'Total',
        'Insurer',
        'Insurer share',
        'Patient share',
        'Paid',
        'Refunded',
        'Balance',
        'Claim status',
      ],
      this.csvRows(filter, actor, (r) => [
        r.number,
        csvDateTime(r.issuedAt, this.zone),
        r.branch?.name ?? '',
        r.patient.name,
        r.doctor?.name ?? '',
        r.status,
        r.currency,
        money(r.subtotal, r),
        money(r.discount, r),
        money(r.tax, r),
        money(r.total, r),
        r.coverage?.insurerName ?? '',
        money(r.insurerShare, r),
        money(r.patientShare, r),
        money(r.amountPaid, r),
        money(r.amountRefunded, r),
        money(r.balance, r),
        r.claim?.status ?? '',
      ]),
    );
  }

  /** Admin: the claims of a query as CSV, for the insurers' statements. */
  async exportClaimsCsv(
    actor: Actor,
    query: ListClaimsQueryDto,
  ): Promise<StreamableFile> {
    const filter = this.claimsFilter(query);
    await this.audit.record(actor, {
      action: 'export',
      entity: 'invoice',
      metadata: { csv: 'claims' },
    });
    const money = (n: number | null, r: InvoiceResponse) =>
      n === null ? '' : csvAmount(n, r.currency);
    return csvFile(
      'claims.csv',
      [
        'Invoice',
        'Issued',
        'Patient',
        'Insurer',
        'Member number',
        'Coverage %',
        'Currency',
        'Claimed',
        'Approved',
        'Paid',
        'Due',
        'Claim status',
        'Reference',
        'Submitted',
        'Decided',
      ],
      this.csvRows(filter, actor, (r) => [
        r.number,
        csvDateTime(r.issuedAt, this.zone),
        r.patient.name,
        r.coverage?.insurerName ?? '',
        r.coverage?.memberNumber ?? '',
        r.coverage?.percent ?? '',
        r.currency,
        money(r.claim?.amount ?? 0, r),
        money(r.claim?.approvedAmount ?? null, r),
        money(r.claim?.paidAmount ?? 0, r),
        money(r.claim?.due ?? 0, r),
        r.claim?.status ?? '',
        r.claim?.reference ?? '',
        csvDateTime(r.claim?.submittedAt, this.zone),
        csvDateTime(r.claim?.decidedAt, this.zone),
      ]),
    );
  }

  private async *csvRows(
    filter: FilterQuery<Invoice>,
    actor: Actor,
    row: (r: InvoiceResponse) => CsvValue[],
  ): AsyncGenerator<CsvValue[]> {
    const cursor = this.invoices
      .find(filter)
      .sort({ issuedAt: 1, _id: 1 })
      .lean<InvoiceLean>()
      .cursor();
    for await (const batch of batches(cursor as AsyncIterable<InvoiceLean>))
      for (const r of await this.toResponses(batch, actor)) yield row(r);
  }

  async get(actor: Actor, id: string): Promise<InvoiceResponse> {
    const invoice = await this.getVisible(actor, id);
    await this.audit.record(actor, {
      action: 'read',
      entity: 'invoice',
      entityId: invoice._id,
      patientId: invoice.patient,
    });
    return this.toResponse(invoice, actor);
  }

  /** Printable invoice / receipt in the patient's language. */
  async printHtml(actor: Actor, id: string): Promise<string> {
    const invoice = await this.getVisible(actor, id);
    const [patient] = await this.patients.findByIds([invoice.patient]);
    const owner = patient
      ? await this.users.findById(patient.user.toString())
      : null;
    await this.audit.record(actor, {
      action: 'print',
      entity: 'invoice',
      entityId: invoice._id,
      patientId: invoice.patient,
    });
    return renderInvoiceHtml({
      clinicName: this.clinicName,
      taxId: this.taxId || null,
      timezone: this.zone,
      lang: toLang(owner?.language, this.defaultLang),
      invoice: await this.toResponse(invoice, actor),
    });
  }

  /**
   * A patient's lab/imaging orders not billed yet, with the price of each test (the
   * front desk bills one with `orderId`). No results or notes: billing data only.
   */
  async billableOrders(
    actor: Actor,
    patientId: string,
  ): Promise<BillableOrderResponse[]> {
    await this.scope(actor);
    if (!(await this.patients.exists(patientId)))
      throw new NotFoundException('Patient not found');
    const orders = await this.diagnostics.billableSummaries(patientId);
    const billed = new Set(
      (
        await this.invoices
          .find({ orderKey: { $in: orders.map((o) => o.id.toString()) } })
          .select('orderKey')
          .lean<Array<{ orderKey?: string }>>()
      ).map((i) => i.orderKey),
    );
    const open = orders.filter((o) => !billed.has(o.id.toString()));
    const serviceIds = [
      ...new Set(
        open.flatMap((o) =>
          o.tests.flatMap((t) => (t.serviceId ? [t.serviceId] : [])),
        ),
      ),
    ].map((id) => new Types.ObjectId(id));
    const [prices, doctors] = await Promise.all([
      this.catalog
        .findActiveByIds(serviceIds)
        .then((rows) => new Map(rows.map((r) => [r._id.toString(), r.price]))),
      this.doctors.summaries(open.map((o) => o.doctor)),
    ]);
    await this.audit.record(actor, {
      action: 'list',
      entity: 'diagnostic_order',
      patientId,
      metadata: { billable: open.length },
    });
    return open.map((o) => {
      const tests = o.tests.map((t) => ({
        name: t.name,
        price: t.serviceId ? (prices.get(t.serviceId) ?? null) : null,
      }));
      return {
        id: o.id.toString(),
        orderedAt: o.orderedAt,
        doctor: doctors.get(o.doctor.toString()) ?? null,
        status: o.status,
        tests,
        total: tests.reduce((sum, t) => sum + (t.price ?? 0), 0),
      };
    });
  }

  /** For the online checkout: the invoice as the caller may see it. */
  async getForCheckout(actor: Actor, id: string): Promise<InvoiceLean> {
    return this.getVisible(actor, id);
  }

  // ── Patient payments ──────────────────────────────────────────────────────

  /** Money received from the patient at the desk (or online, with the gateway's id). */
  async recordPayment(
    actor: Actor,
    id: string,
    dto: PaymentDto,
  ): Promise<InvoiceResponse> {
    const invoice = await this.getVisible(actor, id);
    if (invoice.status === InvoiceStatus.Void)
      throw new ConflictException('The invoice is void');
    if (dto.method === 'online') {
      if (!dto.reference)
        throw new BadRequestException(
          "Online payments need the provider's transaction id as the reference",
        );
      if (this.hasOnlinePayment(invoice, dto.reference))
        throw new ConflictException('This online payment is already recorded');
    }
    const balance = this.balance(invoice);
    if (balance <= 0)
      throw new ConflictException(
        invoice.status === InvoiceStatus.Refunded
          ? 'The invoice was refunded; nothing is owed'
          : 'Nothing is owed on this invoice',
      );
    if (dto.amount > balance)
      throw new BadRequestException(
        `The amount is more than the balance (${balance})`,
      );
    const updated = await this.append(
      invoice,
      actor.id,
      { kind: 'payment', payer: 'patient', ...dto },
      this.afterPayment(invoice, dto.amount),
    );
    await this.afterPatientPayment(actor, updated, dto.amount, dto.method);
    return this.toResponse(updated, actor);
  }

  /**
   * A payment confirmed by the payment gateway's verified callback. The money has
   * really been taken, so it is recorded even if the patient paid at the desk
   * meanwhile (the invoice then shows `overpaid` for an admin to refund). Repeats of
   * the same transaction are ignored.
   */
  async recordGatewayPayment(input: {
    invoiceId: Types.ObjectId;
    amount: number;
    reference: string;
    actor: Actor;
  }): Promise<{ recorded: boolean; invoice: InvoiceLean }> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const invoice = await this.invoices
        .findById(input.invoiceId)
        .lean<InvoiceLean>();
      if (!invoice) throw new NotFoundException('Invoice not found');
      if (this.hasOnlinePayment(invoice, input.reference))
        return { recorded: false, invoice };
      try {
        const updated = await this.append(
          invoice,
          input.actor.id,
          {
            kind: 'payment',
            payer: 'patient',
            amount: input.amount,
            method: 'online',
            reference: input.reference,
          },
          this.afterPayment(invoice, input.amount),
        );
        await this.afterPatientPayment(
          input.actor,
          updated,
          input.amount,
          'online',
        );
        return { recorded: true, invoice: updated };
      } catch (error) {
        // Someone changed the invoice between the read and the write: read again.
        if (!(error instanceof ConflictException)) throw error;
      }
    }
    throw new ConflictException('The invoice keeps changing; try again');
  }

  /**
   * Admin: gives money back to the patient (up to what the clinic holds); the refunded
   * amount is not owed again. With `correction`, reverses a payment recorded by
   * mistake instead: no money goes back and the amount is owed again.
   */
  async refund(
    actor: Actor,
    id: string,
    dto: RefundDto,
  ): Promise<InvoiceResponse> {
    const invoice = await this.getVisible(actor, id);
    // A void invoice holds money only when a gateway payment arrived after voiding.
    if (invoice.status === InvoiceStatus.Void && invoice.amountPaid === 0)
      throw new ConflictException('The invoice is void');
    if (dto.amount > invoice.amountPaid)
      throw new BadRequestException(
        `The refund is more than what was paid (${invoice.amountPaid})`,
      );
    const correction = dto.correction === true;
    // Made in the provider's dashboard already: recorded only (and it resolves the hold
    // an unanswered refund of the same transaction left).
    const recordOnly =
      dto.method === 'online' && !correction && dto.doneAtProvider === true;
    const resolvesHold =
      recordOnly &&
      this.refundLockHeld(invoice) &&
      invoice.refundLock!.reference === dto.reference;
    if (this.refundLockHeld(invoice) && !resolvesHold)
      throw new ConflictException(REFUND_IN_PROGRESS);
    // An online payment is reversed by its transaction id, so it can be recorded again.
    if (dto.method === 'online') this.checkOnlineReversal(invoice, dto);
    const entry = {
      kind: correction ? ('correction' as const) : ('refund' as const),
      payer: 'patient' as const,
      amount: dto.amount,
      method: dto.method,
      reference: dto.reference,
      note: dto.note,
    };
    const updated =
      dto.method === 'online' &&
      !correction &&
      !recordOnly &&
      this.gateway.isEnabled()
        ? await this.refundOnline(actor, invoice, dto, entry)
        : await this.append(
            invoice,
            actor.id,
            entry,
            this.afterRefund(invoice, dto.amount, correction),
            resolvesHold
              ? { 'refundLock.id': invoice.refundLock!.id }
              : this.noRefundLock(),
            resolvesHold ? { refundLock: null } : {},
          );
    await this.audit.record(actor, {
      action: 'refund',
      entity: 'invoice',
      entityId: updated._id,
      patientId: updated.patient,
      metadata: {
        amount: dto.amount,
        method: dto.method,
        reason: dto.note,
        correction,
        ...(recordOnly ? { doneAtProvider: true } : {}),
      },
    });
    // Money that went back is announced; a correction of a mistaken entry is not.
    if (!correction)
      await this.notifications.paymentRefunded({
        id: updated._id,
        patient: updated.patient,
        number: updated.number,
        currency: updated.currency,
        amount: dto.amount,
      });
    return this.toResponse(updated, actor);
  }

  /** Admin: cancels an invoice nothing is paid on; its appointment can be billed again. */
  async void(
    actor: Actor,
    id: string,
    reason: string,
  ): Promise<InvoiceResponse> {
    const invoice = await this.getVisible(actor, id);
    if (invoice.status === InvoiceStatus.Void)
      throw new ConflictException('The invoice is already void');
    if (invoice.amountPaid > 0)
      throw new ConflictException('Refund the payments before voiding');
    if (invoice.claim && invoice.claim.paidAmount > 0)
      throw new ConflictException(
        'The insurer has paid part of this invoice; it cannot be voided',
      );
    const $set: Record<string, unknown> = {
      status: InvoiceStatus.Void,
      voidedAt: new Date(),
      voidedBy: new Types.ObjectId(actor.id),
      voidReason: reason,
    };
    if (invoice.claim) $set['claim.status'] = ClaimStatus.Cancelled;
    const updated = await this.invoices
      .findOneAndUpdate(
        {
          _id: invoice._id,
          amountPaid: 0,
          status: { $ne: InvoiceStatus.Void },
          ...(invoice.claim ? { 'claim.paidAmount': 0 } : {}),
        },
        { $set, $unset: { appointmentKey: 1, orderKey: 1 } },
        { new: true },
      )
      .lean<InvoiceLean>();
    if (!updated)
      throw new ConflictException('The invoice changed; reload and try again');
    await this.audit.record(actor, {
      action: 'void',
      entity: 'invoice',
      entityId: updated._id,
      patientId: updated.patient,
      metadata: { reason },
    });
    await this.notifications.invoiceVoided({
      id: updated._id,
      patient: updated.patient,
      number: updated.number,
      currency: updated.currency,
    });
    return this.toResponse(updated, actor);
  }

  // ── Insurance claims (admin) ──────────────────────────────────────────────

  async submitClaim(
    actor: Actor,
    id: string,
    dto: SubmitClaimDto,
  ): Promise<InvoiceResponse> {
    const invoice = await this.getClaimable(actor, id, [ClaimStatus.Pending]);
    const updated = await this.updateClaim(invoice, {
      'claim.status': ClaimStatus.Submitted,
      'claim.submittedAt': new Date(),
      ...(dto.reference ? { 'claim.reference': dto.reference } : {}),
    });
    await this.claimAudit(actor, updated, 'submitted');
    return this.toResponse(updated, actor);
  }

  /**
   * The insurer's answer. What it declines moves to the patient's share (and the
   * patient is told); 0 rejects the claim.
   */
  async decideClaim(
    actor: Actor,
    id: string,
    dto: ClaimDecisionDto,
  ): Promise<InvoiceResponse> {
    const invoice = await this.getClaimable(actor, id, [
      ClaimStatus.Pending,
      ClaimStatus.Submitted,
    ]);
    const claim = invoice.claim!;
    if (dto.approvedAmount > claim.amount)
      throw new BadRequestException(
        `The approved amount is more than the claim (${claim.amount})`,
      );
    const declined = claim.amount - dto.approvedAmount;
    const status =
      dto.approvedAmount === 0
        ? ClaimStatus.Rejected
        : declined > 0
          ? ClaimStatus.PartiallyApproved
          : ClaimStatus.Approved;
    const patientShare = invoice.patientShare + declined;
    const nextClaim = {
      ...claim,
      status,
      approvedAmount: dto.approvedAmount,
    };
    const updated = await this.updateClaim(invoice, {
      'claim.status': status,
      'claim.approvedAmount': dto.approvedAmount,
      'claim.decidedAt': new Date(),
      ...(dto.reference ? { 'claim.reference': dto.reference } : {}),
      ...(dto.note ? { 'claim.note': dto.note } : {}),
      ...(!claim.submittedAt ? { 'claim.submittedAt': new Date() } : {}),
      patientShare,
      status: statusFor(
        patientShare,
        invoice.amountPaid,
        this.credited(invoice),
        insurerDue(nextClaim),
      ),
    });
    await this.claimAudit(actor, updated, status, {
      approvedAmount: dto.approvedAmount,
      declined,
    });
    // Told what they now owe (a payment held beyond their old share may cover it).
    const balance = this.balance(updated);
    if (declined > 0 && balance > 0)
      await this.notifications.balanceDue({
        id: updated._id,
        patient: updated.patient,
        number: updated.number,
        currency: updated.currency,
        declined,
        balance,
        insurer: updated.coverage?.insurerName ?? '',
      });
    return this.toResponse(updated, actor);
  }

  /** Money received from the insurer for this claim (or, with `correction`, reversed). */
  async recordClaimPayment(
    actor: Actor,
    id: string,
    dto: ClaimPaymentDto,
  ): Promise<InvoiceResponse> {
    if (dto.correction) return this.correctClaimPayment(actor, id, dto);
    const invoice = await this.getClaimable(actor, id, [
      ClaimStatus.Approved,
      ClaimStatus.PartiallyApproved,
    ]);
    const claim = invoice.claim!;
    const due = insurerDue(claim);
    if (dto.amount > due)
      throw new BadRequestException(
        `The amount is more than the insurer owes (${due})`,
      );
    const paidAmount = claim.paidAmount + dto.amount;
    const nextClaim = { ...claim, paidAmount };
    const settled = insurerDue(nextClaim) === 0;
    const entry = this.paymentEntry(actor.id, {
      kind: 'payment',
      payer: 'insurer',
      ...dto,
    });
    const updated = await this.invoices
      .findOneAndUpdate(
        this.asRead(invoice),
        {
          $push: { payments: entry },
          $set: {
            'claim.paidAmount': paidAmount,
            ...(settled
              ? { 'claim.status': ClaimStatus.Paid, 'claim.paidAt': new Date() }
              : {}),
            status: statusFor(
              invoice.patientShare,
              invoice.amountPaid,
              this.credited(invoice),
              insurerDue(nextClaim),
            ),
          },
        },
        { new: true },
      )
      .lean<InvoiceLean>();
    if (!updated)
      throw new ConflictException('The invoice changed; reload and try again');
    await this.claimAudit(actor, updated, 'payment', {
      amount: dto.amount,
      method: dto.method,
    });
    return this.toResponse(updated, actor);
  }

  /** Reverses an insurer payment recorded by mistake: the insurer owes it again. */
  private async correctClaimPayment(
    actor: Actor,
    id: string,
    dto: ClaimPaymentDto,
  ): Promise<InvoiceResponse> {
    const invoice = await this.getClaimable(actor, id, [
      ClaimStatus.Approved,
      ClaimStatus.PartiallyApproved,
      ClaimStatus.Paid,
    ]);
    const claim = invoice.claim!;
    if (dto.amount > claim.paidAmount)
      throw new BadRequestException(
        `The correction is more than the insurer has paid (${claim.paidAmount})`,
      );
    const paidAmount = claim.paidAmount - dto.amount;
    const status =
      claim.status !== ClaimStatus.Paid
        ? claim.status
        : claim.approvedAmount !== null && claim.approvedAmount < claim.amount
          ? ClaimStatus.PartiallyApproved
          : ClaimStatus.Approved;
    const nextClaim = { ...claim, status, paidAmount };
    const entry = this.paymentEntry(actor.id, {
      kind: 'correction',
      payer: 'insurer',
      amount: dto.amount,
      method: dto.method,
      reference: dto.reference,
      note: dto.note,
    });
    const updated = await this.invoices
      .findOneAndUpdate(
        this.asRead(invoice),
        {
          $push: { payments: entry },
          $set: {
            'claim.paidAmount': paidAmount,
            'claim.status': status,
            ...(status !== claim.status ? { 'claim.paidAt': null } : {}),
            status: statusFor(
              invoice.patientShare ?? invoice.total,
              invoice.amountPaid,
              this.credited(invoice),
              insurerDue(nextClaim),
            ),
          },
        },
        { new: true },
      )
      .lean<InvoiceLean>();
    if (!updated)
      throw new ConflictException('The invoice changed; reload and try again');
    await this.claimAudit(actor, updated, 'payment_correction', {
      amount: dto.amount,
      reason: dto.note,
    });
    return this.toResponse(updated, actor);
  }

  /**
   * The insurer reconsiders a rejected or partly approved claim: it is submitted again
   * and the declined part comes off the patient's share (anything the patient already
   * paid for it shows as `overpaid`, to refund).
   */
  async reopenClaim(
    actor: Actor,
    id: string,
    dto: ReopenClaimDto,
  ): Promise<InvoiceResponse> {
    const invoice = await this.getClaimable(actor, id, [
      ClaimStatus.Rejected,
      ClaimStatus.PartiallyApproved,
    ]);
    const claim = invoice.claim!;
    const declined = declinedOf(claim);
    const patientShare = Math.max(
      0,
      (invoice.patientShare ?? invoice.total) - declined,
    );
    const nextClaim = {
      ...claim,
      status: ClaimStatus.Submitted,
      approvedAmount: null,
    };
    const updated = await this.updateClaim(invoice, {
      'claim.status': ClaimStatus.Submitted,
      'claim.approvedAmount': null,
      'claim.decidedAt': null,
      ...(dto.note ? { 'claim.note': dto.note } : {}),
      patientShare,
      status: statusFor(
        patientShare,
        invoice.amountPaid,
        this.credited(invoice),
        insurerDue(nextClaim),
      ),
    });
    await this.claimAudit(actor, updated, 'reopened', { declined });
    return this.toResponse(updated, actor);
  }

  /**
   * The insurer won't pay what is left: the clinic writes it off, or with
   * `chargePatient` it moves to the patient's share (and the patient is told).
   */
  async writeOffClaim(
    actor: Actor,
    id: string,
    dto: WriteOffClaimDto,
  ): Promise<InvoiceResponse> {
    const invoice = await this.getClaimable(actor, id, OPEN_CLAIM_STATUSES);
    const claim = invoice.claim!;
    const due = insurerDue(claim);
    if (due <= 0)
      throw new ConflictException('The insurer owes nothing on this claim');
    const chargePatient = dto.chargePatient === true;
    const patientShare =
      (invoice.patientShare ?? invoice.total) + (chargePatient ? due : 0);
    const updated = await this.updateClaim(invoice, {
      'claim.status': ClaimStatus.WrittenOff,
      'claim.writtenOffAmount': due,
      'claim.writtenOffToPatient': chargePatient,
      'claim.writtenOffAt': new Date(),
      'claim.note': dto.note,
      patientShare,
      status: statusFor(
        patientShare,
        invoice.amountPaid,
        this.credited(invoice),
        0,
      ),
    });
    await this.claimAudit(actor, updated, 'written_off', {
      amount: due,
      chargePatient,
      reason: dto.note,
    });
    const balance = this.balance(updated);
    if (chargePatient && balance > 0)
      await this.notifications.balanceDue({
        id: updated._id,
        patient: updated.patient,
        number: updated.number,
        currency: updated.currency,
        declined: due,
        balance,
        insurer: updated.coverage?.insurerName ?? '',
      });
    return this.toResponse(updated, actor);
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  /**
   * Who may read which invoice. A doctor reads the invoices of the patients they
   * treat (a non-cancelled appointment with them); anything else answers 404 from
   * `getVisible`, so an invoice's existence is never revealed.
   */
  private async scope(actor: Actor): Promise<FilterQuery<Invoice>> {
    if (actor.role === Role.Patient) {
      if (!actor.patientId)
        throw new ForbiddenException('No patient profile for this account');
      return { patient: new Types.ObjectId(actor.patientId) };
    }
    if (actor.role === Role.Doctor) {
      if (!actor.doctorId)
        throw new ForbiddenException('No doctor profile for this account');
      return {
        patient: {
          $in: await this.appointments.patientIdsForDoctor(actor.doctorId),
        },
      };
    }
    if (FRONT_DESK_ROLES.includes(actor.role)) return {};
    throw new ForbiddenException(
      'You do not have permission to perform this action',
    );
  }

  /** Outside the caller's scope answers 404, like clinical records. */
  private async getVisible(actor: Actor, id: string): Promise<InvoiceLean> {
    const invoice = isValidObjectId(id)
      ? await this.invoices
          .findOne({ _id: id, ...(await this.scope(actor)) })
          .lean<InvoiceLean>()
      : null;
    if (!invoice) throw new NotFoundException('Invoice not found');
    return invoice;
  }

  private async getClaimable(
    actor: Actor,
    id: string,
    allowed: ClaimStatus[],
  ): Promise<InvoiceLean> {
    const invoice = await this.getVisible(actor, id);
    if (!invoice.claim)
      throw new BadRequestException('This invoice has no insurance claim');
    if (invoice.status === InvoiceStatus.Void)
      throw new ConflictException('The invoice is void');
    if (!allowed.includes(invoice.claim.status))
      throw new ConflictException(
        `The claim is ${invoice.claim.status.replace('_', ' ')}`,
      );
    return invoice;
  }

  /** A claim change, conditional on the claim still being as read. */
  private async updateClaim(
    invoice: InvoiceLean,
    $set: Record<string, unknown>,
  ): Promise<InvoiceLean> {
    const updated = await this.invoices
      .findOneAndUpdate(this.asRead(invoice), { $set }, { new: true })
      .lean<InvoiceLean>();
    if (!updated)
      throw new ConflictException('The invoice changed; reload and try again');
    return updated;
  }

  private claimAudit(
    actor: Actor,
    invoice: InvoiceLean,
    step: string,
    extra: Record<string, unknown> = {},
  ) {
    return this.audit.record(actor, {
      action: 'claim',
      entity: 'invoice',
      entityId: invoice._id,
      patientId: invoice.patient,
      metadata: {
        step,
        insurer: invoice.coverage?.insurerName,
        ...extra,
      },
    });
  }

  /**
   * The patient's insurance for a new invoice: the card on file when it is valid today
   * and its insurer still accepted, unless the desk chose not to use it.
   */
  private async coverageFor(
    patient: PatientLean,
    useInsurance: boolean | undefined,
  ): Promise<InvoiceCoverage | null> {
    if (useInsurance === false) return null;
    const card = patient.insurance;
    const today = DateTime.now().setZone(this.zone).toISODate()!;
    const valid =
      card &&
      (!card.validUntil ||
        DateTime.fromJSDate(card.validUntil, { zone: 'UTC' }).toISODate()! >=
          today);
    if (!valid) {
      if (useInsurance === true)
        throw new BadRequestException(
          'The patient has no valid insurance card on file',
        );
      return null;
    }
    const insurer = await this.insurers.findById(card.insurer);
    if (!insurer?.active) {
      if (useInsurance === true)
        throw new BadRequestException('This insurer is no longer accepted');
      return null;
    }
    return {
      insurer: insurer._id,
      insurerName: insurer.name,
      memberNumber: card.memberNumber,
      percent: card.coveragePercent ?? insurer.defaultCoveragePercent,
    };
  }

  /**
   * Refunding or correcting an online payment names its transaction (the reference),
   * and can't exceed what is left of it.
   */
  private checkOnlineReversal(invoice: InvoiceLean, dto: RefundDto): void {
    if (!dto.reference || !this.hasOnlinePayment(invoice, dto.reference))
      throw new BadRequestException(
        dto.correction
          ? 'To correct an online payment, give its transaction id as the reference'
          : 'To refund online, give the online payment’s transaction id as the reference',
      );
    const left = this.onlineAmountLeft(invoice, dto.reference);
    if (dto.amount > left)
      throw new BadRequestException(
        `The amount is more than what is left of that online payment (${left})`,
      );
  }

  /**
   * Money paid online goes back the same way. The invoice is locked for refunds
   * before the gateway is asked, so the same money can't go back twice (two admins,
   * a retry after a timeout), and the refund is recorded once the gateway confirms —
   * whatever else changed on the invoice meanwhile, since the money has left.
   */
  private async refundOnline(
    actor: Actor,
    invoice: InvoiceLean,
    dto: RefundDto,
    entry: Parameters<InvoicesService['paymentEntry']>[1],
  ): Promise<InvoiceLean> {
    const lock = {
      id: new Types.ObjectId(),
      amount: dto.amount,
      reference: dto.reference!,
      at: new Date(),
      by: new Types.ObjectId(actor.id),
    };
    const locked = await this.invoices
      .findOneAndUpdate(
        { ...this.asRead(invoice), ...this.noRefundLock() },
        { $set: { refundLock: lock } },
      )
      .lean<InvoiceLean>();
    if (!locked)
      throw new ConflictException(
        'The invoice changed or another refund is in progress; reload and try again',
      );
    try {
      await this.gateway.refund(lock.reference, lock.amount);
    } catch (error) {
      const uncertain = !(error instanceof GatewayError) || error.uncertain;
      // Refused: nothing moved. No answer: it may have gone through, so the lock stays
      // (it lapses) while someone checks the provider's dashboard.
      if (!uncertain) await this.releaseRefundLock(invoice._id, lock.id);
      if (error instanceof GatewayError)
        throw new BadGatewayException(
          uncertain
            ? `${error.message}. Check the transaction in the payment provider's dashboard before trying again; refunds of this invoice are held for ${REFUND_LOCK_MINUTES} minutes`
            : error.message,
        );
      throw error;
    }
    for (let attempt = 0; attempt < 10; attempt++) {
      const current = await this.invoices
        .findById(invoice._id)
        .lean<InvoiceLean>();
      if (!current) break;
      const ours = current.refundLock?.id?.equals(lock.id) ?? false;
      try {
        return await this.append(
          current,
          actor.id,
          entry,
          this.afterRefund(current, dto.amount, false),
          ours ? { 'refundLock.id': lock.id } : {},
          ours ? { refundLock: null } : {},
        );
      } catch (error) {
        if (!(error instanceof ConflictException)) throw error;
      }
    }
    this.logger.error(
      `Refund of ${dto.amount} on transaction ${lock.reference} (invoice ${invoice.number}) went through at the gateway but could not be recorded`,
    );
    throw new InternalServerErrorException(
      'The refund went through at the payment provider but could not be saved; do not refund again — contact support with the invoice number',
    );
  }

  private async releaseRefundLock(
    invoiceId: Types.ObjectId,
    lockId: Types.ObjectId,
  ): Promise<void> {
    await this.invoices.updateOne(
      { _id: invoiceId, 'refundLock.id': lockId },
      { $set: { refundLock: null } },
    );
  }

  private refundLockHeld(invoice: InvoiceLean): boolean {
    return (
      !!invoice.refundLock &&
      invoice.refundLock.at.getTime() >
        Date.now() - REFUND_LOCK_MINUTES * 60_000
    );
  }

  /** No online refund in progress (or only one that lapsed). */
  private noRefundLock(): FilterQuery<Invoice> {
    return {
      $or: [
        { refundLock: null },
        {
          'refundLock.at': {
            $lt: new Date(Date.now() - REFUND_LOCK_MINUTES * 60_000),
          },
        },
      ],
    };
  }

  /** What is left of an online payment: paid, less what was refunded or corrected. */
  private onlineAmountLeft(invoice: InvoiceLean, reference: string): number {
    return (invoice.payments ?? [])
      .filter(
        (p) =>
          p.method === 'online' &&
          p.reference === reference &&
          (p.payer ?? 'patient') === 'patient',
      )
      .reduce(
        (sum, p) => sum + (p.kind === 'payment' ? p.amount : -p.amount),
        0,
      );
  }

  /**
   * The online transaction is already recorded (a refund doesn't undo that; a
   * correction of the whole amount — recorded by mistake — does).
   */
  private hasOnlinePayment(invoice: InvoiceLean, reference: string): boolean {
    let recorded = 0;
    for (const p of invoice.payments ?? [])
      if (
        p.method === 'online' &&
        p.reference === reference &&
        (p.payer ?? 'patient') === 'patient'
      )
        recorded +=
          p.kind === 'payment'
            ? p.amount
            : p.kind === 'correction'
              ? -p.amount
              : 0;
    return recorded > 0;
  }

  private async afterPatientPayment(
    actor: Actor,
    invoice: InvoiceLean,
    amount: number,
    method: PaymentMethod,
  ): Promise<void> {
    await this.audit.record(actor, {
      action: 'payment',
      entity: 'invoice',
      entityId: invoice._id,
      patientId: invoice.patient,
      metadata: { amount, method },
    });
    await this.notifications.paymentReceived({
      id: invoice._id,
      patient: invoice.patient,
      number: invoice.number,
      currency: invoice.currency,
      amount,
      balance: this.balance(invoice),
    });
  }

  private paymentEntry(
    userId: string,
    input: {
      kind: PaymentKind;
      payer: Payer;
      amount: number;
      method: PaymentMethod;
      reference?: string | null;
      note?: string | null;
    },
  ): InvoicePayment {
    return {
      _id: new Types.ObjectId(),
      kind: input.kind,
      payer: input.payer,
      amount: input.amount,
      method: input.method,
      reference: input.reference ?? null,
      note: input.note ?? null,
      at: new Date(),
      by: new Types.ObjectId(userId),
    };
  }

  /**
   * Adds a patient payment, refund or correction, if the invoice is still as read
   * (plus `guard`); `extra` is set with it.
   */
  private async append(
    invoice: InvoiceLean,
    userId: string,
    input: Parameters<InvoicesService['paymentEntry']>[1],
    next: Amounts,
    guard: FilterQuery<Invoice> = {},
    extra: Record<string, unknown> = {},
  ): Promise<InvoiceLean> {
    const status =
      invoice.status === InvoiceStatus.Void
        ? InvoiceStatus.Void
        : statusFor(
            invoice.patientShare ?? invoice.total,
            next.amountPaid,
            next.amountCredited,
            insurerDue(invoice.claim),
          );
    const updated = await this.invoices
      .findOneAndUpdate(
        { ...this.asRead(invoice), ...guard },
        {
          $push: { payments: this.paymentEntry(userId, input) },
          $set: { ...next, status, ...extra },
        },
        { new: true },
      )
      .lean<InvoiceLean>();
    if (!updated)
      throw new ConflictException('The invoice changed; reload and try again');
    return updated;
  }

  /**
   * The invoice exactly as read, in everything its status depends on: a write that
   * computed the status from these numbers only lands if none of them changed (a
   * desk payment and an insurer payment at once can't leave a stale status).
   */
  private asRead(invoice: InvoiceLean): FilterQuery<Invoice> {
    return {
      _id: invoice._id,
      status: invoice.status,
      amountPaid: invoice.amountPaid,
      amountRefunded: this.refunded(invoice),
      ...(invoice.patientShare !== undefined
        ? { patientShare: invoice.patientShare }
        : {}),
      ...(invoice.claim
        ? {
            'claim.status': invoice.claim.status,
            'claim.paidAmount': invoice.claim.paidAmount,
          }
        : {}),
    };
  }

  private afterPayment(invoice: InvoiceLean, amount: number): Amounts {
    return {
      amountPaid: invoice.amountPaid + amount,
      amountRefunded: this.refunded(invoice),
      amountCredited: this.credited(invoice),
    };
  }

  /** A refund settles the invoice except the part returning an overpayment. */
  private afterRefund(
    invoice: InvoiceLean,
    amount: number,
    correction: boolean,
  ): Amounts {
    const credit =
      correction || invoice.status === InvoiceStatus.Void
        ? 0
        : creditOfRefund(
            invoice.patientShare ?? invoice.total,
            invoice.amountPaid,
            this.credited(invoice),
            amount,
          );
    return {
      amountPaid: invoice.amountPaid - amount,
      amountRefunded: this.refunded(invoice) + (correction ? 0 : amount),
      amountCredited: this.credited(invoice) + credit,
    };
  }

  /** An explicit branch, else the appointment's, else the receptionist's own. */
  private async issuingBranch(
    actor: Actor,
    requested: string | undefined,
    fromAppointment: Types.ObjectId | null,
  ): Promise<Types.ObjectId | null> {
    if (requested)
      return (await this.branches.assertActive([requested])).get(requested)!;
    if (fromAppointment) return fromAppointment;
    if (actor.role === Role.Receptionist)
      return (await this.users.findById(actor.id))?.branch ?? null;
    return null;
  }

  /** "INV-2026-000123": one sequence per year (clinic timezone), atomic across instances. */
  private async nextNumber(): Promise<string> {
    const year = DateTime.now().setZone(this.zone).year;
    const counter = await this.counters
      .findOneAndUpdate(
        { _id: `invoice:${year}` },
        { $inc: { seq: 1 } },
        { upsert: true, new: true },
      )
      .lean<Counter>();
    return `INV-${year}-${String(counter.seq).padStart(6, '0')}`;
  }

  private async resolveLines(input: InvoiceLineDto[]): Promise<PricedLine[]> {
    const ids = input
      .filter((l) => l.serviceId)
      .map((l) => new Types.ObjectId(l.serviceId));
    const services = new Map(
      (await this.catalog.findActiveByIds(ids)).map((s) => [
        s._id.toString(),
        s,
      ]),
    );
    return input.map((line) => {
      if (line.serviceId) {
        const service = services.get(line.serviceId);
        if (!service)
          throw new BadRequestException(
            `Unknown or inactive service ${line.serviceId}`,
          );
        return {
          description: service.name,
          unitPrice: service.price,
          quantity: line.quantity ?? 1,
          service: service._id,
          taxable: service.taxable ?? false,
        };
      }
      return {
        description: line.description!,
        unitPrice: line.unitPrice!,
        quantity: line.quantity ?? 1,
        taxable: line.taxable ?? false,
      };
    });
  }

  private async consultationLine(doctor: Types.ObjectId): Promise<LineInput[]> {
    const profile = await this.doctors.getById(doctor.toString());
    if (!profile.consultationFee)
      throw new BadRequestException(
        "The doctor's consultation fee is not set; add the lines yourself or ask an admin to set it",
      );
    const summary = (await this.doctors.summaries([doctor])).get(
      doctor.toString(),
    );
    return [
      {
        description: `Consultation — Dr. ${summary?.name ?? ''}`.trim(),
        quantity: 1,
        unitPrice: profile.consultationFee,
        taxable: false,
      },
    ];
  }

  private refunded(invoice: InvoiceLean): number {
    return invoice.amountRefunded ?? 0;
  }

  private credited(invoice: InvoiceLean): number {
    return invoice.amountCredited ?? 0;
  }

  /** What the patient still owes (0 on a void invoice). */
  balance(invoice: InvoiceLean): number {
    return invoice.status === InvoiceStatus.Void
      ? 0
      : balanceOf(
          invoice.patientShare ?? invoice.total,
          invoice.amountPaid,
          this.credited(invoice),
        );
  }

  async toResponse(
    invoice: InvoiceLean,
    viewer?: Actor,
  ): Promise<InvoiceResponse> {
    return (await this.toResponses([invoice], viewer))[0];
  }

  /** Payment notes are the desk's and admins' own; patients don't see them. */
  async toResponses(
    rows: InvoiceLean[],
    viewer?: Actor,
  ): Promise<InvoiceResponse[]> {
    const staffView = viewer?.role !== Role.Patient;
    const staffIds = staffView
      ? [
          ...new Map(
            rows
              .flatMap((r) => [
                r.issuedBy,
                ...(r.payments ?? []).map((p) => p.by),
              ])
              .filter((id): id is Types.ObjectId => !!id)
              .map((id) => [id.toString(), id]),
          ).values(),
        ]
      : [];
    const [patients, doctors, branches, staff] = await Promise.all([
      this.patients.summaries(rows.map((r) => r.patient)),
      this.doctors.summaries(rows.flatMap((r) => (r.doctor ? [r.doctor] : []))),
      this.branches.summaries(rows.map((r) => r.branch)),
      staffIds.length ? this.users.findByIds(staffIds) : Promise.resolve([]),
    ]);
    const names = new Map(staff.map((u) => [u._id.toString(), u.name]));
    const person = (id: Types.ObjectId | null | undefined) =>
      staffView && id
        ? { id: id.toString(), name: names.get(id.toString()) ?? 'Unknown' }
        : null;
    return rows.map((r) => {
      const patientShare = r.patientShare ?? r.total;
      return {
        id: r._id.toString(),
        number: r.number,
        patient: patients.get(r.patient.toString()) ?? {
          id: r.patient.toString(),
          name: 'Unknown',
          medicalRecordNumber: null,
        },
        doctor: r.doctor ? (doctors.get(r.doctor.toString()) ?? null) : null,
        branch: r.branch ? (branches.get(r.branch.toString()) ?? null) : null,
        appointmentId: r.appointment?.toString() ?? null,
        orderId: r.order?.toString() ?? null,
        lines: r.lines.map((l) => ({
          description: l.description,
          quantity: l.quantity,
          unitPrice: l.unitPrice,
          total: l.total,
          serviceId: l.service?.toString() ?? null,
          taxable: l.taxable ?? false,
        })),
        subtotal: r.subtotal,
        discount: r.discount,
        taxRate: r.taxRate ?? 0,
        tax: r.tax ?? 0,
        total: r.total,
        coverage: r.coverage
          ? {
              insurerId: r.coverage.insurer.toString(),
              insurerName: r.coverage.insurerName,
              memberNumber: r.coverage.memberNumber,
              percent: r.coverage.percent,
            }
          : null,
        patientShare,
        insurerShare: r.total - patientShare,
        claim: r.claim
          ? {
              status: r.claim.status,
              amount: r.claim.amount,
              approvedAmount: r.claim.approvedAmount ?? null,
              paidAmount: r.claim.paidAmount,
              due: insurerDue(r.claim),
              reference: r.claim.reference ?? null,
              note: staffView ? (r.claim.note ?? null) : null,
              submittedAt: r.claim.submittedAt ?? null,
              decidedAt: r.claim.decidedAt ?? null,
              paidAt: r.claim.paidAt ?? null,
              writtenOffAmount: r.claim.writtenOffAmount ?? 0,
              writtenOffToPatient: r.claim.writtenOffToPatient ?? false,
              writtenOffAt: r.claim.writtenOffAt ?? null,
            }
          : null,
        amountPaid: r.amountPaid,
        amountRefunded: this.refunded(r),
        amountCredited: this.credited(r),
        balance: this.balance(r),
        overpaid:
          r.status === InvoiceStatus.Void
            ? r.amountPaid
            : overpaidOf(patientShare, r.amountPaid, this.credited(r)),
        refundInProgress: staffView && this.refundLockHeld(r),
        status: r.status,
        currency: r.currency,
        payments: (r.payments ?? []).map((p) => ({
          id: p._id.toString(),
          kind: p.kind,
          payer: p.payer ?? 'patient',
          amount: p.amount,
          method: p.method,
          reference: p.reference ?? null,
          note: staffView ? (p.note ?? null) : null,
          at: p.at,
          by: person(p.by),
        })),
        notes: r.notes ?? null,
        issuedAt: r.issuedAt,
        issuedBy: person(r.issuedBy),
        voidedAt: r.voidedAt ?? null,
        voidReason: r.voidReason ?? null,
      };
    });
  }
}

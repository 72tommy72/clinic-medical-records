import {
  BadRequestException,
  Injectable,
  StreamableFile,
} from '@nestjs/common';
import { Role } from '../../common/constants/role.enum';
import { UsersService } from '../users/users.service';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { DateTime } from 'luxon';
import { Model, Types } from 'mongoose';
import type { Env } from '../../config/env';
import { parseInstant } from '../../common/mongo/date-range';
import { BranchesService } from '../branches/branches.service';
import { DoctorsService } from '../doctors/doctors.service';
import {
  DeskReportQueryDto,
  RevenueExportQueryDto,
  RevenueQueryDto,
} from './dto/billing.dto';
import {
  DeskCashierReport,
  DeskEntryResponse,
  DeskMethodTotals,
  DeskReportResponse,
  RevenueByDay,
  RevenueByInsurer,
  RevenueByMethod,
  RevenueResponse,
} from './dto/billing.response';
import { declinedOf } from './invoices.service';
import { balanceOf, insurerDue, overpaidOf } from './invoice-math';
import {
  ClaimStatus,
  Invoice,
  InvoicePayment,
  InvoiceStatus,
  PAYMENT_METHODS,
  PaymentMethod,
} from './schemas/invoice.schema';
import { csvAmount, csvFile, CsvValue } from '../../common/csv/csv';
import type { Actor } from '../../common/types/authenticated-user';
import { AuditService } from '../audit/audit.service';

const MAX_RANGE_DAYS = 366;

type IssuedRow = Pick<
  Invoice,
  | 'doctor'
  | 'branch'
  | 'total'
  | 'discount'
  | 'tax'
  | 'patientShare'
  | 'amountPaid'
  | 'amountCredited'
  | 'coverage'
  | 'claim'
  | 'issuedAt'
>;

interface Bucket<K> {
  key: K;
  invoices: number;
  billed: number;
  collected: number;
}

/**
 * What was billed and what was received, per day, method, doctor, branch and insurer,
 * in the clinic's timezone. Read with narrow projections and summed in code (as for
 * the admin statistics), which keeps day boundaries right for the clinic.
 *
 * For the invoices issued in the range: billed + overpaid = collected + credited +
 * outstanding + writtenOff, where collected counts the patients' payments (net of
 * refunds) and the insurers' payments, credited the refunds that settled part of an
 * invoice, outstanding what patients and insurers still owe, writtenOff what insurers
 * left unpaid and the clinic absorbed, and overpaid what is held beyond a patient's
 * share until an admin gives it back.
 * Separately, received and refunded are the money that moved in the range.
 */
@Injectable()
export class RevenueService {
  private readonly zone: string;
  private readonly currency: string;

  constructor(
    @InjectModel(Invoice.name) private readonly invoices: Model<Invoice>,
    private readonly doctors: DoctorsService,
    private readonly branches: BranchesService,
    private readonly audit: AuditService,
    private readonly users: UsersService,
    config: ConfigService<Env, true>,
  ) {
    this.zone = config.get('APP_TIMEZONE', { infer: true });
    this.currency = config.get('CURRENCY', { infer: true });
  }

  /** The range a query asks for, checked (defaults to the last 30 days). */
  range(query: { from?: string; to?: string }): { from: Date; to: Date } {
    const to = query.to ? parseInstant(query.to, this.zone) : new Date();
    const from = query.from
      ? parseInstant(query.from, this.zone)
      : new Date(to.getTime() - 30 * 86400_000);
    if (from >= to) throw new BadRequestException('from must be before to');
    if (to.getTime() - from.getTime() > MAX_RANGE_DAYS * 86400_000)
      throw new BadRequestException(
        `The range can be at most ${MAX_RANGE_DAYS} days`,
      );
    return { from, to };
  }

  /** One table of the report as CSV (amounts as decimals, e.g. 250.00). */
  async exportCsv(
    actor: Actor,
    query: RevenueExportQueryDto,
  ): Promise<StreamableFile> {
    const report = await this.report(query);
    const by = query.by ?? 'day';
    await this.audit.record(actor, {
      action: 'export',
      entity: 'invoice',
      metadata: { csv: `revenue-by-${by}` },
    });
    const money = (n: number) => csvAmount(n, report.currency);
    const tables: Record<
      NonNullable<RevenueExportQueryDto['by']>,
      [string[], CsvValue[][]]
    > = {
      day: [
        ['Date', 'Billed', 'Received (net)'],
        report.byDay.map((d) => [d.date, money(d.billed), money(d.received)]),
      ],
      doctor: [
        ['Doctor', 'Specialization', 'Invoices', 'Billed', 'Collected'],
        report.byDoctor.map((d) => [
          d.doctor?.name ?? '(none)',
          d.doctor?.specialization ?? '',
          d.invoices,
          money(d.billed),
          money(d.collected),
        ]),
      ],
      branch: [
        ['Branch', 'Invoices', 'Billed', 'Collected'],
        report.byBranch.map((b) => [
          b.branch?.name ?? '(none)',
          b.invoices,
          money(b.billed),
          money(b.collected),
        ]),
      ],
      method: [
        ['Method', 'Received', 'Refunded'],
        report.byMethod.map((m) => [
          m.method,
          money(m.received),
          money(m.refunded),
        ]),
      ],
      insurer: [
        [
          'Insurer',
          'Claims',
          'Claimed',
          'Approved',
          'Paid',
          'Due',
          'Declined',
          'Written off',
        ],
        report.insurance.byInsurer.map((i) => [
          i.insurerName,
          i.claims,
          money(i.claimed),
          money(i.approved),
          money(i.paid),
          money(i.due),
          money(i.declined),
          money(i.writtenOff),
        ]),
      ],
    };
    const [header, rows] = tables[by];
    const from = DateTime.fromJSDate(report.from, {
      zone: this.zone,
    }).toISODate();
    const to = DateTime.fromJSDate(report.to, { zone: this.zone }).toISODate();
    return csvFile(`revenue-by-${by}-${from}-${to}.csv`, header, rows);
  }

  /**
   * One day's patient money (clinic timezone) by cashier and method, to close the
   * till: what each cashier received, refunded and corrected. Receptionists see only
   * their own entries; admins everyone's, or one cashier's.
   */
  async deskReport(
    actor: Actor,
    query: DeskReportQueryDto,
  ): Promise<DeskReportResponse> {
    const day = query.date
      ? DateTime.fromISO(query.date, { zone: this.zone })
      : DateTime.now().setZone(this.zone);
    if (!day.isValid) throw new BadRequestException('Invalid date');
    const from = day.startOf('day').toJSDate();
    const to = day.startOf('day').plus({ days: 1 }).toJSDate();
    const cashier =
      actor.role === Role.Receptionist ? actor.id : (query.cashierId ?? null);
    const rows = await this.invoices
      .find({
        'payments.at': { $gte: from, $lt: to },
        ...(query.branchId
          ? { branch: new Types.ObjectId(query.branchId) }
          : {}),
      })
      .select('number payments')
      .lean<
        Array<{
          _id: Types.ObjectId;
          number: string;
          payments: InvoicePayment[];
        }>
      >();

    const entries: Array<{
      invoiceId: string;
      number: string;
      p: InvoicePayment;
    }> = [];
    for (const inv of rows)
      for (const p of inv.payments ?? [])
        if (
          p.at >= from &&
          p.at < to &&
          (p.payer ?? 'patient') === 'patient' &&
          (!cashier || p.by?.toString() === cashier)
        )
          entries.push({
            invoiceId: inv._id.toString(),
            number: inv.number,
            p,
          });
    entries.sort((a, b) => a.p.at.getTime() - b.p.at.getTime());

    const people = new Map(
      (
        await this.users.findByIds([
          ...new Map(entries.map((e) => [e.p.by.toString(), e.p.by])).values(),
        ])
      ).map((u) => [u._id.toString(), u.name]),
    );
    const person = (id: Types.ObjectId) => ({
      id: id.toString(),
      name: people.get(id.toString()) ?? 'Unknown',
    });
    const blank = (method: PaymentMethod): DeskMethodTotals => ({
      method,
      received: 0,
      refunded: 0,
      corrected: 0,
      net: 0,
    });
    const add = (t: Omit<DeskMethodTotals, 'method'>, p: InvoicePayment) => {
      if (p.kind === 'payment') t.received += p.amount;
      else if (p.kind === 'correction') t.corrected += p.amount;
      else t.refunded += p.amount;
      t.net = t.received - t.refunded - t.corrected;
    };
    const totals = {
      entries: 0,
      received: 0,
      refunded: 0,
      corrected: 0,
      net: 0,
    };
    const byMethod = new Map<PaymentMethod, DeskMethodTotals>();
    const byCashier = new Map<
      string,
      DeskCashierReport & { methods: Map<PaymentMethod, DeskMethodTotals> }
    >();
    for (const { p } of entries) {
      totals.entries++;
      add(totals, p);
      if (!byMethod.has(p.method)) byMethod.set(p.method, blank(p.method));
      add(byMethod.get(p.method)!, p);
      const key = p.by.toString();
      if (!byCashier.has(key))
        byCashier.set(key, {
          cashier: person(p.by),
          entries: 0,
          received: 0,
          refunded: 0,
          corrected: 0,
          net: 0,
          byMethod: [],
          methods: new Map(),
        });
      const row = byCashier.get(key)!;
      row.entries++;
      add(row, p);
      if (!row.methods.has(p.method))
        row.methods.set(p.method, blank(p.method));
      add(row.methods.get(p.method)!, p);
    }
    await this.audit.record(actor, {
      action: 'read',
      entity: 'invoice',
      metadata: { deskReport: day.toISODate(), cashier },
    });
    const entryResponses: DeskEntryResponse[] = entries.map((e) => ({
      invoiceId: e.invoiceId,
      invoiceNumber: e.number,
      kind: e.p.kind,
      method: e.p.method,
      amount: e.p.amount,
      reference: e.p.reference ?? null,
      at: e.p.at,
      cashier: person(e.p.by),
    }));
    return {
      date: day.toISODate(),
      from,
      to,
      timezone: this.zone,
      currency: this.currency,
      branchId: query.branchId ?? null,
      totals,
      byMethod: [...byMethod.values()],
      cashiers: [...byCashier.values()]
        .map(({ methods, ...row }) => ({
          ...row,
          byMethod: [...methods.values()],
        }))
        .sort((a, b) => b.net - a.net),
      entries: entryResponses,
    };
  }

  async report(query: RevenueQueryDto): Promise<RevenueResponse> {
    const { from, to } = this.range(query);
    const branch = query.branchId
      ? { branch: new Types.ObjectId(query.branchId) }
      : {};
    const [issued, withPayments] = await Promise.all([
      this.invoices
        .find({
          issuedAt: { $gte: from, $lt: to },
          status: { $ne: InvoiceStatus.Void },
          ...branch,
        })
        .select(
          'doctor branch total discount tax patientShare amountPaid amountCredited coverage claim issuedAt',
        )
        .lean<IssuedRow[]>(),
      this.invoices
        .find({ 'payments.at': { $gte: from, $lt: to }, ...branch })
        .select('payments')
        .lean<Array<{ payments: InvoicePayment[] }>>(),
    ]);

    const day = (d: Date) =>
      DateTime.fromJSDate(d, { zone: this.zone }).toISODate()!;
    const byDay = new Map<string, RevenueByDay>();
    const dayBucket = (date: string) => {
      if (!byDay.has(date)) byDay.set(date, { date, billed: 0, received: 0 });
      return byDay.get(date)!;
    };
    const byDoctor = new Map<string, Bucket<Types.ObjectId | null>>();
    const byBranch = new Map<string, Bucket<Types.ObjectId | null>>();
    const byInsurer = new Map<string, RevenueByInsurer>();
    const bump = (
      map: Map<string, Bucket<Types.ObjectId | null>>,
      key: Types.ObjectId | null | undefined,
      billed: number,
      collected: number,
    ) => {
      const id = key?.toString() ?? 'none';
      const bucket = map.get(id) ?? {
        key: key ?? null,
        invoices: 0,
        billed: 0,
        collected: 0,
      };
      bucket.invoices++;
      bucket.billed += billed;
      bucket.collected += collected;
      map.set(id, bucket);
    };

    let billed = 0;
    let discounts = 0;
    let tax = 0;
    let collected = 0;
    let credited = 0;
    let outstanding = 0;
    let overpaid = 0;
    let writtenOff = 0;
    const insurance = {
      billed: 0,
      paid: 0,
      outstanding: 0,
      declined: 0,
      writtenOff: 0,
    };
    for (const inv of issued) {
      const patientShare = inv.patientShare ?? inv.total;
      const creditedOnIt = inv.amountCredited ?? 0;
      const insurerPaid = inv.claim?.paidAmount ?? 0;
      const insurerOwes = insurerDue(inv.claim);
      const held = inv.amountPaid + insurerPaid;
      billed += inv.total;
      discounts += inv.discount;
      tax += inv.tax ?? 0;
      collected += held;
      credited += creditedOnIt;
      overpaid += overpaidOf(patientShare, inv.amountPaid, creditedOnIt);
      outstanding +=
        balanceOf(patientShare, inv.amountPaid, creditedOnIt) + insurerOwes;
      dayBucket(day(inv.issuedAt)).billed += inv.total;
      bump(byDoctor, inv.doctor, inv.total, held);
      bump(byBranch, inv.branch, inv.total, held);

      if (inv.claim && inv.coverage) {
        const claim = inv.claim;
        insurance.billed += claim.amount;
        insurance.paid += claim.paidAmount;
        insurance.outstanding += insurerOwes;
        const declined = declinedOf(claim);
        const absorbed = claim.writtenOffToPatient
          ? 0
          : (claim.writtenOffAmount ?? 0);
        insurance.declined += declined;
        insurance.writtenOff += absorbed;
        writtenOff += absorbed;
        const id = inv.coverage.insurer.toString();
        const row = byInsurer.get(id) ?? {
          insurerId: id,
          insurerName: inv.coverage.insurerName,
          claims: 0,
          claimed: 0,
          approved: 0,
          paid: 0,
          due: 0,
          declined: 0,
          writtenOff: 0,
        };
        row.declined += declined;
        row.writtenOff += absorbed;
        row.claims++;
        row.claimed += claim.amount;
        row.approved +=
          claim.status === ClaimStatus.Rejected
            ? 0
            : (claim.approvedAmount ?? 0);
        row.paid += claim.paidAmount;
        row.due += insurerOwes;
        byInsurer.set(id, row);
      }
    }

    const methods = new Map<PaymentMethod, RevenueByMethod>(
      PAYMENT_METHODS.map((m) => [m, { method: m, received: 0, refunded: 0 }]),
    );
    let received = 0;
    let refunded = 0;
    for (const inv of withPayments) {
      for (const p of inv.payments) {
        if (p.at < from || p.at >= to) continue;
        const bucket = methods.get(p.method)!;
        if (p.kind === 'payment') {
          received += p.amount;
          bucket.received += p.amount;
          dayBucket(day(p.at)).received += p.amount;
        } else if (p.kind === 'correction') {
          // A payment recorded by mistake: it was never received.
          received -= p.amount;
          bucket.received -= p.amount;
          dayBucket(day(p.at)).received -= p.amount;
        } else {
          refunded += p.amount;
          bucket.refunded += p.amount;
          dayBucket(day(p.at)).received -= p.amount;
        }
      }
    }

    const [doctorNames, branchNames] = await Promise.all([
      this.doctors.summaries(
        [...byDoctor.values()].flatMap((b) => (b.key ? [b.key] : [])),
      ),
      this.branches.summaries([...byBranch.values()].map((b) => b.key)),
    ]);
    return {
      from,
      to,
      branchId: query.branchId ?? null,
      timezone: this.zone,
      currency: this.currency,
      invoices: issued.length,
      billed,
      discounts,
      tax,
      collected,
      credited,
      outstanding,
      writtenOff,
      overpaid,
      insurance: {
        ...insurance,
        byInsurer: [...byInsurer.values()].sort(
          (a, b) => b.claimed - a.claimed,
        ),
      },
      received,
      refunded,
      byMethod: [...methods.values()].filter((m) => m.received || m.refunded),
      byDoctor: [...byDoctor.values()]
        .map((b) => ({
          doctor: b.key ? (doctorNames.get(b.key.toString()) ?? null) : null,
          invoices: b.invoices,
          billed: b.billed,
          collected: b.collected,
        }))
        .sort((a, b) => b.billed - a.billed),
      byBranch: [...byBranch.values()]
        .map((b) => ({
          branch: b.key ? (branchNames.get(b.key.toString()) ?? null) : null,
          invoices: b.invoices,
          billed: b.billed,
          collected: b.collected,
        }))
        .sort((a, b) => b.billed - a.billed),
      byDay: [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date)),
    };
  }
}

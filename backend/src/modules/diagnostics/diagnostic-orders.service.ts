import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model, Types } from 'mongoose';
import type { Env } from '../../config/env';
import { Role } from '../../common/constants/role.enum';
import { buildPage, Paginated, skipFor } from '../../common/dto/paginated';
import { dateRange } from '../../common/mongo/date-range';
import { isValidObjectId } from '../../common/mongo/object-id';
import type { Actor } from '../../common/types/authenticated-user';
import {
  assertClinicalRole,
  ClinicalAccessService,
} from '../appointments/clinical-access.service';
import { AuditService } from '../audit/audit.service';
import { DoctorsService } from '../doctors/doctors.service';
import { MedicalFilesService } from '../medical-files/medical-files.service';
import { MedicalVisitsService } from '../medical-visits/medical-visits.service';
import { MedicalFileResponse } from '../medical-files/dto/medical-file.response';
import { NotificationsService } from '../notifications/notifications.service';
import { PatientsService } from '../patients/patients.service';
import { UsersService } from '../users/users.service';
import { DiagnosticTestsService } from './diagnostic-tests.service';
import {
  CreateOrderDto,
  ListOrdersQueryDto,
  OrderSort,
  RecordResultDto,
  ResultsQueryDto,
} from './dto/diagnostics.dto';
import {
  DiagnosticOrderResponse,
  OrderItemResponse,
  ResultPointResponse,
} from './dto/diagnostics.response';
import { flagOf, numericValueOf } from './result-flag';
import {
  DiagnosticOrder,
  OrderItem,
  OrderStatus,
  TestResult,
} from './schemas/diagnostic-order.schema';

export type DiagnosticOrderLean = DiagnosticOrder & { _id: Types.ObjectId };

const SORTS: Record<OrderSort, Record<string, 1 | -1>> = {
  newest: { createdAt: -1, _id: -1 },
  oldest: { createdAt: 1, _id: 1 },
  // 'urgent' sorts after 'routine', so descending puts urgent orders first.
  urgent_first: { priority: -1, createdAt: 1, _id: 1 },
};

const isCritical = (flag: string | null) =>
  flag === 'critical_low' || flag === 'critical_high';

/**
 * Lab and imaging orders. A doctor orders tests during a visit they wrote; the
 * ordering doctor, lab staff or an admin enters the results; the patient sees them
 * (and the result files) once every test of the order has a result, and is told they
 * are ready. When someone other than the ordering doctor enters a critical value, or
 * completes an urgent order, the doctor is alerted. Reading follows the clinical rule
 * (the patient, treating doctors, admins) plus lab staff, who see orders and nothing
 * else clinical; the front desk never sees orders or results.
 */
@Injectable()
export class DiagnosticOrdersService {
  private readonly zone: string;

  constructor(
    @InjectModel(DiagnosticOrder.name)
    private readonly orders: Model<DiagnosticOrder>,
    private readonly tests: DiagnosticTestsService,
    private readonly visits: MedicalVisitsService,
    private readonly files: MedicalFilesService,
    private readonly access: ClinicalAccessService,
    private readonly patients: PatientsService,
    private readonly doctors: DoctorsService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly users: UsersService,
    config: ConfigService<Env, true>,
  ) {
    this.zone = config.get('APP_TIMEZONE', { infer: true });
  }

  async create(
    actor: Actor,
    dto: CreateOrderDto,
  ): Promise<DiagnosticOrderResponse> {
    const visit = await this.visits.getAuthored(actor, dto.visitId);
    const tests = await this.tests.getActiveByIds(dto.testIds);
    const created = (
      await this.orders.create({
        patient: visit.patient,
        doctor: visit.doctor,
        visit: visit._id,
        priority: dto.priority ?? 'routine',
        clinicalNotes: dto.clinicalNotes ?? null,
        items: tests.map((t) => ({
          test: t._id,
          name: t.name,
          type: t.type,
          unit: t.unit ?? null,
          referenceLow: t.referenceLow ?? null,
          referenceHigh: t.referenceHigh ?? null,
          referenceText: t.referenceText ?? null,
          criticalLow: t.criticalLow ?? null,
          criticalHigh: t.criticalHigh ?? null,
          result: null,
        })),
      })
    ).toObject<DiagnosticOrderLean>();
    await this.audit.record(actor, {
      action: 'create',
      entity: 'diagnostic_order',
      entityId: created._id,
      patientId: created.patient,
      metadata: { tests: tests.map((t) => t.name) },
    });
    return this.toResponse(created, actor);
  }

  async list(
    actor: Actor,
    query: ListOrdersQueryDto,
  ): Promise<Paginated<DiagnosticOrderResponse>> {
    const lab = actor.role === Role.Lab;
    if (!lab) assertClinicalRole(actor);
    const filter: FilterQuery<DiagnosticOrder> = {};
    if (query.visitId && lab) {
      const visit = new Types.ObjectId(query.visitId);
      if (!(await this.visits.isActive(visit)))
        throw new NotFoundException('Visit not found');
      filter.visit = visit;
    } else if (query.visitId) {
      const visit = await this.visits.getReadable(actor, query.visitId);
      filter.visit = visit._id;
    } else if (lab) {
      if (query.patientId) filter.patient = new Types.ObjectId(query.patientId);
    } else if (actor.role === Role.Patient) {
      if (query.patientId && query.patientId !== actor.patientId)
        throw new NotFoundException('Patient not found');
      filter.patient = new Types.ObjectId(actor.patientId);
    } else if (query.patientId) {
      await this.access.assertCanReadPatient(actor, query.patientId);
      filter.patient = new Types.ObjectId(query.patientId);
    } else if (actor.role === Role.Doctor) {
      filter.doctor = new Types.ObjectId(actor.doctorId);
    }
    if (query.status?.length) filter.status = { $in: query.status };
    else if (query.open)
      filter.status = { $in: [OrderStatus.Ordered, OrderStatus.InProgress] };
    if (query.priority) filter.priority = query.priority;
    if (query.testId) filter['items.test'] = new Types.ObjectId(query.testId);
    if (query.from || query.to)
      filter.createdAt = dateRange(query.from, query.to, this.zone);
    if (!filter.visit)
      // Orders of a visit in the trash are hidden with it.
      filter.visit = {
        $nin: await this.visits.deletedVisitIds(
          filter.patient as Types.ObjectId | undefined,
        ),
      };
    const [rows, total] = await Promise.all([
      this.orders
        .find(filter)
        .sort(SORTS[query.sort])
        .skip(skipFor(query.page, query.limit))
        .limit(query.limit)
        .lean<DiagnosticOrderLean[]>(),
      this.orders.countDocuments(filter),
    ]);
    await this.audit.record(actor, {
      action: 'list',
      entity: 'diagnostic_order',
      patientId: filter.patient as Types.ObjectId | undefined,
    });
    return buildPage(
      await this.toResponses(rows, actor),
      total,
      query.page,
      query.limit,
    );
  }

  async get(actor: Actor, id: string): Promise<DiagnosticOrderResponse> {
    const order = await this.getReadable(actor, id);
    await this.audit.record(actor, {
      action: 'read',
      entity: 'diagnostic_order',
      entityId: order._id,
      patientId: order.patient,
    });
    return this.toResponse(order, actor);
  }

  /**
   * Enters (or corrects) the result of one test. When every test has a result the
   * order is complete and the patient is told, once.
   */
  async recordResult(
    actor: Actor,
    orderId: string,
    itemId: string,
    dto: RecordResultDto,
  ): Promise<DiagnosticOrderResponse> {
    const order = await this.getEditable(actor, orderId, 'result');
    const index = order.items.findIndex((i) => i._id.toString() === itemId);
    if (index < 0) throw new NotFoundException('Test not found in this order');
    const item = order.items[index];
    if (!dto.value && !dto.report)
      throw new BadRequestException('Give a value or a report');
    const files = await this.checkFiles(order, dto.fileIds ?? []);
    const value = dto.value ?? (item.type === 'imaging' ? 'See report' : '');
    const numericValue = numericValueOf(value);
    const result: TestResult = {
      value,
      numericValue,
      flag: flagOf(numericValue, item, dto.abnormal),
      comment: dto.comment ?? null,
      report: dto.report ?? null,
      files,
      resultedAt: new Date(),
      resultedBy: new Types.ObjectId(actor.id),
    };
    // The result and the order's step in one write: in progress from the first result
    // (a completed order being corrected stays completed).
    const correcting = order.status === OrderStatus.Completed;
    const withResult = await this.orders
      .findOneAndUpdate(
        {
          _id: order._id,
          status: correcting
            ? OrderStatus.Completed
            : { $in: [OrderStatus.Ordered, OrderStatus.InProgress] },
          // Items never move, so the index is stable; the id check guards it anyway.
          [`items.${index}._id`]: item._id,
        },
        {
          $set: {
            [`items.${index}.result`]: result,
            ...(correcting ? {} : { status: OrderStatus.InProgress }),
          },
        },
        { new: true },
      )
      .lean<DiagnosticOrderLean>();
    if (!withResult)
      throw new ConflictException('The order changed; reload and try again');
    let updated = withResult;
    let completedNow = false;
    // Whoever enters the last missing result completes the order. Only in progress →
    // completed: a slower request can't take a completed order back.
    if (!correcting && withResult.items.every((i) => i.result)) {
      const completed = await this.orders
        .findOneAndUpdate(
          { _id: order._id, status: OrderStatus.InProgress },
          {
            $set: { status: OrderStatus.Completed, completedAt: new Date() },
          },
          { new: true },
        )
        .lean<DiagnosticOrderLean>();
      completedNow = completed !== null;
      updated =
        completed ??
        (await this.orders.findById(order._id).lean<DiagnosticOrderLean>()) ??
        withResult;
    }
    // Result files stay hidden from the patient until the order is complete.
    if (updated.status === OrderStatus.Completed)
      await this.files.releaseOrder(order._id);
    else if (files.length) {
      await this.files.holdForOrder(files, order._id);
      // A concurrent request may have completed the order in the meantime.
      if (
        await this.orders.exists({
          _id: order._id,
          status: OrderStatus.Completed,
        })
      )
        await this.files.releaseOrder(order._id);
    }
    await this.audit.record(actor, {
      action: 'result',
      entity: 'diagnostic_order',
      entityId: order._id,
      patientId: order.patient,
      metadata: {
        test: item.name,
        flag: result.flag,
        correction: !!item.result,
      },
    });
    if (updated.status === OrderStatus.Completed)
      await this.notifyOnce(updated);
    // The ordering doctor is alerted about what someone else entered.
    const byOrderingDoctor =
      actor.role === Role.Doctor && actor.doctorId === order.doctor.toString();
    if (!byOrderingDoctor) {
      const ref = {
        id: order._id,
        doctor: order.doctor,
        createdAt: order.createdAt,
      };
      if (isCritical(result.flag)) await this.notifications.criticalResult(ref);
      if (completedNow && order.priority === 'urgent')
        await this.notifications.urgentResultsReady(ref);
    }
    return this.toResponse(updated, actor);
  }

  /**
   * Uploads a scan or lab sheet to the order's visit (the ordering doctor, lab staff
   * or an admin), to attach to a result with `fileIds`. The patient sees it once the
   * order is complete.
   */
  async uploadFile(
    actor: Actor,
    orderId: string,
    file: Express.Multer.File | undefined,
    description: string | null,
  ): Promise<MedicalFileResponse> {
    const order = await this.getEditable(actor, orderId, 'result');
    const uploaded = await this.files.uploadForOrder(
      actor,
      {
        _id: order._id,
        patient: order.patient,
        visit: order.visit,
        complete: order.status === OrderStatus.Completed,
      },
      file,
      description,
    );
    return uploaded;
  }

  async cancel(
    actor: Actor,
    id: string,
    reason: string,
  ): Promise<DiagnosticOrderResponse> {
    const order = await this.getEditable(actor, id, 'cancel');
    if (order.status === OrderStatus.Cancelled)
      throw new ConflictException('The order is already cancelled');
    // Results already entered stay part of the record: finish the order instead,
    // entering "Not performed" (with a comment) for a test that can't be done.
    if (order.status !== OrderStatus.Ordered)
      throw new ConflictException(
        'Results are already in for this order; enter "Not performed" for the tests that will not be done',
      );
    const updated = await this.orders
      .findOneAndUpdate(
        { _id: order._id, status: OrderStatus.Ordered },
        {
          $set: {
            status: OrderStatus.Cancelled,
            cancelledAt: new Date(),
            cancelReason: reason,
          },
        },
        { new: true },
      )
      .lean<DiagnosticOrderLean>();
    if (!updated)
      throw new ConflictException('The order changed; reload and try again');
    // Files uploaded for it are ordinary visit files now.
    await this.files.releaseOrder(updated._id);
    await this.audit.record(actor, {
      action: 'cancel',
      entity: 'diagnostic_order',
      entityId: updated._id,
      patientId: updated.patient,
      metadata: { reason },
    });
    return this.toResponse(updated, actor);
  }

  /**
   * A patient's results over time, newest first (clinical read rule). Patients see
   * the results of completed orders only.
   */
  async results(
    actor: Actor,
    patientId: string,
    query: ResultsQueryDto,
  ): Promise<Paginated<ResultPointResponse>> {
    await this.access.assertCanReadPatient(actor, patientId);
    const filter: FilterQuery<DiagnosticOrder> = {
      patient: new Types.ObjectId(patientId),
      status:
        actor.role === Role.Patient
          ? OrderStatus.Completed
          : { $in: [OrderStatus.InProgress, OrderStatus.Completed] },
      visit: {
        $nin: await this.visits.deletedVisitIds(new Types.ObjectId(patientId)),
      },
    };
    const testId = query.testId?.toLowerCase();
    if (testId) filter['items.test'] = new Types.ObjectId(testId);
    const range =
      query.from || query.to
        ? dateRange(query.from, query.to, this.zone)
        : null;
    // Filtered in the query too, so the cap below applies to matching orders only.
    if (range) filter['items.result.resultedAt'] = range;
    const orders = await this.orders
      .find(filter)
      .sort({ createdAt: -1 })
      .limit(2000)
      .lean<DiagnosticOrderLean[]>();
    const doctors = await this.doctors.summaries(orders.map((o) => o.doctor));
    const points: ResultPointResponse[] = orders
      .flatMap((o) =>
        o.items
          .filter(
            (i) =>
              i.result &&
              (!testId || i.test.toString() === testId) &&
              (!range?.$gte || i.result.resultedAt >= range.$gte) &&
              (!range?.$lt || i.result.resultedAt < range.$lt),
          )
          .map((i) => ({
            orderId: o._id.toString(),
            testId: i.test.toString(),
            name: i.name,
            value: i.result!.value,
            numericValue: i.result!.numericValue ?? null,
            unit: i.unit ?? null,
            flag: i.result!.flag ?? null,
            referenceRange: rangeText(i),
            referenceLow: i.referenceLow ?? null,
            referenceHigh: i.referenceHigh ?? null,
            criticalLow: i.criticalLow ?? null,
            criticalHigh: i.criticalHigh ?? null,
            doctor: doctors.get(o.doctor.toString()) ?? {
              id: o.doctor.toString(),
              name: 'Unknown',
              specialization: '',
            },
            resultedAt: i.result!.resultedAt,
          })),
      )
      .sort((a, b) => b.resultedAt.getTime() - a.resultedAt.getTime());
    await this.audit.record(actor, {
      action: 'read',
      entity: 'patient_history',
      patientId,
      metadata: { results: query.testId ?? 'all' },
    });
    const start = skipFor(query.page, query.limit);
    return buildPage(
      points.slice(start, start + query.limit),
      points.length,
      query.page,
      query.limit,
    );
  }

  // ── Used by patient history, export and billing ───────────────────────────

  /** Orders of these visits (not cancelled), for the history page and the export. */
  async forVisits(
    visitIds: Types.ObjectId[],
    viewer: Actor,
  ): Promise<DiagnosticOrderResponse[]> {
    if (!visitIds.length) return [];
    const rows = await this.orders
      .find({
        visit: { $in: visitIds },
        status: { $ne: OrderStatus.Cancelled },
      })
      .sort({ createdAt: 1 })
      .lean<DiagnosticOrderLean[]>();
    return this.toResponses(rows, viewer);
  }

  /**
   * What billing needs from an order of this patient: its doctor and the price-list
   * items of its tests. No results.
   */
  async forBilling(
    orderId: string,
    patientId: string,
  ): Promise<{
    order: DiagnosticOrderLean;
    serviceIds: string[];
    unpriced: string[];
  }> {
    const order = isValidObjectId(orderId)
      ? await this.orders
          .findOne({ _id: orderId, patient: new Types.ObjectId(patientId) })
          .select('patient doctor visit status items.test items.name')
          .lean<DiagnosticOrderLean>()
      : null;
    // Orders of a visit in the trash are hidden with it.
    if (!order || !(await this.visits.isActive(order.visit)))
      throw new NotFoundException('Order not found');
    if (order.status === OrderStatus.Cancelled)
      throw new ConflictException('A cancelled order cannot be billed');
    const tests = await this.tests.findByIds(order.items.map((i) => i.test));
    const priced = new Map(
      tests
        .filter((t) => t.billingService)
        .map((t) => [t._id.toString(), t.billingService!.toString()]),
    );
    return {
      order,
      serviceIds: order.items.flatMap((i) =>
        priced.has(i.test.toString()) ? [priced.get(i.test.toString())!] : [],
      ),
      unpriced: order.items
        .filter((i) => !priced.has(i.test.toString()))
        .map((i) => i.name),
    };
  }

  /**
   * For the front desk: a patient's orders that can be billed (not cancelled, on a
   * visit that isn't trashed), newest first — test names and price-list links only,
   * never results or clinical notes.
   */
  async billableSummaries(patientId: string): Promise<
    Array<{
      id: Types.ObjectId;
      doctor: Types.ObjectId;
      orderedAt: Date;
      status: OrderStatus;
      tests: Array<{ name: string; serviceId: string | null }>;
    }>
  > {
    const patient = new Types.ObjectId(patientId);
    const orders = await this.orders
      .find({
        patient,
        status: { $ne: OrderStatus.Cancelled },
        visit: { $nin: await this.visits.deletedVisitIds(patient) },
      })
      .select('doctor status createdAt items.test items.name')
      .sort({ createdAt: -1 })
      .limit(100)
      .lean<DiagnosticOrderLean[]>();
    const tests = await this.tests.findByIds([
      ...new Map(
        orders.flatMap((o) => o.items.map((i) => [i.test.toString(), i.test])),
      ).values(),
    ]);
    const priced = new Map(
      tests.map((t) => [
        t._id.toString(),
        t.billingService?.toString() ?? null,
      ]),
    );
    return orders.map((o) => ({
      id: o._id,
      doctor: o.doctor,
      orderedAt: o.createdAt,
      status: o.status,
      tests: o.items.map((i) => ({
        name: i.name,
        serviceId: priced.get(i.test.toString()) ?? null,
      })),
    }));
  }

  /** Permanently removes the orders of a visit that is being purged. */
  async purgeByVisit(
    actor: Actor,
    visit: { _id: Types.ObjectId },
  ): Promise<void> {
    const orders = await this.orders
      .find({ visit: visit._id })
      .select('_id patient')
      .lean<Array<{ _id: Types.ObjectId; patient: Types.ObjectId }>>();
    if (!orders.length) return;
    await this.orders.deleteMany({ visit: visit._id });
    for (const order of orders)
      await this.audit.record(actor, {
        action: 'purge',
        entity: 'diagnostic_order',
        entityId: order._id,
        patientId: order.patient,
        metadata: { withVisit: visit._id.toString() },
      });
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  /**
   * Readable: the ordering doctor and lab staff always; otherwise the clinical rule.
   * Else 404.
   */
  private async getReadable(
    actor: Actor,
    id: string,
  ): Promise<DiagnosticOrderLean> {
    if (actor.role !== Role.Lab) assertClinicalRole(actor);
    const order = isValidObjectId(id)
      ? await this.orders.findById(id).lean<DiagnosticOrderLean>()
      : null;
    if (!order || !(await this.visits.isActive(order.visit)))
      throw new NotFoundException('Order not found');
    if (actor.role === Role.Lab) return order;
    const isOrderingDoctor =
      actor.role === Role.Doctor && order.doctor.toString() === actor.doctorId;
    if (
      !isOrderingDoctor &&
      !(await this.access.canReadPatient(actor, order.patient.toString()))
    )
      throw new NotFoundException('Order not found');
    return order;
  }

  /** Results: the ordering doctor, lab staff or an admin. Cancelling: the doctor or an admin. */
  private async getEditable(
    actor: Actor,
    id: string,
    action: 'result' | 'cancel',
  ): Promise<DiagnosticOrderLean> {
    const order = await this.getReadable(actor, id);
    const isOrderingDoctor =
      actor.role === Role.Doctor && order.doctor.toString() === actor.doctorId;
    const allowed =
      isOrderingDoctor ||
      actor.role === Role.Admin ||
      (action === 'result' && actor.role === Role.Lab);
    if (!allowed)
      throw new ForbiddenException(
        action === 'result'
          ? 'Only the doctor who ordered these tests or the lab can do this'
          : 'Only the doctor who ordered these tests can do this',
      );
    if (order.status === OrderStatus.Cancelled)
      throw new ConflictException('The order was cancelled');
    return order;
  }

  /** Files must already be uploaded to the order's visit. */
  private async checkFiles(
    order: DiagnosticOrderLean,
    fileIds: string[],
  ): Promise<Types.ObjectId[]> {
    if (!fileIds.length) return [];
    const onVisit = new Set(
      (await this.files.findByVisitIds([order.visit])).map((f) =>
        f._id.toString(),
      ),
    );
    if (!fileIds.every((id) => onVisit.has(id)))
      throw new BadRequestException(
        "Attach files uploaded to this order's visit",
      );
    return fileIds.map((id) => new Types.ObjectId(id));
  }

  private async notifyOnce(order: DiagnosticOrderLean): Promise<void> {
    const claimed = await this.orders.updateOne(
      { _id: order._id, resultsNotifiedAt: null },
      { $set: { resultsNotifiedAt: new Date() } },
    );
    if (claimed.modifiedCount === 1)
      await this.notifications.resultsReady({
        id: order._id,
        patient: order.patient,
      });
  }

  async toResponse(
    order: DiagnosticOrderLean,
    viewer: Actor,
  ): Promise<DiagnosticOrderResponse> {
    return (await this.toResponses([order], viewer))[0];
  }

  /** Patients see results only once the whole order is complete. */
  async toResponses(
    rows: DiagnosticOrderLean[],
    viewer: Actor,
  ): Promise<DiagnosticOrderResponse[]> {
    const [patients, doctors, resulters] = await Promise.all([
      this.patients.summaries(rows.map((r) => r.patient)),
      this.doctors.summaries(rows.map((r) => r.doctor)),
      this.users.findByIds([
        ...new Map(
          rows.flatMap((o) =>
            o.items.flatMap((i) =>
              i.result
                ? [[i.result.resultedBy.toString(), i.result.resultedBy]]
                : [],
            ),
          ),
        ).values(),
      ] as Types.ObjectId[]),
    ]);
    const names = new Map(resulters.map((u) => [u._id.toString(), u.name]));
    return rows.map((o) => {
      const reveal =
        viewer.role !== Role.Patient || o.status === OrderStatus.Completed;
      return {
        id: o._id.toString(),
        patient: patients.get(o.patient.toString()) ?? {
          id: o.patient.toString(),
          name: 'Unknown',
          medicalRecordNumber: null,
        },
        doctor: doctors.get(o.doctor.toString()) ?? {
          id: o.doctor.toString(),
          name: 'Unknown',
          specialization: '',
        },
        visitId: o.visit.toString(),
        priority: o.priority,
        clinicalNotes: o.clinicalNotes ?? null,
        status: o.status,
        items: o.items.map((i) => itemResponse(i, reveal, names)),
        createdAt: o.createdAt,
        completedAt: o.completedAt ?? null,
        cancelledAt: o.cancelledAt ?? null,
        cancelReason: o.cancelReason ?? null,
      };
    });
  }
}

/** "70–99", "≤ 5", "≥ 12", or the test's text reference. */
export function rangeText(
  i: Pick<OrderItem, 'referenceLow' | 'referenceHigh' | 'referenceText'>,
): string | null {
  const low = i.referenceLow ?? null;
  const high = i.referenceHigh ?? null;
  if (low !== null && high !== null) return `${low}–${high}`;
  if (high !== null) return `≤ ${high}`;
  if (low !== null) return `≥ ${low}`;
  return i.referenceText ?? null;
}

function itemResponse(
  i: OrderItem,
  reveal: boolean,
  names: Map<string, string>,
): OrderItemResponse {
  return {
    id: i._id.toString(),
    testId: i.test.toString(),
    name: i.name,
    type: i.type,
    unit: i.unit ?? null,
    referenceRange: rangeText(i),
    referenceLow: i.referenceLow ?? null,
    referenceHigh: i.referenceHigh ?? null,
    criticalLow: i.criticalLow ?? null,
    criticalHigh: i.criticalHigh ?? null,
    result:
      reveal && i.result
        ? {
            value: i.result.value,
            numericValue: i.result.numericValue ?? null,
            flag: i.result.flag ?? null,
            comment: i.result.comment ?? null,
            report: i.result.report ?? null,
            fileIds: (i.result.files ?? []).map((f) => f.toString()),
            resultedAt: i.result.resultedAt,
            resultedBy: {
              id: i.result.resultedBy.toString(),
              name: names.get(i.result.resultedBy.toString()) ?? 'Unknown',
            },
          }
        : null,
  };
}

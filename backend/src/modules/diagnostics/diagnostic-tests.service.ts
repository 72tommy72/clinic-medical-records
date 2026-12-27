import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model, mongo, Types } from 'mongoose';
import { isValidObjectId } from '../../common/mongo/object-id';
import type { Actor } from '../../common/types/authenticated-user';
import { AuditService } from '../audit/audit.service';
import {
  CreateDiagnosticTestDto,
  ListDiagnosticTestsQueryDto,
  UpdateDiagnosticTestDto,
} from './dto/diagnostics.dto';
import { DiagnosticTestResponse } from './dto/diagnostics.response';
import { DiagnosticTest } from './schemas/diagnostic-test.schema';
import { BillingService } from '../billing/schemas/billing-service.schema';

export type DiagnosticTestLean = DiagnosticTest & { _id: Types.ObjectId };

const isDuplicateKey = (error: unknown) =>
  error instanceof mongo.MongoServerError && error.code === 11000;

/** The tests doctors can order. Admins keep the list; tests are retired, not deleted. */
@Injectable()
export class DiagnosticTestsService {
  constructor(
    @InjectModel(DiagnosticTest.name)
    private readonly tests: Model<DiagnosticTest>,
    @InjectModel(BillingService.name)
    private readonly prices: Model<BillingService>,
    private readonly audit: AuditService,
  ) {}

  async list(
    query: ListDiagnosticTestsQueryDto,
    canSeeInactive: boolean,
  ): Promise<DiagnosticTestResponse[]> {
    const filter: FilterQuery<DiagnosticTest> = {};
    if (!(canSeeInactive && query.includeInactive)) filter.active = true;
    if (query.type) filter.type = query.type;
    const rows = await this.tests
      .find(filter)
      .sort({ type: 1, name: 1 })
      .limit(1000)
      .lean<DiagnosticTestLean[]>();
    return rows.map((t) => this.toResponse(t));
  }

  async create(
    actor: Actor,
    dto: CreateDiagnosticTestDto,
  ): Promise<DiagnosticTestResponse> {
    const { billingServiceId, ...rest } = dto;
    this.assertRanges(dto);
    const billingService = await this.priceItem(billingServiceId);
    try {
      const created = (
        await this.tests.create({
          ...rest,
          nameKey: dto.name.toLowerCase(),
          billingService,
        })
      ).toObject<DiagnosticTestLean>();
      await this.audit.record(actor, {
        action: 'create',
        entity: 'diagnostic_test',
        entityId: created._id,
        metadata: { name: created.name },
      });
      return this.toResponse(created);
    } catch (error) {
      if (isDuplicateKey(error))
        throw new ConflictException('A test with this name already exists');
      throw error;
    }
  }

  async update(
    actor: Actor,
    id: string,
    dto: UpdateDiagnosticTestDto,
  ): Promise<DiagnosticTestResponse> {
    const current = isValidObjectId(id)
      ? await this.tests.findById(id).lean<DiagnosticTestLean>()
      : null;
    if (!current) throw new NotFoundException('Test not found');
    this.assertRanges({ ...current, ...dto });
    const { billingServiceId, ...rest } = dto;
    const $set: Record<string, unknown> = { ...rest };
    if (dto.name) $set.nameKey = dto.name.toLowerCase();
    if (billingServiceId !== undefined)
      $set.billingService = await this.priceItem(billingServiceId);
    let updated: DiagnosticTestLean | null;
    try {
      updated = await this.tests
        .findByIdAndUpdate(id, { $set }, { new: true, runValidators: true })
        .lean<DiagnosticTestLean>();
    } catch (error) {
      if (isDuplicateKey(error))
        throw new ConflictException('A test with this name already exists');
      throw error;
    }
    await this.audit.record(actor, {
      action: 'update',
      entity: 'diagnostic_test',
      entityId: current._id,
      metadata: { fields: Object.keys(dto) },
    });
    return this.toResponse(updated!);
  }

  /** Active tests by id, all of them or a 400. */
  async getActiveByIds(ids: string[]): Promise<DiagnosticTestLean[]> {
    const rows = await this.tests
      .find({
        _id: { $in: ids.map((i) => new Types.ObjectId(i)) },
        active: true,
      })
      .lean<DiagnosticTestLean[]>();
    if (rows.length !== new Set(ids).size)
      throw new BadRequestException('Unknown or retired test');
    const byId = new Map(rows.map((t) => [t._id.toString(), t]));
    return ids.map((i) => byId.get(i)!);
  }

  findByIds(ids: Types.ObjectId[]): Promise<DiagnosticTestLean[]> {
    return this.tests.find({ _id: { $in: ids } }).lean<DiagnosticTestLean[]>();
  }

  /** An active price-list item (or none: null / not given). */
  private async priceItem(
    id: string | null | undefined,
  ): Promise<Types.ObjectId | null> {
    if (!id) return null;
    const exists = await this.prices.exists({
      _id: new Types.ObjectId(id),
      active: true,
    });
    if (!exists)
      throw new BadRequestException(
        `Unknown or inactive price-list item ${id}`,
      );
    return new Types.ObjectId(id);
  }

  private assertRanges(v: {
    referenceLow?: number | null;
    referenceHigh?: number | null;
    criticalLow?: number | null;
    criticalHigh?: number | null;
  }): void {
    const ordered = [
      v.criticalLow,
      v.referenceLow,
      v.referenceHigh,
      v.criticalHigh,
    ].filter((n): n is number => typeof n === 'number');
    for (let i = 1; i < ordered.length; i++)
      if (ordered[i] < ordered[i - 1])
        throw new BadRequestException(
          'Limits must be in order: critical low ≤ reference low ≤ reference high ≤ critical high',
        );
  }

  toResponse(t: DiagnosticTestLean): DiagnosticTestResponse {
    return {
      id: t._id.toString(),
      name: t.name,
      code: t.code ?? null,
      type: t.type,
      unit: t.unit ?? null,
      referenceLow: t.referenceLow ?? null,
      referenceHigh: t.referenceHigh ?? null,
      referenceText: t.referenceText ?? null,
      criticalLow: t.criticalLow ?? null,
      criticalHigh: t.criticalHigh ?? null,
      billingServiceId: t.billingService?.toString() ?? null,
      active: t.active,
    };
  }
}

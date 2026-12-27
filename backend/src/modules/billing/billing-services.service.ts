import { changedFields } from '../../common/utils/changed-fields';
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { escapeRegex } from '../../common/utils/escape.util';
import { FilterQuery, Model, mongo, Types } from 'mongoose';
import type { Env } from '../../config/env';
import { buildPage, Paginated, skipFor } from '../../common/dto/paginated';
import { isValidObjectId } from '../../common/mongo/object-id';
import type { Actor } from '../../common/types/authenticated-user';
import { AuditService } from '../audit/audit.service';
import {
  CreateBillingServiceDto,
  ListBillingServicesQueryDto,
  UpdateBillingServiceDto,
} from './dto/billing.dto';
import { BillingServiceResponse } from './dto/billing.response';
import { BillingService } from './schemas/billing-service.schema';

export type BillingServiceLean = BillingService & { _id: Types.ObjectId };

const isDuplicateKey = (error: unknown) =>
  error instanceof mongo.MongoServerError && error.code === 11000;

/** The clinic's price list. Admins edit it; the front desk bills from it. */
@Injectable()
export class BillingServicesService {
  private readonly currency: string;

  constructor(
    @InjectModel(BillingService.name)
    private readonly services: Model<BillingService>,
    private readonly audit: AuditService,
    config: ConfigService<Env, true>,
  ) {
    this.currency = config.get('CURRENCY', { infer: true });
  }

  async list(
    query: ListBillingServicesQueryDto,
  ): Promise<Paginated<BillingServiceResponse>> {
    const filter: FilterQuery<BillingService> = {};
    if (query.active !== undefined) filter.active = query.active;
    if (query.search)
      filter.nameKey = { $regex: escapeRegex(query.search.toLowerCase()) };
    const [rows, total] = await Promise.all([
      this.services
        .find(filter)
        .sort({ name: 1, _id: 1 })
        .skip(skipFor(query.page, query.limit))
        .limit(query.limit)
        .lean<BillingServiceLean[]>(),
      this.services.countDocuments(filter),
    ]);
    return buildPage(
      rows.map((r) => this.toResponse(r)),
      total,
      query.page,
      query.limit,
    );
  }

  async create(
    actor: Actor,
    dto: CreateBillingServiceDto,
  ): Promise<BillingServiceResponse> {
    try {
      const created = (
        await this.services.create({
          name: dto.name,
          nameKey: dto.name.toLowerCase(),
          price: dto.price,
          taxable: dto.taxable ?? false,
        })
      ).toObject<BillingServiceLean>();
      await this.audit.record(actor, {
        action: 'create',
        entity: 'billing_service',
        entityId: created._id,
        metadata: { name: created.name, price: created.price },
      });
      return this.toResponse(created);
    } catch (error) {
      if (isDuplicateKey(error))
        throw new ConflictException('A service with this name already exists');
      throw error;
    }
  }

  async update(
    actor: Actor,
    id: string,
    dto: UpdateBillingServiceDto,
  ): Promise<BillingServiceResponse> {
    const $set: Partial<BillingService> = { ...dto };
    if (dto.name) $set.nameKey = dto.name.toLowerCase();
    let updated: BillingServiceLean | null;
    try {
      updated = isValidObjectId(id)
        ? await this.services
            .findByIdAndUpdate(id, { $set }, { new: true, runValidators: true })
            .lean<BillingServiceLean>()
        : null;
    } catch (error) {
      if (isDuplicateKey(error))
        throw new ConflictException('A service with this name already exists');
      throw error;
    }
    if (!updated) throw new NotFoundException('Service not found');
    await this.audit.record(actor, {
      action: 'update',
      entity: 'billing_service',
      entityId: updated._id,
      metadata: { fields: changedFields(dto) },
    });
    return this.toResponse(updated);
  }

  /** Active services by id, for billing. */
  findActiveByIds(ids: Types.ObjectId[]): Promise<BillingServiceLean[]> {
    return this.services
      .find({ _id: { $in: ids }, active: true })
      .lean<BillingServiceLean[]>();
  }

  private toResponse(s: BillingServiceLean): BillingServiceResponse {
    return {
      id: s._id.toString(),
      name: s.name,
      price: s.price,
      currency: this.currency,
      taxable: s.taxable ?? false,
      active: s.active,
    };
  }
}

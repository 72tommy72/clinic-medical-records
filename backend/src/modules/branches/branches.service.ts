import { changedFields } from '../../common/utils/changed-fields';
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
import { CreateBranchDto, UpdateBranchDto } from './dto/branch.dto';
import { BranchResponse, BranchSummary } from './dto/branch.response';
import { Branch } from './schemas/branch.schema';

export type BranchLean = Branch & { _id: Types.ObjectId };

const isDuplicateKey = (error: unknown) =>
  error instanceof mongo.MongoServerError && error.code === 11000;

/** The clinic's locations. Admins manage them; everyone can list the active ones. */
@Injectable()
export class BranchesService {
  constructor(
    @InjectModel(Branch.name) private readonly branches: Model<Branch>,
    private readonly audit: AuditService,
  ) {}

  async list(includeInactive = false): Promise<BranchResponse[]> {
    const filter: FilterQuery<Branch> = includeInactive ? {} : { active: true };
    const rows = await this.branches
      .find(filter)
      .sort({ name: 1, _id: 1 })
      .limit(200)
      .lean<BranchLean[]>();
    return rows.map((b) => this.toResponse(b));
  }

  async create(actor: Actor, dto: CreateBranchDto): Promise<BranchResponse> {
    try {
      const created = (
        await this.branches.create({
          ...dto,
          nameKey: dto.name.toLowerCase(),
        })
      ).toObject<BranchLean>();
      await this.audit.record(actor, {
        action: 'create',
        entity: 'branch',
        entityId: created._id,
        metadata: { name: created.name },
      });
      return this.toResponse(created);
    } catch (error) {
      if (isDuplicateKey(error))
        throw new ConflictException('A branch with this name already exists');
      throw error;
    }
  }

  async update(
    actor: Actor,
    id: string,
    dto: UpdateBranchDto,
  ): Promise<BranchResponse> {
    const $set: Partial<Branch> = { ...dto };
    if (dto.name) $set.nameKey = dto.name.toLowerCase();
    let updated: BranchLean | null;
    try {
      updated = isValidObjectId(id)
        ? await this.branches
            .findByIdAndUpdate(id, { $set }, { new: true, runValidators: true })
            .lean<BranchLean>()
        : null;
    } catch (error) {
      if (isDuplicateKey(error))
        throw new ConflictException('A branch with this name already exists');
      throw error;
    }
    if (!updated) throw new NotFoundException('Branch not found');
    await this.audit.record(actor, {
      action: 'update',
      entity: 'branch',
      entityId: updated._id,
      metadata: { fields: changedFields(dto) },
    });
    return this.toResponse(updated);
  }

  async getById(id: string): Promise<BranchLean> {
    const branch = isValidObjectId(id)
      ? await this.branches.findById(id).lean<BranchLean>()
      : null;
    if (!branch) throw new NotFoundException('Branch not found');
    return branch;
  }

  /**
   * The ids as ObjectIds, after checking each is an active branch. Used when doctors'
   * hours, invoices or staff accounts name a branch.
   */
  async assertActive(ids: string[]): Promise<Map<string, Types.ObjectId>> {
    const unique = [...new Set(ids)];
    if (!unique.length) return new Map();
    if (!unique.every(isValidObjectId))
      throw new BadRequestException('Unknown branch');
    const found = await this.branches
      .find({ _id: { $in: unique }, active: true })
      .select('_id')
      .lean<Array<{ _id: Types.ObjectId }>>();
    if (found.length !== unique.length)
      throw new BadRequestException('Unknown or inactive branch');
    return new Map(found.map((b) => [b._id.toString(), b._id]));
  }

  /** id → { id, name, address } for embedding in other resources. */
  async summaries(
    ids: Array<Types.ObjectId | null | undefined>,
  ): Promise<Map<string, BranchSummary>> {
    const unique = [
      ...new Map(
        ids.flatMap((i) => (i ? [[i.toString(), i] as const] : [])),
      ).values(),
    ];
    if (!unique.length) return new Map();
    const rows = await this.branches
      .find({ _id: { $in: unique } })
      .select('name address')
      .lean<BranchLean[]>();
    return new Map(
      rows.map((b) => [
        b._id.toString(),
        { id: b._id.toString(), name: b.name, address: b.address },
      ]),
    );
  }

  toResponse(b: BranchLean): BranchResponse {
    return {
      id: b._id.toString(),
      name: b.name,
      address: b.address,
      phone: b.phone ?? null,
      mapUrl: b.mapUrl ?? null,
      active: b.active,
    };
  }
}

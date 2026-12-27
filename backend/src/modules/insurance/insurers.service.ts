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
import { PatientsService } from '../patients/patients.service';
import { CreateInsurerDto, UpdateInsurerDto } from './dto/insurance.dto';
import { InsurerResponse } from './dto/insurance.response';
import { Insurer } from './schemas/insurer.schema';

export type InsurerLean = Insurer & { _id: Types.ObjectId };

const isDuplicateKey = (error: unknown) =>
  error instanceof mongo.MongoServerError && error.code === 11000;

/** Insurance companies: admins keep the list, the front desk picks from it. */
@Injectable()
export class InsurersService {
  constructor(
    @InjectModel(Insurer.name) private readonly insurers: Model<Insurer>,
    private readonly patients: PatientsService,
    private readonly audit: AuditService,
  ) {}

  async list(includeInactive: boolean): Promise<InsurerResponse[]> {
    const filter: FilterQuery<Insurer> = includeInactive
      ? {}
      : { active: true };
    const rows = await this.insurers
      .find(filter)
      .sort({ name: 1, _id: 1 })
      .limit(500)
      .lean<InsurerLean[]>();
    return rows.map((r) => this.toResponse(r));
  }

  async create(actor: Actor, dto: CreateInsurerDto): Promise<InsurerResponse> {
    try {
      const created = (
        await this.insurers.create({ ...dto, nameKey: dto.name.toLowerCase() })
      ).toObject<InsurerLean>();
      await this.audit.record(actor, {
        action: 'create',
        entity: 'insurer',
        entityId: created._id,
        metadata: { name: created.name },
      });
      return this.toResponse(created);
    } catch (error) {
      if (isDuplicateKey(error))
        throw new ConflictException('An insurer with this name already exists');
      throw error;
    }
  }

  async update(
    actor: Actor,
    id: string,
    dto: UpdateInsurerDto,
  ): Promise<InsurerResponse> {
    const $set: Partial<Insurer> = { ...dto };
    if (dto.name) $set.nameKey = dto.name.toLowerCase();
    let updated: InsurerLean | null;
    try {
      updated = isValidObjectId(id)
        ? await this.insurers
            .findByIdAndUpdate(id, { $set }, { new: true, runValidators: true })
            .lean<InsurerLean>()
        : null;
    } catch (error) {
      if (isDuplicateKey(error))
        throw new ConflictException('An insurer with this name already exists');
      throw error;
    }
    if (!updated) throw new NotFoundException('Insurer not found');
    // Patients' cards show the insurer's name.
    if (dto.name) await this.patients.renameInsurer(updated._id, updated.name);
    await this.audit.record(actor, {
      action: 'update',
      entity: 'insurer',
      entityId: updated._id,
      metadata: { fields: changedFields(dto) },
    });
    return this.toResponse(updated);
  }

  async getActive(id: string): Promise<InsurerLean> {
    const insurer = isValidObjectId(id)
      ? await this.insurers.findById(id).lean<InsurerLean>()
      : null;
    if (!insurer) throw new NotFoundException('Insurer not found');
    if (!insurer.active)
      throw new BadRequestException('This insurer is no longer accepted');
    return insurer;
  }

  findById(id: Types.ObjectId): Promise<InsurerLean | null> {
    return this.insurers.findById(id).lean<InsurerLean>();
  }

  toResponse(r: InsurerLean): InsurerResponse {
    return {
      id: r._id.toString(),
      name: r.name,
      defaultCoveragePercent: r.defaultCoveragePercent,
      phone: r.phone ?? null,
      email: r.email ?? null,
      notes: r.notes ?? null,
      active: r.active,
      insuredPatients: null,
      openClaims: null,
      claimsDue: null,
    };
  }
}

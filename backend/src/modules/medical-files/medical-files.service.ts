import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { basename } from 'path';
import { FilterQuery, Model, Types } from 'mongoose';
import type { Env } from '../../config/env';
import { Role } from '../../common/constants/role.enum';
import { buildPage, Paginated, skipFor } from '../../common/dto/paginated';
import { isValidObjectId } from '../../common/mongo/object-id';
import {
  DeletionInfo,
  NOT_DELETED,
  deletedBefore,
  withDeletionInfo,
} from '../../common/mongo/soft-delete';
import type { Actor } from '../../common/types/authenticated-user';
import { detectFileType } from '../../common/utils/file-signature.util';
import { FileStorage } from '../../infrastructure/storage/file-storage';
import {
  assertClinicalRole,
  ClinicalAccessService,
} from '../appointments/clinical-access.service';
import { AuditService } from '../audit/audit.service';
import {
  MedicalVisitsService,
  type VisitLean,
} from '../medical-visits/medical-visits.service';
import { PatientsService } from '../patients/patients.service';
import { UsersService } from '../users/users.service';
import {
  ListMedicalFilesQueryDto,
  UploadMedicalFileDto,
} from './dto/medical-file.dto';
import {
  DownloadUrlResponse,
  MedicalFileResponse,
} from './dto/medical-file.response';
import { MedicalFile } from './schemas/medical-file.schema';

export type MedicalFileLean = MedicalFile & { _id: Types.ObjectId };

function cleanFileName(name: string | undefined, extension: string): string {
  const base = basename(name ?? '')
    .replace(/\p{Cc}/gu, '')
    .trim()
    .slice(0, 200);
  return base || `file.${extension}`;
}

@Injectable()
export class MedicalFilesService {
  private readonly logger = new Logger(MedicalFilesService.name);
  private readonly urlTtlSeconds: number;

  constructor(
    @InjectModel(MedicalFile.name) private readonly files: Model<MedicalFile>,
    private readonly storage: FileStorage,
    private readonly visits: MedicalVisitsService,
    private readonly access: ClinicalAccessService,
    private readonly patients: PatientsService,
    private readonly users: UsersService,
    private readonly audit: AuditService,
    config: ConfigService<Env, true>,
  ) {
    this.urlTtlSeconds = config.get('FILE_URL_TTL_SECONDS', { infer: true });
  }

  /**
   * The visit's doctor (or an admin) attaches a PDF or image to a visit. Access is
   * checked and the content sniffed before anything is uploaded; if saving the
   * record fails, the uploaded object is removed again.
   */
  async upload(
    actor: Actor,
    dto: UploadMedicalFileDto,
    file: Express.Multer.File | undefined,
  ): Promise<MedicalFileResponse> {
    if (!file?.buffer?.length)
      throw new BadRequestException('A non-empty "file" part is required');
    const visit =
      actor.role === Role.Admin
        ? await this.visits.getReadable(actor, dto.visitId)
        : await this.visits.getAuthored(actor, dto.visitId);
    return this.store(
      actor,
      { patient: visit.patient, visit: visit._id },
      file,
      dto.description ?? null,
      null,
    );
  }

  /**
   * A scan or lab sheet for an order (the caller's access to the order is checked by
   * the diagnostics module). Until the order is complete the patient doesn't see it.
   */
  async uploadForOrder(
    actor: Actor,
    order: {
      _id: Types.ObjectId;
      patient: Types.ObjectId;
      visit: Types.ObjectId;
      complete: boolean;
    },
    file: Express.Multer.File | undefined,
    description: string | null,
  ): Promise<MedicalFileResponse> {
    if (!file?.buffer?.length)
      throw new BadRequestException('A non-empty "file" part is required');
    return this.store(
      actor,
      { patient: order.patient, visit: order.visit },
      file,
      description,
      order.complete ? null : order._id,
    );
  }

  /** Hides files from the patient until the order is complete. */
  async holdForOrder(
    fileIds: Types.ObjectId[],
    orderId: Types.ObjectId,
  ): Promise<void> {
    if (!fileIds.length) return;
    await this.files.updateMany(
      { _id: { $in: fileIds }, ...NOT_DELETED },
      { $set: { heldForOrder: orderId } },
    );
  }

  /** The order is complete (or cancelled): its files become visible to the patient. */
  async releaseOrder(orderId: Types.ObjectId): Promise<void> {
    await this.files.updateMany(
      { heldForOrder: orderId },
      { $set: { heldForOrder: null } },
    );
  }

  private async store(
    actor: Actor,
    target: { patient: Types.ObjectId; visit: Types.ObjectId },
    file: Express.Multer.File,
    description: string | null,
    heldForOrder: Types.ObjectId | null,
  ): Promise<MedicalFileResponse> {
    const detected = detectFileType(file.buffer);
    if (!detected) {
      throw new UnsupportedMediaTypeException(
        'Only PDF, JPEG, PNG and WebP files are accepted',
      );
    }

    const stored = await this.storage.upload({
      buffer: file.buffer,
      extension: detected.extension,
    });
    let created: MedicalFileLean;
    try {
      const doc = await this.files.create({
        patient: target.patient,
        visit: target.visit,
        uploadedBy: new Types.ObjectId(actor.id),
        kind: detected.kind,
        mimeType: detected.mimeType,
        originalName: cleanFileName(file.originalname, detected.extension),
        sizeBytes: file.size,
        description,
        storage: stored,
        heldForOrder,
      });
      created = doc.toObject<MedicalFileLean>();
    } catch (error) {
      await this.storage
        .delete(stored)
        .catch((cleanupError: unknown) =>
          this.logger.error(
            `Orphaned upload ${stored.publicId}`,
            cleanupError as Error,
          ),
        );
      throw error;
    }
    await this.audit.record(actor, {
      action: 'create',
      entity: 'medical_file',
      entityId: created._id,
      patientId: created.patient,
    });
    return this.toResponse(created);
  }

  async list(
    actor: Actor,
    query: ListMedicalFilesQueryDto,
  ): Promise<Paginated<MedicalFileResponse>> {
    assertClinicalRole(actor);
    const filter: FilterQuery<MedicalFile> = { ...NOT_DELETED };
    if (query.visitId) {
      const visit = await this.visits.getReadable(actor, query.visitId);
      filter.visit = visit._id;
    } else if (actor.role === Role.Patient) {
      if (query.patientId && query.patientId !== actor.patientId) {
        throw new NotFoundException('Patient not found');
      }
      filter.patient = new Types.ObjectId(actor.patientId);
    } else if (query.patientId) {
      await this.access.assertCanReadPatient(actor, query.patientId);
      filter.patient = new Types.ObjectId(query.patientId);
    } else if (actor.role === Role.Doctor) {
      filter.uploadedBy = new Types.ObjectId(actor.id);
    }
    // Result files of an order still in progress are hidden from the patient.
    if (actor.role === Role.Patient) filter.heldForOrder = null;
    if (!filter.visit) {
      // Files of a visit in the trash are hidden with it.
      filter.visit = {
        $nin: await this.visits.deletedVisitIds(
          filter.patient as Types.ObjectId | undefined,
        ),
      };
    }
    const [rows, total] = await Promise.all([
      this.files
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skipFor(query.page, query.limit))
        .limit(query.limit)
        .lean<MedicalFileLean[]>(),
      this.files.countDocuments(filter),
    ]);
    await this.audit.record(actor, {
      action: 'list',
      entity: 'medical_file',
      patientId: filter.patient as Types.ObjectId | undefined,
      metadata: query.visitId ? { visitId: query.visitId } : undefined,
    });
    return buildPage(
      await this.toResponses(rows),
      total,
      query.page,
      query.limit,
    );
  }

  async get(actor: Actor, id: string): Promise<MedicalFileResponse> {
    const file = await this.getReadable(actor, id);
    await this.audit.record(actor, {
      action: 'read',
      entity: 'medical_file',
      entityId: file._id,
      patientId: file.patient,
    });
    return this.toResponse(file);
  }

  async downloadUrl(actor: Actor, id: string): Promise<DownloadUrlResponse> {
    const file = await this.getReadable(actor, id);
    const url = await this.storage.getDownloadUrl(
      file.storage,
      this.urlTtlSeconds,
    );
    await this.audit.record(actor, {
      action: 'download',
      entity: 'medical_file',
      entityId: file._id,
      patientId: file.patient,
    });
    return url;
  }

  /** The uploader or an admin moves the file to the trash; the stored object is kept until purged. */
  async softDelete(actor: Actor, id: string): Promise<void> {
    const file = await this.getReadable(actor, id);
    if (actor.role !== Role.Admin && file.uploadedBy.toString() !== actor.id) {
      throw new ForbiddenException(
        'Only the uploader or an admin can delete this file',
      );
    }
    await this.files.updateOne(
      { _id: file._id },
      {
        $set: {
          deletedAt: new Date(),
          deletedBy: new Types.ObjectId(actor.id),
        },
      },
    );
    await this.audit.record(actor, {
      action: 'delete',
      entity: 'medical_file',
      entityId: file._id,
      patientId: file.patient,
    });
  }

  /** Files of these visits; for a patient, without result files still held back. */
  findByVisitIds(
    visitIds: Types.ObjectId[],
    options: { forPatient?: boolean } = {},
  ): Promise<MedicalFileLean[]> {
    return this.files
      .find({
        visit: { $in: visitIds },
        ...NOT_DELETED,
        ...(options.forPatient ? { heldForOrder: null } : {}),
      })
      .sort({ createdAt: 1 })
      .lean<MedicalFileLean[]>();
  }

  // ── Trash (admin) ──────────────────────────────────────────────────────────

  /** Ids of records in the trash since before `cutoff` (the retention job). */
  async idsDeletedBefore(
    cutoff: Date,
    limit: number,
  ): Promise<Types.ObjectId[]> {
    const rows = await this.files
      .find(deletedBefore(cutoff))
      .select('_id')
      .sort({ deletedAt: 1 })
      .limit(limit)
      .lean<Array<{ _id: Types.ObjectId }>>();
    return rows.map((r) => r._id);
  }

  async listDeleted(
    page: number,
    limit: number,
  ): Promise<Paginated<MedicalFileResponse & DeletionInfo>> {
    const filter = { deletedAt: { $ne: null } };
    const [rows, total] = await Promise.all([
      this.files
        .find(filter)
        .sort({ deletedAt: -1 })
        .skip(skipFor(page, limit))
        .limit(limit)
        .lean<MedicalFileLean[]>(),
      this.files.countDocuments(filter),
    ]);
    return buildPage(
      withDeletionInfo(await this.toResponses(rows), rows),
      total,
      page,
      limit,
    );
  }

  async restore(actor: Actor, id: string): Promise<MedicalFileResponse> {
    const file = isValidObjectId(id)
      ? await this.files
          .findOneAndUpdate(
            { _id: id, deletedAt: { $ne: null } },
            { $set: { deletedAt: null, deletedBy: null } },
            { new: true },
          )
          .lean<MedicalFileLean>()
      : null;
    if (!file) throw new NotFoundException('Deleted file not found');
    await this.audit.record(actor, {
      action: 'restore',
      entity: 'medical_file',
      entityId: file._id,
      patientId: file.patient,
    });
    return this.toResponse(file);
  }

  /** Permanently removes every file of a visit that is being purged, stored objects included. */
  async purgeByVisit(actor: Actor, visit: VisitLean): Promise<void> {
    const files = await this.files
      .find({ visit: visit._id })
      .lean<MedicalFileLean[]>();
    for (const file of files) {
      await this.storage.delete(file.storage);
      await this.files.deleteOne({ _id: file._id });
      await this.audit.record(actor, {
        action: 'purge',
        entity: 'medical_file',
        entityId: file._id,
        patientId: file.patient,
        metadata: { withVisit: visit._id.toString() },
      });
    }
  }

  /** Permanently removes the record and the stored object. */
  async purge(actor: Actor, id: string): Promise<void> {
    const file = isValidObjectId(id)
      ? await this.files
          .findOne({ _id: id, deletedAt: { $ne: null } })
          .lean<MedicalFileLean>()
      : null;
    if (!file) throw new NotFoundException('Deleted file not found');
    await this.storage.delete(file.storage);
    await this.files.deleteOne({ _id: file._id });
    await this.audit.record(actor, {
      action: 'purge',
      entity: 'medical_file',
      entityId: file._id,
      patientId: file.patient,
    });
  }

  // ── Mapping and rules ──────────────────────────────────────────────────────

  async toResponse(file: MedicalFileLean): Promise<MedicalFileResponse> {
    return (await this.toResponses([file]))[0];
  }

  async toResponses(rows: MedicalFileLean[]): Promise<MedicalFileResponse[]> {
    const [patients, uploaders] = await Promise.all([
      this.patients.summaries(rows.map((r) => r.patient)),
      this.users.findByIds(rows.map((r) => r.uploadedBy)),
    ]);
    const names = new Map(uploaders.map((u) => [u._id.toString(), u.name]));
    return rows.map((f) => ({
      id: f._id.toString(),
      visitId: f.visit.toString(),
      patient: patients.get(f.patient.toString()) ?? {
        id: f.patient.toString(),
        name: 'Unknown',
        medicalRecordNumber: null,
      },
      uploadedBy: {
        id: f.uploadedBy.toString(),
        name: names.get(f.uploadedBy.toString()) ?? 'Unknown',
      },
      kind: f.kind,
      mimeType: f.mimeType,
      originalName: f.originalName,
      sizeBytes: f.sizeBytes,
      description: f.description ?? null,
      heldForOrderId: f.heldForOrder?.toString() ?? null,
      createdAt: f.createdAt,
    }));
  }

  private async getReadable(
    actor: Actor,
    id: string,
  ): Promise<MedicalFileLean> {
    const file = isValidObjectId(id)
      ? await this.files
          .findOne({ _id: id, ...NOT_DELETED })
          .lean<MedicalFileLean>()
      : null;
    if (
      !file ||
      (actor.role === Role.Patient && file.heldForOrder) ||
      !(await this.visits.isActive(file.visit))
    )
      throw new NotFoundException('File not found');
    const isUploader = file.uploadedBy.toString() === actor.id;
    if (
      !isUploader &&
      !(await this.access.canReadPatient(actor, file.patient.toString()))
    ) {
      throw new NotFoundException('File not found');
    }
    return file;
  }
}

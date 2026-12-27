import { changedFields } from '../../common/utils/changed-fields';
import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { formatDate, formatTime, Lang, toLang } from '../../common/i18n/i18n';
import { FilterQuery, Model, Types } from 'mongoose';
import { DateTime } from 'luxon';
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
import {
  assertClinicalRole,
  ClinicalAccessService,
} from '../appointments/clinical-access.service';
import { AuditService } from '../audit/audit.service';
import { DoctorsService } from '../doctors/doctors.service';
import {
  MedicalVisitsService,
  type VisitLean,
} from '../medical-visits/medical-visits.service';
import { PatientsService } from '../patients/patients.service';
import { toDateOnly } from '../users/users.mapper';
import { UsersService } from '../users/users.service';
import {
  CreatePrescriptionDto,
  ListPrescriptionsQueryDto,
  UpdatePrescriptionDto,
} from './dto/prescription.dto';
import { PrescriptionResponse } from './dto/prescription.response';
import { randomBytes } from 'crypto';
import { prescriptionHash } from './prescription-hash';
import {
  renderPrescriptionHtml,
  type PrintedDocument,
} from './prescription-print.template';
import { Prescription } from './schemas/prescription.schema';
import { Counter } from '../billing/schemas/counter.schema';
import { ClinicSettingsService } from '../settings/clinic-settings.service';

export type PrescriptionLean = Prescription & { _id: Types.ObjectId };

/** When the visit happened: the paper is dated by this, not by when the row was written. */
function visitDate(visit: {
  startsAt?: Date | null;
  createdAt?: Date | null;
}): Date | undefined {
  return visit.startsAt ?? visit.createdAt ?? undefined;
}

@Injectable()
export class PrescriptionsService {
  constructor(
    @InjectModel(Prescription.name)
    private readonly prescriptions: Model<Prescription>,
    @InjectModel(Counter.name)
    private readonly counters: Model<Counter>,
    private readonly visits: MedicalVisitsService,
    private readonly access: ClinicalAccessService,
    private readonly doctors: DoctorsService,
    private readonly patients: PatientsService,
    private readonly users: UsersService,
    private readonly audit: AuditService,
    private readonly config: ConfigService<Env, true>,
    private readonly settings: ClinicSettingsService,
  ) {}

  /** Only the doctor who wrote the visit prescribes on it; patient and doctor come from the visit. */
  async create(
    actor: Actor,
    dto: CreatePrescriptionDto,
  ): Promise<PrescriptionResponse> {
    const visit = await this.visits.getAuthored(actor, dto.visitId);
    const doc = await this.prescriptions.create({
      visit: visit._id,
      patient: visit.patient,
      doctor: visit.doctor,
      medicationName: dto.medicationName,
      dosage: dto.dosage,
      duration: dto.duration,
      instructions: dto.instructions ?? null,
      dosageForm: dto.dosageForm ?? null,
      packSize: dto.packSize ?? null,
      refills: dto.refills ?? 0,
    });
    const [prescription] = await this.withNumbers([
      await this.stamp(doc.toObject<PrescriptionLean>()),
    ]);
    await this.audit.record(actor, {
      action: 'create',
      entity: 'prescription',
      entityId: prescription._id,
      patientId: prescription.patient,
    });
    return this.toResponse(prescription);
  }

  async list(
    actor: Actor,
    query: ListPrescriptionsQueryDto,
  ): Promise<Paginated<PrescriptionResponse>> {
    assertClinicalRole(actor);
    const filter: FilterQuery<Prescription> = { ...NOT_DELETED };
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
      filter.doctor = new Types.ObjectId(actor.doctorId);
    }
    if (!filter.visit) {
      // Prescriptions of a visit in the trash are hidden with it.
      filter.visit = {
        $nin: await this.visits.deletedVisitIds(
          filter.patient as Types.ObjectId | undefined,
        ),
      };
    }
    const [rows, total] = await Promise.all([
      this.prescriptions
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skipFor(query.page, query.limit))
        .limit(query.limit)
        .lean<PrescriptionLean[]>(),
      this.prescriptions.countDocuments(filter),
    ]);
    await this.audit.record(actor, {
      action: 'list',
      entity: 'prescription',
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

  async get(actor: Actor, id: string): Promise<PrescriptionResponse> {
    const prescription = await this.getReadable(actor, id);
    await this.audit.record(actor, {
      action: 'read',
      entity: 'prescription',
      entityId: prescription._id,
      patientId: prescription.patient,
    });
    return this.toResponse(prescription);
  }

  async update(
    actor: Actor,
    id: string,
    dto: UpdatePrescriptionDto,
  ): Promise<PrescriptionResponse> {
    const prescription = await this.getAuthored(actor, id);
    const updated = await this.prescriptions
      .findOneAndUpdate(
        { _id: prescription._id, ...NOT_DELETED },
        { $set: dto },
        { new: true, runValidators: true },
      )
      .lean<PrescriptionLean>();
    if (!updated) throw new NotFoundException('Prescription not found');
    const stamped = await this.stamp(updated);
    await this.audit.record(actor, {
      action: 'update',
      entity: 'prescription',
      entityId: updated._id,
      patientId: updated.patient,
      metadata: { fields: changedFields(dto) },
    });
    return this.toResponse(stamped);
  }

  /** Authorization happens before anything is changed (the original deleted first). */
  async softDelete(actor: Actor, id: string): Promise<void> {
    const prescription =
      actor.role === Role.Admin
        ? await this.getReadable(actor, id)
        : await this.getAuthored(actor, id);
    await this.prescriptions.updateOne(
      { _id: prescription._id },
      {
        $set: {
          deletedAt: new Date(),
          deletedBy: new Types.ObjectId(actor.id),
        },
      },
    );
    await this.audit.record(actor, {
      action: 'delete',
      entity: 'prescription',
      entityId: prescription._id,
      patientId: prescription.patient,
    });
  }

  /** One prescription, printable (in `lang`, else the patient's language). */
  async printHtml(actor: Actor, id: string, lang?: Lang): Promise<string> {
    const prescription = await this.getReadable(actor, id);
    await this.audit.record(actor, {
      action: 'print',
      entity: 'prescription',
      entityId: prescription._id,
      patientId: prescription.patient,
    });
    const visit = await this.visits.getReadable(actor, prescription.visit.toString());
    const siblings = await this.prescriptions
      .find({ visit: visit._id, deletedAt: null })
      .sort({ createdAt: 1, _id: 1 })
      .select('_id')
      .lean<{ _id: Types.ObjectId }[]>();
    const position = siblings.findIndex((row) => row._id.equals(prescription._id));
    return this.render(await this.withNumbers([prescription]), visit._id, lang, {
      issued: visitDate(visit),
      line: {
        index: position >= 0 ? position + 1 : 1,
        total: siblings.length,
        code: prescription.verificationCode ?? null,
      },
    });
  }

  /** Every prescription of a visit on one page (clinical read rule; 404 when it has none). */
  async printVisitHtml(
    actor: Actor,
    visitId: string,
    lang?: Lang,
  ): Promise<string> {
    const visit = await this.visits.getReadable(actor, visitId);
    const rows = await this.findByVisitIds([visit._id]);
    if (!rows.length)
      throw new NotFoundException('This visit has no prescriptions');
    await this.audit.record(actor, {
      action: 'print',
      entity: 'prescription',
      entityId: visit._id,
      patientId: visit.patient,
      metadata: { visit: visit._id.toString(), prescriptions: rows.length },
    });
    return this.render(await this.withNumbers(rows), visit._id, lang, {
      issued: visitDate(visit),
    });
  }

  private async render(
    rows: PrescriptionLean[],
    numberedBy: Types.ObjectId,
    lang: Lang | undefined,
    options: {
      /** The date the document carries: the visit's, not the row's write time. */
      issued?: Date;
      /** "Line 2 of 3" when the page holds one of several prescriptions. */
      line?: { index: number; total: number; code: string | null };
    } = {},
  ): Promise<string> {
    const [first] = rows;
    const [response] = await this.toResponses([first]);
    const patient = await this.patients.getById(first.patient.toString());
    const user = await this.users.findById(patient.user.toString());
    const language =
      lang ??
      toLang(
        user?.language,
        this.config.get('DEFAULT_LANGUAGE', { infer: true }),
      );
    // The paper is dated when the visit happened. A prescription row is written by the
    // same act, but a seeded or migrated row can carry a later write time, and the filed
    // document must agree with the visit it belongs to.
    const issued =
      options.issued ??
      rows.reduce((latest, r) => (r.createdAt > latest ? r.createdAt : latest), first.createdAt);
    const identity = await this.settings.identity();
    const document: PrintedDocument = {
      clinicName: this.config.get('CLINIC_NAME', { infer: true }),
      licenseNumber: identity.licenseNumber,
      taxRegistrationNumber: identity.taxRegistrationNumber,
      complianceStatement:
        language === 'ar'
          ? (identity.complianceStatementAr ?? identity.complianceStatementEn)
          : (identity.complianceStatementEn ?? identity.complianceStatementAr),
      lang: language,
      issuedOn: formatDate(
        issued,
        this.config.get('APP_TIMEZONE', { infer: true }),
        language,
      ),
      issuedAt: formatTime(
        issued,
        this.config.get('APP_TIMEZONE', { infer: true }),
      ),
      // The sequential number the rows carry (assigned above), never the id tail.
      number: first.documentNumber ?? '',
      line: options.line ?? null,
      verifyBaseUrl: this.config.get('FRONTEND_URL', { infer: true }),
      doctor: {
        name: response.doctor.name,
        specialization: response.doctor.specialization,
        licenseNumber: response.doctor.licenseNumber ?? null,
        syndicateNumber: response.doctor.syndicateNumber ?? null,
      },
      patient: {
        name: response.patient.name,
        medicalRecordNumber: patient.medicalRecordNumber ?? null,
        // Formatted in the document's language: the paper and the screen must read the same.
        dateOfBirth: user?.dateOfBirth
          ? formatDate(
              new Date(user.dateOfBirth),
              this.config.get('APP_TIMEZONE', { infer: true }),
              language,
            )
          : null,
      },
      drugs: rows.map((r) => ({
        medicationName: r.medicationName,
        dosage: r.dosage,
        duration: r.duration,
        instructions: r.instructions ?? null,
        dosageForm: r.dosageForm ?? null,
        packSize: r.packSize ?? null,
        refills: r.refills ?? 0,
        verificationCode: r.verificationCode ?? null,
        contentHash: r.contentHash ?? null,
      })),
    };
    return renderPrescriptionHtml(document);
  }

  // ── Used by patient history ────────────────────────────────────────────────

  findByVisitIds(visitIds: Types.ObjectId[]): Promise<PrescriptionLean[]> {
    return this.prescriptions
      .find({ visit: { $in: visitIds }, ...NOT_DELETED })
      .sort({ createdAt: 1 })
      .lean<PrescriptionLean[]>();
  }

  // ── Trash (admin) ──────────────────────────────────────────────────────────

  /** Ids of records in the trash since before `cutoff` (the retention job). */
  async idsDeletedBefore(
    cutoff: Date,
    limit: number,
  ): Promise<Types.ObjectId[]> {
    const rows = await this.prescriptions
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
  ): Promise<Paginated<PrescriptionResponse & DeletionInfo>> {
    const filter = { deletedAt: { $ne: null } };
    const [rows, total] = await Promise.all([
      this.prescriptions
        .find(filter)
        .sort({ deletedAt: -1 })
        .skip(skipFor(page, limit))
        .limit(limit)
        .lean<PrescriptionLean[]>(),
      this.prescriptions.countDocuments(filter),
    ]);
    return buildPage(
      withDeletionInfo(await this.toResponses(rows), rows),
      total,
      page,
      limit,
    );
  }

  async restore(actor: Actor, id: string): Promise<PrescriptionResponse> {
    const prescription = isValidObjectId(id)
      ? await this.prescriptions
          .findOneAndUpdate(
            { _id: id, deletedAt: { $ne: null } },
            { $set: { deletedAt: null, deletedBy: null } },
            { new: true },
          )
          .lean<PrescriptionLean>()
      : null;
    if (!prescription)
      throw new NotFoundException('Deleted prescription not found');
    await this.audit.record(actor, {
      action: 'restore',
      entity: 'prescription',
      entityId: prescription._id,
      patientId: prescription.patient,
    });
    return this.toResponse(prescription);
  }

  /** Permanently removes every prescription of a visit that is being purged. */
  async purgeByVisit(actor: Actor, visit: VisitLean): Promise<void> {
    const { deletedCount } = await this.prescriptions.deleteMany({
      visit: visit._id,
    });
    if (deletedCount) {
      await this.audit.record(actor, {
        action: 'purge',
        entity: 'prescription',
        patientId: visit.patient,
        metadata: { visitId: visit._id.toString(), count: deletedCount },
      });
    }
  }

  async purge(actor: Actor, id: string): Promise<void> {
    const prescription = isValidObjectId(id)
      ? await this.prescriptions.findOneAndDelete({
          _id: id,
          deletedAt: { $ne: null },
        })
      : null;
    if (!prescription)
      throw new NotFoundException('Deleted prescription not found');
    await this.audit.record(actor, {
      action: 'purge',
      entity: 'prescription',
      entityId: prescription._id,
      patientId: prescription.patient,
    });
  }

  // ── The document number ────────────────────────────────────────────────────

  /**
   * The number of a visit's prescription page ("RX-2026-000042"): one sequence per
   * year, claimed once per visit so every page of that visit carries the same number
   * and no number is ever used twice. The claim lives in the counters collection
   * (`rxvisit:<visit id>`), the collection the invoice sequence uses.
   */
  private async visitNumber(visit: Types.ObjectId): Promise<string> {
    const key = `rxvisit:${visit.toString()}`;
    const claim = await this.counters
      .findOneAndUpdate(
        { _id: key },
        { $setOnInsert: { seq: 0, number: null } },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      )
      .lean<Counter>();
    if (claim?.number) return claim.number;
    const year = DateTime.now()
      .setZone(this.config.get('APP_TIMEZONE', { infer: true }))
      .year;
    const next = await this.counters
      .findOneAndUpdate(
        { _id: `prescription:${year}` },
        { $inc: { seq: 1 } },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      )
      .lean<Counter>();
    const candidate = `RX-${year}-${String(next?.seq ?? 1).padStart(6, '0')}`;
    // Only the caller that still finds the visit unnumbered stores its number: a
    // second prescription written at the same moment keeps the first one's.
    const stored = await this.counters
      .findOneAndUpdate(
        { _id: key, number: null },
        { $set: { number: candidate } },
        { new: true },
      )
      .lean<Counter>();
    if (stored?.number) return stored.number;
    const existing = await this.counters.findById(key).lean<Counter>();
    return existing?.number ?? candidate;
  }

  /** Gives rows written before numbering existed the number of their visit. */
  private async withNumbers(
    rows: PrescriptionLean[],
  ): Promise<PrescriptionLean[]> {
    if (!rows.length) return rows;
    const missing = rows.filter((row) => !row.documentNumber);
    if (!missing.length) return rows;
    // A row added to a visit that already has a page keeps that page's number: the
    // sequence is only asked for a visit that has never been numbered.
    const sibling = await this.prescriptions
      .findOne({ visit: rows[0].visit, documentNumber: { $ne: null } })
      .select('documentNumber')
      .lean<{ documentNumber: string }>();
    const known =
      rows.find((row) => row.documentNumber)?.documentNumber ??
      sibling?.documentNumber;
    const number = known ?? (await this.visitNumber(rows[0].visit));
    if (missing.length) {
      await this.prescriptions.updateMany(
        { _id: { $in: missing.map((row) => row._id) } },
        { $set: { documentNumber: number } },
      );
      for (const row of missing) row.documentNumber = number;
    }
    return rows;
  }

  // ── The printed identifier and its stamp ───────────────────────────────────

  /**
   * Gives a prescription its public identifier (once) and the hash over its printed
   * content (every time the content changes). The hash is what the QR resolves to: the
   * verify page recomputes it from the stored row, so a printout that no longer matches
   * the record says so instead of looking valid.
   */
  private async stamp(row: PrescriptionLean): Promise<PrescriptionLean> {
    const verificationCode = row.verificationCode ?? (await this.freeCode());
    const contentHash = prescriptionHash({ ...row, verificationCode });
    if (
      verificationCode === row.verificationCode &&
      contentHash === row.contentHash
    ) {
      return row;
    }
    const saved = await this.prescriptions
      .findOneAndUpdate(
        { _id: row._id },
        { $set: { verificationCode, contentHash } },
        { new: true },
      )
      .lean<PrescriptionLean>();
    return saved ?? { ...row, verificationCode, contentHash };
  }

  /** An 8-character code no other prescription holds. */
  private async freeCode(): Promise<string> {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const code = randomBytes(4).toString('hex').toUpperCase();
      const taken = await this.prescriptions.exists({ verificationCode: code });
      if (!taken) return code;
    }
    throw new Error('Could not allocate a prescription verification code');
  }

  /** The public lookup the printed QR resolves to; null when no live row holds it. */
  async verification(code: string): Promise<PrescriptionLean | null> {
    if (!/^[0-9A-F]{8}$/.test(code.toUpperCase())) return null;
    return this.prescriptions
      .findOne({ verificationCode: code.toUpperCase(), ...NOT_DELETED })
      .lean<PrescriptionLean>();
  }

  // ── Mapping and rules ──────────────────────────────────────────────────────

  async toResponse(
    prescription: PrescriptionLean,
  ): Promise<PrescriptionResponse> {
    const [numbered] = await this.withNumbers([prescription]);
    return (await this.toResponses([numbered]))[0];
  }

  async toResponses(rows: PrescriptionLean[]): Promise<PrescriptionResponse[]> {
    const [doctors, patients] = await Promise.all([
      this.doctors.summaries(rows.map((r) => r.doctor)),
      this.patients.summaries(rows.map((r) => r.patient)),
    ]);
    return rows.map((p) => ({
      id: p._id.toString(),
      visitId: p.visit.toString(),
      patient: patients.get(p.patient.toString()) ?? {
        id: p.patient.toString(),
        name: 'Unknown',
        medicalRecordNumber: null,
      },
      doctor: doctors.get(p.doctor.toString()) ?? {
        id: p.doctor.toString(),
        name: 'Unknown',
        specialization: '',
      },
      medicationName: p.medicationName,
      dosage: p.dosage,
      duration: p.duration,
      instructions: p.instructions ?? null,
      dosageForm: p.dosageForm ?? null,
      packSize: p.packSize ?? null,
      refills: p.refills ?? 0,
      documentNumber: p.documentNumber ?? null,
      verificationCode: p.verificationCode ?? null,
      contentHash: p.contentHash ?? null,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    }));
  }

  private async getReadable(
    actor: Actor,
    id: string,
  ): Promise<PrescriptionLean> {
    const prescription = isValidObjectId(id)
      ? await this.prescriptions
          .findOne({ _id: id, ...NOT_DELETED })
          .lean<PrescriptionLean>()
      : null;
    if (!prescription || !(await this.visits.isActive(prescription.visit)))
      throw new NotFoundException('Prescription not found');
    const isAuthor =
      actor.role === Role.Doctor &&
      prescription.doctor.toString() === actor.doctorId;
    if (
      !isAuthor &&
      !(await this.access.canReadPatient(
        actor,
        prescription.patient.toString(),
      ))
    ) {
      throw new NotFoundException('Prescription not found');
    }
    return prescription;
  }

  private async getAuthored(
    actor: Actor,
    id: string,
  ): Promise<PrescriptionLean> {
    if (actor.role !== Role.Doctor)
      throw new ForbiddenException('Only doctors can do this');
    const prescription = await this.getReadable(actor, id);
    if (prescription.doctor.toString() !== actor.doctorId) {
      throw new ForbiddenException('Only the prescribing doctor can do this');
    }
    return prescription;
  }
}

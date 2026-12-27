import { changedFields } from '../../common/utils/changed-fields';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model, mongo, Types } from 'mongoose';
import { Role } from '../../common/constants/role.enum';
import { buildPage, Paginated, skipFor } from '../../common/dto/paginated';
import { dateRange } from '../../common/mongo/date-range';
import { isValidObjectId } from '../../common/mongo/object-id';
import {
  DeletionInfo,
  NOT_DELETED,
  deletedBefore,
  withDeletionInfo,
} from '../../common/mongo/soft-delete';
import type { Actor } from '../../common/types/authenticated-user';
import { AppointmentStatus } from '../appointments/schemas/appointment.schema';
import { AppointmentsService } from '../appointments/appointments.service';
import {
  assertClinicalRole,
  ClinicalAccessService,
} from '../appointments/clinical-access.service';
import { AuditService } from '../audit/audit.service';
import { DoctorsService } from '../doctors/doctors.service';
import { PatientsService } from '../patients/patients.service';
import {
  CreateVisitDto,
  ListVisitsQueryDto,
  UpdateVisitDto,
  VisitContentDto,
  VitalsQueryDto,
} from './dto/visit.dto';
import {
  VisitResponse,
  VitalsEntryResponse,
  VitalsResponse,
} from './dto/visit.response';
import { bmiOf, compactVitals, VitalValues, vitalsProblem } from './vitals';
import { MedicalVisit } from './schemas/medical-visit.schema';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env';

export type VisitLean = MedicalVisit & { _id: Types.ObjectId };

/** Validated vitals to store (null when none were sent). */
function checkedVitals(v: VitalValues | undefined): VitalValues | null {
  const problem = vitalsProblem(v);
  if (problem) throw new BadRequestException(problem);
  return compactVitals(v);
}

function toVitalsResponse(
  v: VitalValues | null | undefined,
): VitalsResponse | null {
  const values = compactVitals(v);
  return values
    ? { ...(values as Omit<VitalsResponse, 'bmi'>), bmi: bmiOf(values) }
    : null;
}

const isDuplicateKey = (error: unknown) =>
  error instanceof mongo.MongoServerError && error.code === 11000;

@Injectable()
export class MedicalVisitsService {
  private readonly zone: string;

  constructor(
    @InjectModel(MedicalVisit.name)
    private readonly visits: Model<MedicalVisit>,
    private readonly appointments: AppointmentsService,
    private readonly access: ClinicalAccessService,
    private readonly doctors: DoctorsService,
    private readonly patients: PatientsService,
    private readonly audit: AuditService,
    config: ConfigService<Env, true>,
  ) {
    this.zone = config.get('APP_TIMEZONE', { infer: true });
  }

  /**
   * Documents an appointment: the appointment's doctor writes the visit once the
   * appointment has started. The appointment is marked completed in the same step;
   * if saving the visit fails, that change is rolled back (no transaction needed).
   */
  async createFromAppointment(
    actor: Actor,
    appointmentId: string,
    dto: VisitContentDto,
  ): Promise<VisitResponse> {
    const doctorId = this.requireDoctor(actor);
    const vitals = checkedVitals(dto.vitals);
    const appointment = await this.appointments.findActiveById(appointmentId);
    if (!appointment || appointment.doctor.toString() !== doctorId) {
      throw new NotFoundException('Appointment not found');
    }
    if (appointment.startsAt.getTime() > Date.now()) {
      throw new BadRequestException('The appointment has not started yet');
    }
    if (
      appointment.status !== AppointmentStatus.Scheduled &&
      appointment.status !== AppointmentStatus.Completed
    ) {
      throw new ConflictException(`The appointment is ${appointment.status}`);
    }

    const completedNow =
      appointment.status === AppointmentStatus.Scheduled &&
      (await this.appointments.markCompletedIfScheduled(appointment._id));
    let visit: VisitLean;
    try {
      const doc = await this.visits.create({
        patient: appointment.patient,
        doctor: appointment.doctor,
        appointment: appointment._id,
        appointmentKey: appointment._id,
        complaint: dto.complaint,
        diagnosis: dto.diagnosis,
        notes: dto.notes ?? null,
        vitals,
      });
      visit = doc.toObject<VisitLean>();
    } catch (error) {
      // Undo the completion only if no visit exists for the appointment: a concurrent
      // request may have recorded one, and then the appointment is rightly completed.
      if (
        completedNow &&
        !(await this.visits.exists({ appointmentKey: appointment._id }))
      )
        await this.appointments.revertCompleted(appointment._id);
      if (isDuplicateKey(error)) {
        throw new ConflictException(
          'A visit has already been recorded for this appointment',
        );
      }
      throw error;
    }
    await this.audit.record(actor, {
      action: 'create',
      entity: 'medical_visit',
      entityId: visit._id,
      patientId: visit.patient,
      metadata: { appointmentId: appointmentId },
    });
    return this.toResponse(visit);
  }

  /** A visit without an appointment, for a patient the doctor already treats. */
  async create(actor: Actor, dto: CreateVisitDto): Promise<VisitResponse> {
    const doctorId = this.requireDoctor(actor);
    const vitals = checkedVitals(dto.vitals);
    await this.access.assertCanReadPatient(actor, dto.patientId);
    const doc = await this.visits.create({
      patient: new Types.ObjectId(dto.patientId),
      doctor: new Types.ObjectId(doctorId),
      complaint: dto.complaint,
      diagnosis: dto.diagnosis,
      notes: dto.notes ?? null,
      vitals,
    });
    const visit = doc.toObject<VisitLean>();
    await this.audit.record(actor, {
      action: 'create',
      entity: 'medical_visit',
      entityId: visit._id,
      patientId: visit.patient,
    });
    return this.toResponse(visit);
  }

  async list(
    actor: Actor,
    query: ListVisitsQueryDto,
  ): Promise<Paginated<VisitResponse>> {
    assertClinicalRole(actor);
    const filter: FilterQuery<MedicalVisit> = { ...NOT_DELETED };
    if (actor.role === Role.Patient) {
      if (query.patientId && query.patientId !== actor.patientId) {
        throw new NotFoundException('Patient not found');
      }
      filter.patient = new Types.ObjectId(actor.patientId);
    } else if (actor.role === Role.Doctor) {
      if (query.patientId) {
        await this.access.assertCanReadPatient(actor, query.patientId);
        filter.patient = new Types.ObjectId(query.patientId);
      } else {
        filter.doctor = new Types.ObjectId(this.requireDoctor(actor));
      }
    } else {
      if (query.patientId) filter.patient = new Types.ObjectId(query.patientId);
      if (query.doctorId) filter.doctor = new Types.ObjectId(query.doctorId);
    }
    if (query.from || query.to)
      filter.createdAt = dateRange(query.from, query.to, this.zone);
    const [rows, total] = await Promise.all([
      this.visits
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skipFor(query.page, query.limit))
        .limit(query.limit)
        .lean<VisitLean[]>(),
      this.visits.countDocuments(filter),
    ]);
    // Every listing is recorded: whose visits, or (without a patient) by whom.
    await this.audit.record(actor, {
      action: 'list',
      entity: 'medical_visit',
      patientId: filter.patient as Types.ObjectId | undefined,
      metadata: query.doctorId ? { doctorId: query.doctorId } : undefined,
    });
    return buildPage(
      await this.toResponses(rows),
      total,
      query.page,
      query.limit,
    );
  }

  async get(actor: Actor, id: string): Promise<VisitResponse> {
    const visit = await this.getReadable(actor, id);
    await this.audit.record(actor, {
      action: 'read',
      entity: 'medical_visit',
      entityId: visit._id,
      patientId: visit.patient,
    });
    return this.toResponse(visit);
  }

  /** Only the doctor who wrote the visit can change its clinical content. */
  async update(
    actor: Actor,
    id: string,
    dto: UpdateVisitDto,
  ): Promise<VisitResponse> {
    const visit = await this.getAuthored(actor, id);
    const $set: Record<string, unknown> = { ...dto };
    if (dto.vitals !== undefined) $set.vitals = checkedVitals(dto.vitals);
    const updated = await this.visits
      .findOneAndUpdate(
        { _id: visit._id, ...NOT_DELETED },
        { $set },
        { new: true, runValidators: true },
      )
      .lean<VisitLean>();
    if (!updated) throw new NotFoundException('Visit not found');
    await this.audit.record(actor, {
      action: 'update',
      entity: 'medical_visit',
      entityId: updated._id,
      patientId: updated.patient,
      metadata: { fields: changedFields(dto) },
    });
    return this.toResponse(updated);
  }

  /**
   * The author or an admin moves the visit to the trash. Its appointment is released,
   * so the doctor can document it again.
   */
  async softDelete(actor: Actor, id: string): Promise<void> {
    const visit =
      actor.role === Role.Admin
        ? await this.getReadable(actor, id)
        : await this.getAuthored(actor, id);
    await this.visits.updateOne(
      { _id: visit._id },
      {
        $set: {
          deletedAt: new Date(),
          deletedBy: new Types.ObjectId(actor.id),
        },
        $unset: { appointmentKey: 1 },
      },
    );
    await this.audit.record(actor, {
      action: 'delete',
      entity: 'medical_visit',
      entityId: visit._id,
      patientId: visit.patient,
    });
  }

  // ── Used by prescriptions, files and patient history ───────────────────────

  /** A visit the caller may read (patient owner, treating doctor, admin), else 404. */
  async getReadable(actor: Actor, id: string): Promise<VisitLean> {
    assertClinicalRole(actor);
    const visit = isValidObjectId(id)
      ? await this.visits.findOne({ _id: id, ...NOT_DELETED }).lean<VisitLean>()
      : null;
    if (!visit) throw new NotFoundException('Visit not found');
    const isAuthor =
      actor.role === Role.Doctor && visit.doctor.toString() === actor.doctorId;
    if (
      !isAuthor &&
      !(await this.access.canReadPatient(actor, visit.patient.toString()))
    ) {
      throw new NotFoundException('Visit not found');
    }
    return visit;
  }

  /** A visit written by the calling doctor, else 404 (or 403 when readable but not theirs). */
  async getAuthored(actor: Actor, id: string): Promise<VisitLean> {
    const doctorId = this.requireDoctor(actor);
    const visit = await this.getReadable(actor, id);
    if (visit.doctor.toString() !== doctorId) {
      throw new ForbiddenException(
        'Only the doctor who recorded this visit can do this',
      );
    }
    return visit;
  }

  /** patientId → date of their latest visit. */
  async lastVisitDates(
    patientIds: Types.ObjectId[],
  ): Promise<Map<string, Date>> {
    const found = await Promise.all(
      patientIds.map((patient) =>
        this.visits
          .findOne({ patient, ...NOT_DELETED })
          .sort({ createdAt: -1 })
          .select('patient createdAt')
          .lean(),
      ),
    );
    return new Map(
      found.flatMap((v) => (v ? [[v.patient.toString(), v.createdAt]] : [])),
    );
  }

  /** False when the visit is in the trash or gone; its prescriptions and files are hidden with it. */
  async isActive(id: Types.ObjectId): Promise<boolean> {
    return (await this.visits.exists({ _id: id, ...NOT_DELETED })) !== null;
  }

  /** Ids of visits in the trash (optionally one patient's), to hide their prescriptions and files. */
  deletedVisitIds(patient?: Types.ObjectId): Promise<Types.ObjectId[]> {
    return this.visits.distinct('_id', {
      deletedAt: { $ne: null },
      ...(patient ? { patient } : {}),
    });
  }

  /** A visit in the trash, or 404. */
  async getDeleted(id: string): Promise<VisitLean> {
    const visit = isValidObjectId(id)
      ? await this.visits
          .findOne({ _id: id, deletedAt: { $ne: null } })
          .lean<VisitLean>()
      : null;
    if (!visit) throw new NotFoundException('Deleted visit not found');
    return visit;
  }

  findByPatient(patientId: Types.ObjectId, page: number, limit: number) {
    const filter = { patient: patientId, ...NOT_DELETED };
    return Promise.all([
      this.visits
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skipFor(page, limit))
        .limit(limit)
        .lean<VisitLean[]>(),
      this.visits.countDocuments(filter),
    ]);
  }

  /** Visits written in the range; with `appointments`, only those documenting them. */
  countCreatedBetween(
    from: Date,
    to: Date,
    appointments?: Types.ObjectId[],
  ): Promise<number> {
    return this.visits.countDocuments({
      createdAt: { $gte: from, $lt: to },
      ...NOT_DELETED,
      ...(appointments ? { appointment: { $in: appointments } } : {}),
    });
  }

  // ── Trash (admin) ──────────────────────────────────────────────────────────

  /** Ids of records in the trash since before `cutoff` (the retention job). */
  async idsDeletedBefore(
    cutoff: Date,
    limit: number,
  ): Promise<Types.ObjectId[]> {
    const rows = await this.visits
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
  ): Promise<Paginated<VisitResponse & DeletionInfo>> {
    const filter = { deletedAt: { $ne: null } };
    const [rows, total] = await Promise.all([
      this.visits
        .find(filter)
        .sort({ deletedAt: -1 })
        .skip(skipFor(page, limit))
        .limit(limit)
        .lean<VisitLean[]>(),
      this.visits.countDocuments(filter),
    ]);
    return buildPage(
      withDeletionInfo(await this.toResponses(rows), rows),
      total,
      page,
      limit,
    );
  }

  /** 409 when another visit has documented the same appointment since. */
  async restore(actor: Actor, id: string): Promise<VisitResponse> {
    const deleted = await this.getDeleted(id);
    const taken =
      'Another visit now documents this appointment; move that one to the trash first';
    // Checked first for a clear answer; the unique index still decides a race.
    if (
      deleted.appointment &&
      (await this.visits.exists({ appointmentKey: deleted.appointment }))
    )
      throw new ConflictException(taken);
    let visit: VisitLean | null;
    try {
      visit = await this.visits
        .findOneAndUpdate(
          { _id: deleted._id, deletedAt: { $ne: null } },
          {
            $set: {
              deletedAt: null,
              deletedBy: null,
              ...(deleted.appointment
                ? { appointmentKey: deleted.appointment }
                : {}),
            },
          },
          { new: true },
        )
        .lean<VisitLean>();
    } catch (error) {
      if (isDuplicateKey(error)) throw new ConflictException(taken);
      throw error;
    }
    if (!visit) throw new NotFoundException('Deleted visit not found');
    await this.audit.record(actor, {
      action: 'restore',
      entity: 'medical_visit',
      entityId: visit._id,
      patientId: visit.patient,
    });
    return this.toResponse(visit);
  }

  async purge(actor: Actor, id: string): Promise<void> {
    const visit = isValidObjectId(id)
      ? await this.visits.findOneAndDelete({
          _id: id,
          deletedAt: { $ne: null },
        })
      : null;
    if (!visit) throw new NotFoundException('Deleted visit not found');
    await this.audit.record(actor, {
      action: 'purge',
      entity: 'medical_visit',
      entityId: visit._id,
      patientId: visit.patient,
    });
  }

  // ── Mapping ────────────────────────────────────────────────────────────────

  async toResponse(visit: VisitLean): Promise<VisitResponse> {
    return (await this.toResponses([visit]))[0];
  }

  async toResponses(rows: VisitLean[]): Promise<VisitResponse[]> {
    const [doctors, patients] = await Promise.all([
      this.doctors.summaries(rows.map((r) => r.doctor)),
      this.patients.summaries(rows.map((r) => r.patient)),
    ]);
    return rows.map((v) => ({
      id: v._id.toString(),
      patient: patients.get(v.patient.toString()) ?? {
        id: v.patient.toString(),
        name: 'Unknown',
        medicalRecordNumber: null,
      },
      doctor: doctors.get(v.doctor.toString()) ?? {
        id: v.doctor.toString(),
        name: 'Unknown',
        specialization: '',
      },
      appointmentId: v.appointment?.toString() ?? null,
      complaint: v.complaint,
      diagnosis: v.diagnosis,
      notes: v.notes ?? null,
      vitals: toVitalsResponse(v.vitals),
      createdAt: v.createdAt,
      updatedAt: v.updatedAt,
    }));
  }

  /** A patient's vital signs over time, newest first (visits without vitals are skipped). */
  async vitalsHistory(
    patientId: Types.ObjectId,
    query: VitalsQueryDto,
  ): Promise<Paginated<VitalsEntryResponse>> {
    const filter: FilterQuery<MedicalVisit> = {
      patient: patientId,
      vitals: { $ne: null },
      ...NOT_DELETED,
    };
    if (query.from || query.to)
      filter.createdAt = dateRange(query.from, query.to, this.zone);
    const [rows, total] = await Promise.all([
      this.visits
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skipFor(query.page, query.limit))
        .limit(query.limit)
        .select('doctor vitals createdAt')
        .lean<
          Array<Pick<VisitLean, '_id' | 'doctor' | 'vitals' | 'createdAt'>>
        >(),
      this.visits.countDocuments(filter),
    ]);
    const doctors = await this.doctors.summaries(rows.map((r) => r.doctor));
    return buildPage(
      rows.map((r) => ({
        visitId: r._id.toString(),
        recordedAt: r.createdAt,
        doctor: doctors.get(r.doctor.toString()) ?? {
          id: r.doctor.toString(),
          name: 'Unknown',
          specialization: '',
        },
        vitals: toVitalsResponse(r.vitals)!,
      })),
      total,
      query.page,
      query.limit,
    );
  }

  private requireDoctor(actor: Actor): string {
    if (actor.role !== Role.Doctor || !actor.doctorId) {
      throw new ForbiddenException('Only doctors can do this');
    }
    return actor.doctorId;
  }
}

import { changedFields } from '../../common/utils/changed-fields';
import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { Role } from '../../common/constants/role.enum';
import { buildPage, Paginated } from '../../common/dto/paginated';
import type { Actor } from '../../common/types/authenticated-user';
import { AppointmentsService } from '../appointments/appointments.service';
import {
  assertClinicalRole,
  ClinicalAccessService,
} from '../appointments/clinical-access.service';
import { AuditService } from '../audit/audit.service';
import { MedicalFilesService } from '../medical-files/medical-files.service';
import { MedicalVisitsService } from '../medical-visits/medical-visits.service';
import {
  PatientListItemResponse,
  PatientResponse,
} from '../patients/dto/patient.response';
import { UpdatePatientDto } from '../patients/dto/update-patient.dto';
import { PatientsService } from '../patients/patients.service';
import { PrescriptionsService } from '../prescriptions/prescriptions.service';
import { UsersService } from '../users/users.service';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env';
import { Lang, toLang } from '../../common/i18n/i18n';
import { VitalsQueryDto } from '../medical-visits/dto/visit.dto';
import { VitalsEntryResponse } from '../medical-visits/dto/visit.response';
import type { VisitLean } from '../medical-visits/medical-visits.service';
import { HistoryEntryResponse } from './dto/history.response';
import type { RecordExport } from './record-export.template';

/** Upper bound for one export (visits and appointments each). */
const EXPORT_LIMIT = 2000;
import { ListPatientsQueryDto } from './dto/patient-records.dto';
import { DiagnosticOrdersService } from '../diagnostics/diagnostic-orders.service';
import { ResultsQueryDto } from '../diagnostics/dto/diagnostics.dto';

/**
 * The patient-facing and staff-facing API over patient profiles and history.
 * Every read goes through ClinicalAccessService and is written to the audit log.
 */
@Injectable()
export class PatientRecordsService {
  private readonly clinicName: string;
  private readonly zone: string;
  private readonly defaultLang: Lang;

  constructor(
    config: ConfigService<Env, true>,
    private readonly patients: PatientsService,
    private readonly users: UsersService,
    private readonly appointments: AppointmentsService,
    private readonly access: ClinicalAccessService,
    private readonly visits: MedicalVisitsService,
    private readonly prescriptions: PrescriptionsService,
    private readonly files: MedicalFilesService,
    private readonly audit: AuditService,
    private readonly diagnostics: DiagnosticOrdersService,
  ) {
    this.clinicName = config.get('CLINIC_NAME', { infer: true });
    this.zone = config.get('APP_TIMEZONE', { infer: true });
    this.defaultLang = config.get('DEFAULT_LANGUAGE', { infer: true });
  }

  /** Vital signs over time (clinical read rule). */
  async vitals(
    actor: Actor,
    patientId: string,
    query: VitalsQueryDto,
  ): Promise<Paginated<VitalsEntryResponse>> {
    await this.access.assertCanReadPatient(actor, patientId);
    if (!(await this.patients.exists(patientId)))
      throw new NotFoundException('Patient not found');
    const page = await this.visits.vitalsHistory(
      new Types.ObjectId(patientId),
      query,
    );
    await this.audit.record(actor, {
      action: 'read',
      entity: 'patient_history',
      patientId,
      metadata: { vitals: true },
    });
    return page;
  }

  /**
   * The whole record, for the patient (right of access) or an admin acting on their
   * request: profile, every visit with vitals, prescriptions and file names, and every
   * appointment. Audited as an export.
   */
  async exportRecord(actor: Actor, patientId: string): Promise<RecordExport> {
    if (
      actor.role !== Role.Patient &&
      actor.role !== Role.Admin &&
      actor.role !== Role.Doctor
    )
      throw new ForbiddenException(
        'Only the patient, their doctor or an admin can export',
      );
    await this.access.assertCanReadPatient(actor, patientId);
    const profile = await this.patients.getById(patientId);
    const [patient, owner, [visits, visitCount], appointmentRows] =
      await Promise.all([
        this.patients.toResponse(profile),
        this.users.findById(profile.user.toString()),
        this.visits.findByPatient(profile._id, 1, EXPORT_LIMIT),
        this.appointments.listForPatient(profile._id, EXPORT_LIMIT + 1),
      ]);
    const appointments = appointmentRows.slice(0, EXPORT_LIMIT);
    const record: RecordExport = {
      generatedAt: new Date(),
      clinicName: this.clinicName,
      timezone: this.zone,
      language: toLang(owner?.language, this.defaultLang),
      patient,
      appointments,
      // The export goes to the patient, so it shows what the patient may see: results
      // of completed orders only, even when an admin produces it for them.
      visits: await this.historyEntries(visits, {
        ...actor,
        role: Role.Patient,
        patientId,
      }),
      truncated: {
        visits: visitCount > visits.length,
        appointments: appointmentRows.length > EXPORT_LIMIT,
      },
    };
    await this.audit.record(actor, {
      action: 'export',
      entity: 'patient_history',
      patientId,
      metadata: {
        visits: record.visits.length,
        appointments: appointments.length,
      },
    });
    return record;
  }

  /** Visits with their prescriptions, files and lab/imaging orders attached. */
  private async historyEntries(
    visits: VisitLean[],
    viewer: Actor,
  ): Promise<HistoryEntryResponse[]> {
    const visitIds = visits.map((v) => v._id);
    const [visitResponses, prescriptions, files, orders] = await Promise.all([
      this.visits.toResponses(visits),
      this.prescriptions
        .findByVisitIds(visitIds)
        .then((rows) => this.prescriptions.toResponses(rows)),
      this.files
        .findByVisitIds(visitIds, { forPatient: viewer.role === Role.Patient })
        .then((rows) => this.files.toResponses(rows)),
      this.diagnostics.forVisits(visitIds, viewer),
    ]);
    return visitResponses.map((visit) => ({
      ...visit,
      prescriptions: prescriptions.filter((p) => p.visitId === visit.id),
      files: files.filter((f) => f.visitId === visit.id),
      orders: orders.filter((o) => o.visitId === visit.id),
    }));
  }

  /** Lab and imaging results over time (clinical read rule). */
  results(actor: Actor, patientId: string, query: ResultsQueryDto) {
    return this.diagnostics.results(actor, patientId, query);
  }

  /** Admins search all patients; doctors only the patients they treat. */
  async list(
    actor: Actor,
    query: ListPatientsQueryDto,
  ): Promise<Paginated<PatientListItemResponse>> {
    assertClinicalRole(actor);
    const restrict: { ids?: Types.ObjectId[]; userIds?: Types.ObjectId[] } = {};
    if (actor.role === Role.Doctor) {
      if (!actor.doctorId)
        throw new ForbiddenException('No doctor profile for this account');
      restrict.ids = await this.appointments.patientIdsForDoctor(
        actor.doctorId,
      );
    }
    if (query.search?.trim()) {
      restrict.userIds = await this.users.findIdsMatching(
        query.search,
        Role.Patient,
      );
    }
    const { rows, total } = await this.patients.listPage(
      restrict,
      query.page,
      query.limit,
    );
    await this.audit.record(actor, {
      action: 'list',
      entity: 'patient',
      metadata: query.search ? { search: query.search } : undefined,
    });
    const ids = rows.map((p) => p._id);
    const [responses, lastVisits, nextAppointments] = await Promise.all([
      this.patients.toResponses(rows),
      this.visits.lastVisitDates(ids),
      this.appointments.nextAppointmentDates(
        ids,
        actor.role === Role.Doctor ? actor.doctorId : undefined,
      ),
    ]);
    return buildPage(
      responses.map((r) => ({
        ...r,
        lastVisitAt: lastVisits.get(r.id) ?? null,
        nextAppointmentAt: nextAppointments.get(r.id) ?? null,
      })),
      total,
      query.page,
      query.limit,
    );
  }

  async get(actor: Actor, patientId: string): Promise<PatientResponse> {
    await this.access.assertCanReadPatient(actor, patientId);
    const patient = await this.patients.getById(patientId);
    await this.audit.record(actor, {
      action: 'read',
      entity: 'patient',
      entityId: patient._id,
      patientId,
    });
    return this.patients.toResponse(patient);
  }

  /** Medical details (blood type, allergies, chronic conditions, emergency contact). */
  async update(
    actor: Actor,
    patientId: string,
    dto: UpdatePatientDto,
  ): Promise<PatientResponse> {
    await this.access.assertCanReadPatient(actor, patientId);
    const patient = await this.patients.update(patientId, dto);
    await this.audit.record(actor, {
      action: 'update',
      entity: 'patient',
      entityId: patient._id,
      patientId,
      metadata: { fields: changedFields(dto) },
    });
    return this.patients.toResponse(patient);
  }

  /** Visits newest first, each with its prescriptions and files. */
  async history(
    actor: Actor,
    patientId: string,
    page: number,
    limit: number,
  ): Promise<Paginated<HistoryEntryResponse>> {
    await this.access.assertCanReadPatient(actor, patientId);
    if (!(await this.patients.exists(patientId)))
      throw new NotFoundException('Patient not found');
    const [visits, total] = await this.visits.findByPatient(
      new Types.ObjectId(patientId),
      page,
      limit,
    );
    const entries = await this.historyEntries(visits, actor);
    await this.audit.record(actor, {
      action: 'read',
      entity: 'patient_history',
      patientId,
    });
    return buildPage(entries, total, page, limit);
  }
}

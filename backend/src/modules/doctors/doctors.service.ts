import { changedFields } from '../../common/utils/changed-fields';
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env';
import type { Actor } from '../../common/types/authenticated-user';
import { AuditService } from '../audit/audit.service';
import {
  Appointment,
  AppointmentStatus,
} from '../appointments/schemas/appointment.schema';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model, Types } from 'mongoose';
import { Role } from '../../common/constants/role.enum';
import { buildPage, Paginated, skipFor } from '../../common/dto/paginated';
import { isValidObjectId } from '../../common/mongo/object-id';
import { escapeRegex } from '../../common/utils/escape.util';
import { BranchesService } from '../branches/branches.service';
import { UserLean } from '../users/users.mapper';
import { UsersService } from '../users/users.service';
import { DoctorResponse, DoctorSummary } from './dto/doctor.response';
import { ListDoctorsQueryDto } from './dto/list-doctors-query.dto';
import { UpdateDoctorDto } from './dto/update-doctor.dto';
import { ScheduleEventsService } from './schedule-events.service';
import { assertValidSchedule, windowAt } from './schedule.util';
import { Doctor } from './schemas/doctor.schema';

export type DoctorLean = Doctor & { _id: Types.ObjectId };

@Injectable()
export class DoctorsService {
  constructor(
    @InjectModel(Doctor.name) private readonly doctors: Model<Doctor>,
    private readonly users: UsersService,
    private readonly branches: BranchesService,
    private readonly scheduleEvents: ScheduleEventsService,
    private readonly audit: AuditService,
    // Read only: which upcoming appointments a new schedule would leave out.
    @InjectModel(Appointment.name)
    private readonly appointments: Model<Appointment>,
    config: ConfigService<Env, true>,
  ) {
    this.zone = config.get('APP_TIMEZONE', { infer: true });
  }

  private readonly zone: string;

  async createForUser(
    userId: Types.ObjectId | string,
    data: {
      specialization: string;
      bio?: string;
      licenseNumber?: string;
      syndicateNumber?: string;
      consultationFee?: number;
    },
  ): Promise<DoctorLean> {
    const created = await this.doctors.create({ user: userId, ...data });
    return created.toObject<DoctorLean>();
  }

  async findIdByUserId(
    userId: Types.ObjectId | string,
  ): Promise<string | null> {
    const row = await this.doctors
      .findOne({ user: userId })
      .select('_id')
      .lean();
    return row ? row._id.toString() : null;
  }

  async findById(id: string): Promise<DoctorLean | null> {
    if (!isValidObjectId(id)) return null;
    return this.doctors.findById(id).lean<DoctorLean>();
  }

  /** An admin's choice of what a reschedule of this doctor's appointments does. */
  async setRescheduleMode(
    id: string,
    mode: 'inherit' | 'same_booking' | 'rebook' | 'priority_new_booking',
  ): Promise<DoctorLean> {
    const updated = await this.doctors
      .findOneAndUpdate(
        { _id: new Types.ObjectId(id) },
        { $set: { rescheduleMode: mode } },
        { new: true },
      )
      .lean<DoctorLean>();
    if (!updated) throw new NotFoundException('Doctor not found');
    return updated;
  }

  async getById(id: string): Promise<DoctorLean> {
    const doctor = await this.findById(id);
    if (!doctor) throw new NotFoundException('Doctor not found');
    return doctor;
  }

  findByIds(ids: Types.ObjectId[]): Promise<DoctorLean[]> {
    return this.doctors.find({ _id: { $in: ids } }).lean<DoctorLean[]>();
  }

  async list(
    query: ListDoctorsQueryDto,
    includeInactive = false,
  ): Promise<Paginated<DoctorResponse>> {
    const filter: FilterQuery<Doctor> = includeInactive ? {} : { active: true };
    if (query.specialization?.trim()) {
      filter.specialization = new RegExp(
        `^${escapeRegex(query.specialization.trim())}$`,
        'i',
      );
    }
    if (query.branchId)
      filter['schedule.branch'] = new Types.ObjectId(query.branchId);
    if (query.search?.trim()) {
      filter.user = {
        $in: await this.users.findIdsMatching(query.search, Role.Doctor),
      };
    }
    const [rows, total] = await Promise.all([
      this.doctors
        .find(filter)
        .sort({ specialization: 1, _id: 1 })
        .skip(skipFor(query.page, query.limit))
        .limit(query.limit)
        .lean<DoctorLean[]>(),
      this.doctors.countDocuments(filter),
    ]);
    return buildPage(
      await this.toResponses(rows),
      total,
      query.page,
      query.limit,
    );
  }

  async specializations(): Promise<string[]> {
    const values = await this.doctors.distinct('specialization', {
      active: true,
    });
    return values.sort((a, b) => a.localeCompare(b));
  }

  async update(
    actor: Actor,
    id: string,
    dto: UpdateDoctorDto & { consultationFee?: number },
  ): Promise<DoctorLean> {
    const current = await this.getById(id);
    const slotMinutes = dto.slotMinutes ?? current.slotMinutes;
    const { schedule: requested, outsideHours, ...rest } = dto;
    const $set: Partial<Doctor> = { ...rest };
    if (requested) {
      const branches = await this.branches.assertActive(
        requested.flatMap((w) => (w.branchId ? [w.branchId] : [])),
      );
      $set.schedule = requested.map((w) => ({
        dayOfWeek: w.dayOfWeek,
        start: w.start,
        end: w.end,
        branch: w.branchId ? branches.get(w.branchId)! : null,
      }));
    }
    // One doctor can't be in two places: windows may not overlap, whatever the branch.
    assertValidSchedule($set.schedule ?? current.schedule, slotMinutes);
    if ($set.schedule && !outsideHours) {
      const stranded = await this.outsideHours(current._id, $set.schedule);
      if (stranded.length)
        throw new ConflictException({
          message: `${stranded.length} upcoming appointment(s) fall outside the new hours. Repeat with outsideHours: "keep" to keep them as booked, or "cancel" to cancel them and tell the patients.`,
          details: { conflicts: stranded },
        });
    }
    const updated = await this.doctors
      .findByIdAndUpdate(id, { $set }, { new: true, runValidators: true })
      .lean<DoctorLean>();
    if (!updated) throw new NotFoundException('Doctor not found');
    await this.audit.record(actor, {
      action: 'update',
      entity: 'doctor',
      entityId: updated._id,
      metadata: {
        fields: changedFields(dto),
        ...(dto.consultationFee !== undefined
          ? { consultationFee: dto.consultationFee }
          : {}),
        ...(outsideHours ? { outsideHours } : {}),
      },
    });
    // Upcoming appointments follow their window to its (possibly new) branch.
    if (requested)
      this.scheduleEvents.emit({
        doctorId: updated._id,
        cancelOutside: outsideHours === 'cancel',
        actor,
      });
    return updated;
  }

  /** Upcoming scheduled appointments that a schedule doesn't cover. */
  private async outsideHours(
    doctor: Types.ObjectId,
    schedule: Doctor['schedule'],
  ): Promise<
    Array<{ id: string; startsAt: Date; endsAt: Date; patientId: string }>
  > {
    const upcoming = await this.appointments
      .find({
        doctor,
        status: AppointmentStatus.Scheduled,
        startsAt: { $gte: new Date() },
        deletedAt: null,
      })
      .select('patient startsAt endsAt')
      .sort({ startsAt: 1 })
      .limit(500)
      .lean();
    return upcoming
      .filter((a) => !windowAt(a.startsAt, this.zone, schedule))
      .map((a) => ({
        id: a._id.toString(),
        startsAt: a.startsAt,
        endsAt: a.endsAt,
        patientId: a.patient.toString(),
      }));
  }

  /** Doctors whose weekly hours use a branch (a branch in use can't be deactivated). */
  async namesUsingBranch(branchId: string): Promise<string[]> {
    const rows = await this.doctors
      .find({ 'schedule.branch': new Types.ObjectId(branchId) })
      .lean<DoctorLean[]>();
    return (await this.toResponses(rows)).map((d) => d.name);
  }

  setActiveForUser(userId: Types.ObjectId | string, active: boolean) {
    return this.doctors.updateOne({ user: userId }, { $set: { active } });
  }

  async toResponse(doctor: DoctorLean): Promise<DoctorResponse> {
    const user = await this.users.getById(doctor.user.toString());
    return toDoctorResponse(doctor, user);
  }

  async toResponses(doctors: DoctorLean[]): Promise<DoctorResponse[]> {
    const users = await this.users.findByIds(doctors.map((d) => d.user));
    const byId = new Map(users.map((u) => [u._id.toString(), u]));
    return doctors
      .filter((d) => byId.has(d.user.toString()))
      .map((d) => toDoctorResponse(d, byId.get(d.user.toString())!));
  }

  /** id → { id, name, specialization } for embedding in other resources. */
  async summaries(ids: Types.ObjectId[]): Promise<Map<string, DoctorSummary>> {
    const unique = [...new Map(ids.map((i) => [i.toString(), i])).values()];
    const doctors = await this.findByIds(unique);
    const users = await this.users.findByIds(doctors.map((d) => d.user));
    const names = new Map(users.map((u) => [u._id.toString(), u.name]));
    return new Map(
      doctors.map((d) => [
        d._id.toString(),
        {
          id: d._id.toString(),
          name: names.get(d.user.toString()) ?? 'Unknown',
          specialization: d.specialization,
          licenseNumber: d.licenseNumber ?? null,
          syndicateNumber: d.syndicateNumber ?? null,
        },
      ]),
    );
  }
}

export function toDoctorResponse(
  doctor: DoctorLean,
  user: UserLean,
): DoctorResponse {
  return {
    id: doctor._id.toString(),
    userId: user._id.toString(),
    name: user.name,
    specialization: doctor.specialization,
    bio: doctor.bio ?? null,
    licenseNumber: doctor.licenseNumber ?? null,
    syndicateNumber: doctor.syndicateNumber ?? null,
    slotMinutes: doctor.slotMinutes,
    schedule: (doctor.schedule ?? []).map((w) => ({
      dayOfWeek: w.dayOfWeek,
      start: w.start,
      end: w.end,
      branchId: w.branch?.toString() ?? null,
    })),
    consultationFee: doctor.consultationFee ?? 0,
    active: doctor.active,
  };
}

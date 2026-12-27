import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { isValidObjectId } from '../../common/mongo/object-id';
import type { Actor } from '../../common/types/authenticated-user';
import { AuditService } from '../audit/audit.service';
import { DoctorsService } from '../doctors/doctors.service';
import { AppointmentsService } from './appointments.service';
import { SYSTEM_REASON } from '../../common/i18n/system-reasons';
import { AppointmentResponse } from './dto/appointment.response';
import {
  CreatedTimeOffResponse,
  CreateTimeOffDto,
  TimeOffQueryDto,
  TimeOffResponse,
  UpdateTimeOffDto,
} from './dto/time-off.dto';
import { DoctorTimeOff } from './schemas/doctor-time-off.schema';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env';
import { parseInstant } from '../../common/mongo/date-range';

type TimeOffLean = DoctorTimeOff & { _id: Types.ObjectId };

const MAX_PERIOD_DAYS = 366;

/**
 * Doctors' leave and other absences (managed by the doctor, receptionists and admins),
 * and clinic-wide closures (admins).
 */
@Injectable()
export class TimeOffService {
  private readonly zone: string;

  constructor(
    @InjectModel(DoctorTimeOff.name)
    private readonly timeOff: Model<DoctorTimeOff>,
    private readonly appointments: AppointmentsService,
    private readonly doctors: DoctorsService,
    private readonly audit: AuditService,
    config: ConfigService<Env, true>,
  ) {
    this.zone = config.get('APP_TIMEZONE', { infer: true });
  }

  /** The doctor profile the caller acts on: their own for doctors, the given one for staff. */
  async resolveDoctor(
    actor: Actor,
    doctorId?: string,
  ): Promise<Types.ObjectId> {
    const id = doctorId ?? actor.doctorId;
    if (!id) throw new ForbiddenException('No doctor profile for this account');
    const doctor = await this.doctors.getById(id);
    return doctor._id;
  }

  /** A doctor's periods (or, with null, the clinic's closures), from now on. */
  async list(
    doctor: Types.ObjectId | null,
    query: TimeOffQueryDto,
  ): Promise<TimeOffResponse[]> {
    const from = query.from ? parseInstant(query.from, this.zone) : new Date();
    const filter: Record<string, unknown> = { doctor, endsAt: { $gt: from } };
    if (query.to) filter.startsAt = { $lt: parseInstant(query.to, this.zone) };
    const rows = await this.timeOff
      .find(filter)
      .sort({ startsAt: 1 })
      .limit(500)
      .lean<TimeOffLean[]>();
    return rows.map(toResponse);
  }

  /**
   * A doctor's absence, or (doctor null) a clinic closure for every doctor. The
   * period is saved first and the appointments inside it are read afterwards, so a
   * booking made at the same moment is either refused by the booking's own check or
   * found here — never left inside the absence.
   */
  async create(
    actor: Actor,
    doctor: Types.ObjectId | null,
    dto: CreateTimeOffDto,
  ): Promise<CreatedTimeOffResponse> {
    const { startsAt, endsAt } = this.period(dto.startsAt, dto.endsAt);
    const created = (
      await this.timeOff.create({
        doctor,
        startsAt,
        endsAt,
        reason: dto.reason ?? null,
        createdBy: new Types.ObjectId(actor.id),
      })
    ).toObject<TimeOffLean>();
    let cancelled: AppointmentResponse[];
    try {
      cancelled = await this.settleConflicts(
        actor,
        created,
        dto.cancelAppointments === true,
      );
    } catch (error) {
      await this.timeOff.deleteOne({ _id: created._id });
      throw error;
    }
    await this.audit.record(actor, {
      action: 'create',
      entity: 'doctor',
      ...(doctor ? { entityId: doctor } : {}),
      metadata: {
        [doctor ? 'timeOff' : 'clinicClosure']: {
          id: created._id.toString(),
          startsAt,
          endsAt,
        },
        cancelledAppointments: cancelled.length,
      },
    });
    return { ...toResponse(created), cancelledAppointments: cancelled };
  }

  /**
   * Moves or re-words a period. Appointments that now fall inside it are refused
   * (409) or cancelled, as on creation; the period is only changed once they are.
   */
  async update(
    actor: Actor,
    doctor: Types.ObjectId | null,
    timeOffId: string,
    dto: UpdateTimeOffDto,
  ): Promise<CreatedTimeOffResponse> {
    const current = isValidObjectId(timeOffId)
      ? await this.timeOff
          .findOne({ _id: timeOffId, doctor })
          .lean<TimeOffLean>()
      : null;
    if (!current) throw new NotFoundException('Time off not found');
    const { startsAt, endsAt } = this.period(
      dto.startsAt ?? current.startsAt.toISOString(),
      dto.endsAt ?? current.endsAt.toISOString(),
    );
    const next: TimeOffLean = {
      ...current,
      startsAt,
      endsAt,
      reason: dto.reason !== undefined ? dto.reason || null : current.reason,
    };
    // Checked before saving (and the booking side checks the saved period after).
    const cancelled = await this.settleConflicts(
      actor,
      next,
      dto.cancelAppointments === true,
    );
    const updated = await this.timeOff
      .findOneAndUpdate(
        { _id: current._id },
        { $set: { startsAt, endsAt, reason: next.reason } },
        { new: true },
      )
      .lean<TimeOffLean>();
    if (!updated) throw new NotFoundException('Time off not found');
    // A booking that slipped in between the check and the save.
    const late = await this.settleConflicts(actor, updated, true);
    await this.audit.record(actor, {
      action: 'update',
      entity: 'doctor',
      ...(doctor ? { entityId: doctor } : {}),
      metadata: {
        [doctor ? 'timeOff' : 'clinicClosure']: {
          id: timeOffId,
          startsAt,
          endsAt,
        },
        cancelledAppointments: cancelled.length + late.length,
      },
    });
    return {
      ...toResponse(updated),
      cancelledAppointments: [...cancelled, ...late],
    };
  }

  async remove(
    actor: Actor,
    doctor: Types.ObjectId | null,
    timeOffId: string,
  ): Promise<void> {
    const removed = isValidObjectId(timeOffId)
      ? await this.timeOff
          .findOneAndDelete({ _id: timeOffId, doctor })
          .lean<TimeOffLean>()
      : null;
    if (!removed) throw new NotFoundException('Time off not found');
    await this.audit.record(actor, {
      action: 'delete',
      entity: 'doctor',
      ...(doctor ? { entityId: doctor } : {}),
      metadata: { [doctor ? 'timeOff' : 'clinicClosure']: { id: timeOffId } },
    });
  }

  /** Clinic closures (public: patients see when the clinic is closed). */
  async listClosures(query: TimeOffQueryDto): Promise<TimeOffResponse[]> {
    return this.list(null, query);
  }

  private period(
    startsAtText: string,
    endsAtText: string,
  ): { startsAt: Date; endsAt: Date } {
    const startsAt = new Date(startsAtText);
    const endsAt = new Date(endsAtText);
    if (endsAt <= startsAt)
      throw new BadRequestException('endsAt must be after startsAt');
    if (endsAt.getTime() <= Date.now())
      throw new BadRequestException('The period has already ended');
    if (endsAt.getTime() - startsAt.getTime() > MAX_PERIOD_DAYS * 86400_000)
      throw new BadRequestException(
        `A period can be at most ${MAX_PERIOD_DAYS} days`,
      );
    return { startsAt, endsAt };
  }

  /**
   * Scheduled appointments inside the period: 409 listing them, or (with `cancel`)
   * cancelled with the patients told. Appointments that already started are history,
   * not conflicts.
   */
  private async settleConflicts(
    actor: Actor,
    period: TimeOffLean,
    cancel: boolean,
  ): Promise<AppointmentResponse[]> {
    const conflicts = await this.appointments.findScheduledBetween(
      period.doctor,
      new Date(Math.max(period.startsAt.getTime(), Date.now())),
      period.endsAt,
    );
    if (!conflicts.length) return [];
    if (!cancel)
      throw new ConflictException({
        message: `${conflicts.length} scheduled appointment(s) fall in this period. Move them first, or send cancelAppointments: true to cancel them and notify the patients.`,
        details: {
          conflicts: await this.appointments.toResponses(conflicts),
        },
      });
    return this.appointments.cancelForTimeOff(
      actor,
      conflicts,
      period.reason?.trim() ||
        (period.doctor
          ? SYSTEM_REASON.doctorUnavailable
          : SYSTEM_REASON.clinicClosed),
      period.doctor ? 'doctor_time_off' : 'clinic_closed',
    );
  }
}

function toResponse(t: TimeOffLean): TimeOffResponse {
  return {
    id: t._id.toString(),
    doctorId: t.doctor?.toString() ?? null,
    startsAt: t.startsAt,
    endsAt: t.endsAt,
    reason: t.reason ?? null,
    createdAt: t.createdAt,
  };
}

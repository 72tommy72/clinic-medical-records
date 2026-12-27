import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  StreamableFile,
} from '@nestjs/common';
import { concatMap, Subscription } from 'rxjs';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { DateTime } from 'luxon';
import { FilterQuery, Model, mongo, Types } from 'mongoose';
import type { Env } from '../../config/env';
import { FRONT_DESK_ROLES, Role } from '../../common/constants/role.enum';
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
import { AuditService } from '../audit/audit.service';
import { DoctorsService } from '../doctors/doctors.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PatientsService } from '../patients/patients.service';
import {
  AppointmentResponse,
  DaySlotsResponse,
  QueueEntryResponse,
  QueueResponse,
} from './dto/appointment.response';
import { CreateAppointmentDto } from './dto/create-appointment.dto';
import {
  ListAppointmentsQueryDto,
  QueueQueryDto,
} from './dto/list-appointments-query.dto';
import {
  CancelAppointmentDto,
  UpdateAppointmentDto,
} from './dto/update-appointment.dto';
import {
  ACTIVE_STATUSES,
  CARE_STATUSES,
  Appointment,
  AppointmentStatus,
  slotKeyFor,
} from './schemas/appointment.schema';
import { DoctorTimeOff } from './schemas/doctor-time-off.schema';
import { findSlot, Slot, slotsForDate, windowAt } from './slots.util';
import { ScheduleEventsService } from '../doctors/schedule-events.service';
import { BranchesService } from '../branches/branches.service';
import { UsersService } from '../users/users.service';
import { QueueEventsService } from './queue-events.service';
import { ClinicSettingsService } from '../settings/clinic-settings.service';
import type {
  DoctorRescheduleMode,
  RescheduleMode,
} from '../settings/reschedule-mode';
import { batches, csvDateTime, csvFile } from '../../common/csv/csv';
import { SYSTEM_REASON } from '../../common/i18n/system-reasons';

export type AppointmentLean = Appointment & { _id: Types.ObjectId };

/** Whose queue: one doctor, one branch, both, or neither (everyone). */
export interface QueueScope {
  doctor: Types.ObjectId | null;
  branch: Types.ObjectId | null;
}

const isDuplicateKey = (error: unknown) =>
  error instanceof mongo.MongoServerError && error.code === 11000;

@Injectable()
export class AppointmentsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AppointmentsService.name);
  private readonly zone: string;
  private readonly cutoffMs: number;
  /** How far ahead appointments can be booked (BOOKING_HORIZON_DAYS). */
  private readonly horizonDays: number;
  private scheduleChanges?: Subscription;

  constructor(
    @InjectModel(Appointment.name)
    private readonly appointments: Model<Appointment>,
    @InjectModel(DoctorTimeOff.name)
    private readonly timeOff: Model<DoctorTimeOff>,
    private readonly doctors: DoctorsService,
    private readonly patients: PatientsService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly branches: BranchesService,
    private readonly users: UsersService,
    private readonly queueEvents: QueueEventsService,
    private readonly clinicSettings: ClinicSettingsService,
    private readonly scheduleEvents: ScheduleEventsService,
    config: ConfigService<Env, true>,
  ) {
    this.zone = config.get('APP_TIMEZONE', { infer: true });
    this.cutoffMs =
      config.get('CANCELLATION_CUTOFF_HOURS', { infer: true }) * 3600_000;
    this.horizonDays = config.get('BOOKING_HORIZON_DAYS', { infer: true });
  }

  onModuleInit(): void {
    // One change at a time, in order: two quick edits of the hours can't interleave.
    this.scheduleChanges = this.scheduleEvents.changed
      .pipe(
        concatMap((change) =>
          this.followScheduleBranches(change.doctorId, change).catch(
            (error: unknown) => {
              this.logger.error(
                `Could not update upcoming appointments of doctor ${change.doctorId.toString()} after a schedule change`,
                error instanceof Error ? error.stack : String(error),
              );
            },
          ),
        ),
      )
      .subscribe();
  }

  onModuleDestroy(): void {
    this.scheduleChanges?.unsubscribe();
  }

  /** Upcoming scheduled appointments at a branch (a branch in use can't be closed). */
  upcomingAtBranch(branchId: string): Promise<number> {
    return this.appointments.countDocuments({
      branch: new Types.ObjectId(branchId),
      status: AppointmentStatus.Scheduled,
      startsAt: { $gte: new Date() },
      ...NOT_DELETED,
    });
  }

  /**
   * After a doctor's weekly hours change, each upcoming appointment takes the branch of
   * the window it now falls in, and its patient is told when the place changed.
   * Appointments outside the new hours keep theirs (the desk reschedules them).
   */
  async followScheduleBranches(
    doctorId: Types.ObjectId,
    options: { cancelOutside?: boolean; actor?: Actor } = {},
  ): Promise<number> {
    const doctor = await this.doctors.getById(doctorId.toString());
    const upcoming = await this.appointments
      .find({
        doctor: doctor._id,
        status: AppointmentStatus.Scheduled,
        startsAt: { $gte: new Date() },
        ...NOT_DELETED,
      })
      .select('patient doctor startsAt branch')
      .lean<AppointmentLean[]>();
    let moved = 0;
    const outside: AppointmentLean[] = [];
    for (const appointment of upcoming) {
      const window = windowAt(appointment.startsAt, this.zone, doctor.schedule);
      if (!window) {
        outside.push(appointment);
        continue;
      }
      const branch = window.branch ?? null;
      if (String(branch) === String(appointment.branch ?? null)) continue;
      const updated = await this.appointments
        .findOneAndUpdate(
          {
            _id: appointment._id,
            status: AppointmentStatus.Scheduled,
            startsAt: appointment.startsAt,
          },
          { $set: { branch, branchChangedAt: new Date() } },
          { new: true },
        )
        .lean<AppointmentLean>();
      if (!updated) continue;
      moved++;
      this.queueEvents.changed(appointment, updated);
      if (branch) await this.notifications.appointmentPlaceChanged(updated);
    }
    if (moved)
      this.logger.log(
        `Moved ${moved} upcoming appointment(s) of doctor ${doctorId.toString()} to their window's branch`,
      );
    if (options.cancelOutside && options.actor && outside.length)
      await this.cancelForTimeOff(
        options.actor,
        outside,
        SYSTEM_REASON.scheduleChanged,
        'schedule_changed',
      );
    return moved;
  }

  // ── Slots ──────────────────────────────────────────────────────────────────

  async daySlots(doctorId: string, date: string): Promise<DaySlotsResponse> {
    const doctor = await this.doctors.getById(doctorId);
    if (!doctor.active) throw new NotFoundException('Doctor not found');
    const slots = slotsForDate(
      date,
      this.zone,
      doctor.schedule,
      doctor.slotMinutes,
    );
    let booked = new Set<number>();
    const dayStart = DateTime.fromISO(date, { zone: this.zone }).startOf('day');
    const away = dayStart.isValid
      ? await this.timeOffBetween(
          doctor._id,
          dayStart.toJSDate(),
          dayStart.plus({ days: 1 }).toJSDate(),
        )
      : [];
    if (slots.length) {
      const taken = await this.appointments
        .find({
          doctor: doctor._id,
          slotKey: { $exists: true },
          startsAt: {
            $gte: slots[0].startsAt,
            $lte: slots[slots.length - 1].startsAt,
          },
        })
        .select('startsAt')
        .lean();
      booked = new Set(taken.map((a) => a.startsAt.getTime()));
    }
    const now = Date.now();
    const branches = await this.branches.summaries(slots.map((s) => s.branch));
    return {
      doctorId,
      date,
      timezone: this.zone,
      slotMinutes: doctor.slotMinutes,
      slots: slots.map((s) => {
        const unavailableReason =
          s.startsAt.getTime() <= now
            ? ('past' as const)
            : booked.has(s.startsAt.getTime())
              ? ('booked' as const)
              : away.some((t) => t.startsAt < s.endsAt && t.endsAt > s.startsAt)
                ? ('time_off' as const)
                : null;
        return {
          startsAt: s.startsAt,
          endsAt: s.endsAt,
          available: unavailableReason === null,
          unavailableReason,
          branch: s.branch ? (branches.get(s.branch.toString()) ?? null) : null,
        };
      }),
      away: away.map((t) => ({
        startsAt: t.startsAt,
        endsAt: t.endsAt,
        kind: t.doctor ? ('doctor' as const) : ('clinic' as const),
      })),
    };
  }

  // ── Booking and lifecycle ──────────────────────────────────────────────────

  async book(
    actor: Actor,
    dto: CreateAppointmentDto,
  ): Promise<AppointmentResponse> {
    const patientId = await this.resolveBookingPatient(actor, dto.patientId);
    const doctor = await this.doctors.getById(dto.doctorId);
    if (!doctor.active)
      throw new BadRequestException(
        'This doctor is not accepting appointments',
      );

    const slot = this.validateSlot(
      new Date(dto.startsAt),
      doctor.schedule,
      doctor.slotMinutes,
    );
    await this.assertDoctorAvailable(doctor._id, slot);
    await this.assertPatientFree(patientId, slot);

    let created: AppointmentLean;
    try {
      const doc = await this.appointments.create({
        patient: new Types.ObjectId(patientId),
        doctor: doctor._id,
        startsAt: slot.startsAt,
        endsAt: slot.endsAt,
        status: AppointmentStatus.Scheduled,
        reason: dto.reason ?? null,
        slotKey: slotKeyFor(doctor._id, slot.startsAt),
        branch: slot.branch,
        createdBy: new Types.ObjectId(actor.id),
        createdByRole: actor.role,
      });
      created = doc.toObject<AppointmentLean>();
    } catch (error) {
      if (isDuplicateKey(error))
        throw new ConflictException('This slot is no longer available');
      throw error;
    }
    // Time off may have been added between the check above and the insert.
    if (await this.overlapsTimeOff(doctor._id, slot)) {
      await this.appointments.deleteOne({ _id: created._id });
      throw new BadRequestException('The doctor is not available at this time');
    }
    await this.audit.record(actor, {
      action: 'create',
      entity: 'appointment',
      entityId: created._id,
      patientId,
    });
    this.queueEvents.changed(created);
    await this.notifications.appointmentBooked(created);
    return this.toResponse(created);
  }

  private listFilter(
    actor: Actor,
    query: ListAppointmentsQueryDto,
  ): FilterQuery<Appointment> {
    const filter: FilterQuery<Appointment> = {
      ...NOT_DELETED,
      ...this.scope(actor),
    };
    if (FRONT_DESK_ROLES.includes(actor.role) && query.doctorId)
      filter.doctor = new Types.ObjectId(query.doctorId);
    if (actor.role !== Role.Patient && query.patientId) {
      filter.patient = new Types.ObjectId(query.patientId);
    }
    if (query.status?.length) filter.status = { $in: query.status };
    if (query.branchId) filter.branch = new Types.ObjectId(query.branchId);
    if (query.from || query.to)
      filter.startsAt = dateRange(query.from, query.to, this.zone);
    return filter;
  }

  /** The appointment book of a list query as CSV (front desk and admins). */
  async exportCsv(
    actor: Actor,
    query: ListAppointmentsQueryDto,
  ): Promise<StreamableFile> {
    const filter = this.listFilter(actor, query);
    await this.audit.record(actor, {
      action: 'export',
      entity: 'appointment',
      patientId: filter.patient as Types.ObjectId | undefined,
      metadata: { csv: 'appointments', from: query.from, to: query.to },
    });
    const cursor = this.appointments
      .find(filter)
      .sort({ startsAt: query.order === 'desc' ? -1 : 1, _id: 1 })
      .lean<AppointmentLean>()
      .cursor() as AsyncIterable<AppointmentLean>;
    const zone = this.zone;
    const toResponses = (rows: AppointmentLean[]) => this.toResponses(rows);
    async function* rows() {
      for await (const batch of batches(cursor))
        for (const a of await toResponses(batch))
          yield [
            csvDateTime(a.startsAt, zone),
            csvDateTime(a.endsAt, zone),
            a.doctor.name,
            a.doctor.specialization,
            a.patient.name,
            a.branch?.name ?? '',
            a.status,
            a.reason ?? '',
            a.bookedBy ?? '',
            csvDateTime(a.checkedInAt, zone),
            a.cancellationReason ?? '',
          ];
    }
    return csvFile(
      'appointments.csv',
      [
        'Starts',
        'Ends',
        'Doctor',
        'Specialization',
        'Patient',
        'Branch',
        'Status',
        'Reason',
        'Booked by',
        'Checked in',
        'Cancellation reason',
      ],
      rows(),
    );
  }

  async list(
    actor: Actor,
    query: ListAppointmentsQueryDto,
  ): Promise<Paginated<AppointmentResponse>> {
    const filter = this.listFilter(actor, query);
    const direction = query.order === 'desc' ? -1 : 1;
    const [rows, total] = await Promise.all([
      this.appointments
        .find(filter)
        .sort({ startsAt: direction, _id: direction })
        .skip(skipFor(query.page, query.limit))
        .limit(query.limit)
        .lean<AppointmentLean[]>(),
      this.appointments.countDocuments(filter),
    ]);
    await this.audit.record(actor, {
      action: 'list',
      entity: 'appointment',
      patientId: filter.patient as Types.ObjectId | undefined,
      metadata: { from: query.from, to: query.to, status: query.status },
    });
    return buildPage(
      await this.toResponses(rows),
      total,
      query.page,
      query.limit,
    );
  }

  async get(actor: Actor, id: string): Promise<AppointmentResponse> {
    const appointment = await this.getVisible(actor, id);
    await this.audit.record(actor, {
      action: 'read',
      entity: 'appointment',
      entityId: appointment._id,
      patientId: appointment.patient,
    });
    return this.toResponse(appointment);
  }

  /** Reschedule to another free slot and/or edit the reason (patient owner or admin). */
  async update(
    actor: Actor,
    id: string,
    dto: UpdateAppointmentDto,
  ): Promise<AppointmentResponse> {
    const appointment = await this.getVisible(actor, id);
    this.assertScheduled(appointment);
    this.assertPatientCanStillChange(actor, appointment);

    const $set: Partial<Appointment> = {};
    if (dto.reason !== undefined) $set.reason = dto.reason;
    if (dto.startsAt !== undefined) {
      const doctor = await this.doctors.getById(appointment.doctor.toString());
      const slot = this.validateSlot(
        new Date(dto.startsAt),
        doctor.schedule,
        doctor.slotMinutes,
      );
      if (slot.startsAt.getTime() !== appointment.startsAt.getTime()) {
        const mode = await this.rescheduleModeFor(doctor);
        if (mode !== 'same_booking') {
          return this.rebookAppointment(
            actor,
            appointment,
            slot,
            mode,
            dto.reason,
          );
        }
        await this.assertDoctorAvailable(appointment.doctor, slot);
        await this.assertPatientFree(
          appointment.patient.toString(),
          slot,
          appointment._id,
        );
        $set.startsAt = slot.startsAt;
        $set.endsAt = slot.endsAt;
        $set.slotKey = slotKeyFor(appointment.doctor, slot.startsAt);
        $set.reminderSentAt = null;
        $set.branch = slot.branch;
        // A check-in holds for the day it was made: moved to another day, the patient
        // is expected again (moved later the same day, they are still waiting).
        if (
          appointment.checkedInAt &&
          this.clinicDay(slot.startsAt) !== this.clinicDay(appointment.startsAt)
        ) {
          $set.checkedInAt = null;
          $set.checkedInBy = null;
        }
      }
    }

    let updated: AppointmentLean | null;
    try {
      updated = await this.appointments
        .findOneAndUpdate(
          {
            _id: appointment._id,
            status: AppointmentStatus.Scheduled,
            ...NOT_DELETED,
          },
          { $set },
          { new: true },
        )
        .lean<AppointmentLean>();
    } catch (error) {
      if (isDuplicateKey(error))
        throw new ConflictException('This slot is no longer available');
      throw error;
    }
    if (!updated)
      throw new ConflictException(
        'The appointment changed; reload and try again',
      );
    if (
      $set.startsAt &&
      (await this.overlapsTimeOff(updated.doctor, {
        startsAt: updated.startsAt,
        endsAt: updated.endsAt,
      }))
    ) {
      await this.undoReschedule(updated, appointment);
      throw new BadRequestException('The doctor is not available at this time');
    }
    await this.audit.record(actor, {
      action: 'update',
      entity: 'appointment',
      entityId: updated._id,
      patientId: updated.patient,
      metadata: dto.startsAt ? { rescheduledTo: updated.startsAt } : undefined,
    });
    this.queueEvents.changed(appointment, updated);
    if (updated.startsAt.getTime() !== appointment.startsAt.getTime()) {
      await this.notifications.appointmentRescheduled(
        updated,
        appointment.startsAt,
      );
      if (actor.role === Role.Patient)
        await this.notifications.patientChangedAppointment(updated, {
          kind: 'rescheduled',
          previousStartsAt: appointment.startsAt,
        });
    }
    return this.toResponse(updated);
  }

  /**
   * Patients before the cut-off; the appointment's doctor, receptionists and admins at
   * any time. Frees the slot. When the clinic cancels, the patient is notified.
   */
  /** The doctor's own setting, else the clinic default. */
  private async rescheduleModeFor(doctor: {
    rescheduleMode?: DoctorRescheduleMode;
  }): Promise<RescheduleMode> {
    const own = doctor.rescheduleMode;
    if (own && own !== 'inherit') return own;
    return this.clinicSettings.rescheduleMode();
  }

  /**
   * A reschedule that issues a new booking: the new one is made first, so a failure
   * leaves the patient holding the appointment they already had. The old one is closed
   * as rescheduled rather than cancelled, so the patient is not told twice.
   */
  private async rebookAppointment(
    actor: Actor,
    appointment: AppointmentLean,
    slot: Slot,
    mode: RescheduleMode,
    reason?: string,
  ): Promise<AppointmentResponse> {
    const created = await this.book(actor, {
      doctorId: appointment.doctor.toString(),
      startsAt: slot.startsAt.toISOString(),
      reason: reason ?? appointment.reason ?? undefined,
    } as CreateAppointmentDto);

    const priority = mode === 'priority_new_booking';
    const fresh = await this.appointments
      .findByIdAndUpdate(
        created.id,
        {
          $set: {
            priority,
            rescheduledFrom: appointment._id,
          },
        },
        { new: true },
      )
      .lean<AppointmentLean>();

    await this.appointments.updateOne(
      { _id: appointment._id, status: AppointmentStatus.Scheduled },
      {
        $set: {
          status: AppointmentStatus.Cancelled,
          cancelledAt: new Date(),
          cancelledBy: new Types.ObjectId(actor.id),
          cancellationReason: SYSTEM_REASON.rescheduled,
        },
      },
    );
    await this.audit.record(actor, {
      action: 'update',
      entity: 'appointment',
      entityId: appointment._id,
      patientId: appointment.patient.toString(),
      metadata: {
        rescheduledTo: created.id,
        mode,
      },
    });
    this.queueEvents.changed(appointment);

    const response = await this.toResponse(fresh ?? appointment);
    return {
      ...response,
      reschedule: {
        mode,
        previousAppointmentId: appointment._id.toString(),
      },
    };
  }

  async cancel(
    actor: Actor,
    id: string,
    dto: CancelAppointmentDto,
  ): Promise<AppointmentResponse> {
    const appointment = await this.getVisible(actor, id);
    this.assertScheduled(appointment);
    this.assertPatientCanStillChange(actor, appointment);
    const updated = await this.transition(appointment, {
      $set: {
        status: AppointmentStatus.Cancelled,
        cancelledAt: new Date(),
        cancelledBy: new Types.ObjectId(actor.id),
        cancelledByRole: actor.role,
        cancellationReason: dto.reason ?? null,
      },
      $unset: { slotKey: 1 },
    });
    await this.audit.record(actor, {
      action: 'cancel',
      entity: 'appointment',
      entityId: updated._id,
      patientId: updated.patient,
    });
    this.queueEvents.changed(updated);
    if (actor.role !== Role.Patient) {
      await this.notifications.appointmentCancelled(
        updated,
        dto.reason ?? null,
      );
    } else {
      await this.notifications.patientChangedAppointment(updated, {
        kind: 'cancelled',
      });
    }
    return this.toResponse(updated);
  }

  async complete(actor: Actor, id: string): Promise<AppointmentResponse> {
    const appointment = await this.getForClinician(actor, id);
    const updated = await this.transition(appointment, {
      $set: { status: AppointmentStatus.Completed, completedAt: new Date() },
    });
    await this.audit.record(actor, {
      action: 'complete',
      entity: 'appointment',
      entityId: updated._id,
      patientId: updated.patient,
    });
    this.queueEvents.changed(updated);
    return this.toResponse(updated);
  }

  async markNoShow(actor: Actor, id: string): Promise<AppointmentResponse> {
    const appointment = await this.getForClinician(actor, id);
    if (appointment.checkedInAt)
      throw new ConflictException(
        'The patient checked in: record the visit or cancel the appointment instead',
      );
    const updated = await this.transition(
      appointment,
      { $set: { status: AppointmentStatus.NoShow } },
      { checkedInAt: null }, // a check-in made meanwhile wins
    );
    await this.audit.record(actor, {
      action: 'no_show',
      entity: 'appointment',
      entityId: updated._id,
      patientId: updated.patient,
    });
    this.queueEvents.changed(updated);
    return this.toResponse(updated);
  }

  // ── Arrival and the waiting queue ──────────────────────────────────────────

  /** Front desk: the patient has arrived. Only on the day of the appointment. */
  async checkIn(actor: Actor, id: string): Promise<AppointmentResponse> {
    const appointment = await this.getVisible(actor, id);
    this.assertScheduled(appointment);
    if (this.clinicDay(appointment.startsAt) !== this.clinicDay(new Date()))
      throw new BadRequestException(
        'Patients can be checked in on the day of their appointment only',
      );
    const updated = await this.appointments
      .findOneAndUpdate(
        {
          _id: appointment._id,
          status: AppointmentStatus.Scheduled,
          checkedInAt: null,
          ...NOT_DELETED,
        },
        {
          $set: {
            checkedInAt: new Date(),
            checkedInBy: new Types.ObjectId(actor.id),
          },
        },
        { new: true },
      )
      .lean<AppointmentLean>();
    if (!updated)
      throw new ConflictException('The patient is already checked in');
    await this.audit.record(actor, {
      action: 'check_in',
      entity: 'appointment',
      entityId: updated._id,
      patientId: updated.patient,
    });
    this.queueEvents.changed(updated);
    return this.toResponse(updated);
  }

  /** Front desk: undo a check-in made by mistake. */
  async undoCheckIn(actor: Actor, id: string): Promise<AppointmentResponse> {
    const appointment = await this.getVisible(actor, id);
    this.assertScheduled(appointment);
    const updated = await this.appointments
      .findOneAndUpdate(
        {
          _id: appointment._id,
          status: AppointmentStatus.Scheduled,
          checkedInAt: { $ne: null },
          ...NOT_DELETED,
        },
        { $set: { checkedInAt: null, checkedInBy: null } },
        { new: true },
      )
      .lean<AppointmentLean>();
    if (!updated) throw new ConflictException('The patient is not checked in');
    await this.audit.record(actor, {
      action: 'update',
      entity: 'appointment',
      entityId: updated._id,
      patientId: updated.patient,
      metadata: { checkIn: 'undone' },
    });
    this.queueEvents.changed(updated);
    return this.toResponse(updated);
  }

  /**
   * Today's queue: patients who arrived (in appointment order), those still expected,
   * and how many were seen. Doctors get their own; the front desk any doctor, any
   * branch or all (a receptionist assigned to a branch gets that branch by default).
   */
  async queue(actor: Actor, query: QueueQueryDto): Promise<QueueResponse> {
    const scope = await this.queueScope(actor, query);
    const result = await this.queueFor(scope);
    await this.audit.record(actor, {
      action: 'list',
      entity: 'appointment',
      metadata: {
        queue: result.date,
        doctorId: result.doctorId,
        branchId: result.branchId,
      },
    });
    return result;
  }

  /** Which queue the caller may see, from their role and the filters they passed. */
  async queueScope(actor: Actor, query: QueueQueryDto): Promise<QueueScope> {
    if (actor.role === Role.Doctor)
      return { doctor: this.oid(actor.doctorId), branch: null };
    if (!FRONT_DESK_ROLES.includes(actor.role))
      throw new ForbiddenException(
        'You do not have permission to perform this action',
      );
    let branch: Types.ObjectId | null = null;
    if (query.branchId && query.branchId !== 'all')
      branch = new Types.ObjectId(query.branchId);
    else if (
      !query.branchId &&
      !query.doctorId &&
      actor.role === Role.Receptionist
    )
      branch = (await this.users.findById(actor.id))?.branch ?? null;
    return {
      doctor: query.doctorId ? this.oid(query.doctorId) : null,
      branch,
    };
  }

  /** The queue of a scope (no audit: the live stream calls it on every change). */
  async queueFor(scope: QueueScope): Promise<QueueResponse> {
    const start = DateTime.now().setZone(this.zone).startOf('day');
    const filter: FilterQuery<Appointment> = {
      startsAt: {
        $gte: start.toJSDate(),
        $lt: start.plus({ days: 1 }).toJSDate(),
      },
      ...NOT_DELETED,
      ...(scope.doctor ? { doctor: scope.doctor } : {}),
      ...(scope.branch ? { branch: scope.branch } : {}),
    };
    const [scheduled, doneToday] = await Promise.all([
      this.appointments
        .find({ ...filter, status: AppointmentStatus.Scheduled })
        .sort({ priority: -1, startsAt: 1, _id: 1 })
        .limit(500)
        .lean<AppointmentLean[]>(),
      this.appointments.countDocuments({
        ...filter,
        status: {
          $in: [AppointmentStatus.Completed, AppointmentStatus.NoShow],
        },
      }),
    ]);
    const responses = await this.toResponses(scheduled);
    const now = Date.now();
    const entries: QueueEntryResponse[] = responses.map((r) => ({
      ...r,
      waitingMinutes: r.checkedInAt
        ? Math.max(0, Math.floor((now - r.checkedInAt.getTime()) / 60_000))
        : null,
      late: !r.checkedInAt && r.startsAt.getTime() < now,
    }));
    return {
      date: start.toISODate()!,
      timezone: this.zone,
      doctorId: scope.doctor?.toString() ?? null,
      branchId: scope.branch?.toString() ?? null,
      waiting: entries.filter((e) => e.checkedInAt),
      expected: entries.filter((e) => !e.checkedInAt),
      doneToday,
    };
  }

  /** Admin only. The record is kept (restorable) but hidden, and its slot is freed. */
  async softDelete(actor: Actor, id: string): Promise<void> {
    const deleted = await this.appointments.findOneAndUpdate(
      { _id: this.oid(id), ...NOT_DELETED },
      {
        $set: {
          deletedAt: new Date(),
          deletedBy: new Types.ObjectId(actor.id),
        },
        $unset: { slotKey: 1 },
      },
    );
    if (!deleted) throw new NotFoundException('Appointment not found');
    this.queueEvents.changed(deleted);
    await this.audit.record(actor, {
      action: 'delete',
      entity: 'appointment',
      entityId: deleted._id,
      patientId: deleted.patient,
    });
    // An upcoming appointment that disappears is, for the patient, a cancellation.
    if (
      deleted.status === AppointmentStatus.Scheduled &&
      deleted.startsAt.getTime() > Date.now()
    )
      await this.notifications.appointmentCancelled(
        deleted,
        SYSTEM_REASON.clinicCancelled,
      );
  }

  // ── Time off ───────────────────────────────────────────────────────────────

  /** The doctor's time off and the clinic's closures that overlap [from, to). */
  timeOffBetween(
    doctor: Types.ObjectId,
    from: Date,
    to: Date,
  ): Promise<
    Array<{ doctor: Types.ObjectId | null; startsAt: Date; endsAt: Date }>
  > {
    return this.timeOff
      .find({
        doctor: { $in: [doctor, null] },
        startsAt: { $lt: to },
        endsAt: { $gt: from },
      })
      .select('doctor startsAt endsAt')
      .sort({ startsAt: 1 })
      .lean();
  }

  /**
   * Scheduled appointments of a doctor (null: of every doctor) that overlap
   * [from, to), soonest first.
   */
  findScheduledBetween(
    doctor: Types.ObjectId | null,
    from: Date,
    to: Date,
  ): Promise<AppointmentLean[]> {
    return this.appointments
      .find({
        ...(doctor ? { doctor } : {}),
        status: AppointmentStatus.Scheduled,
        startsAt: { $lt: to },
        endsAt: { $gt: from },
        ...NOT_DELETED,
      })
      .sort({ startsAt: 1 })
      .lean<AppointmentLean[]>();
  }

  /** A doctor's scheduled appointments from now on, soonest first. */
  upcomingForDoctor(doctor: Types.ObjectId): Promise<AppointmentLean[]> {
    return this.appointments
      .find({
        doctor,
        status: AppointmentStatus.Scheduled,
        startsAt: { $gte: new Date() },
        ...NOT_DELETED,
      })
      .sort({ startsAt: 1 })
      .limit(500)
      .lean<AppointmentLean[]>();
  }

  /**
   * Cancels appointments for a reason of the clinic's (the doctor is away, left, or
   * their hours changed), notifying each patient. Appointments that changed meanwhile
   * (already cancelled or completed) are skipped.
   */
  async cancelForTimeOff(
    actor: Actor,
    appointments: AppointmentLean[],
    reason: string,
    cause:
      | 'doctor_time_off'
      | 'doctor_unavailable'
      | 'schedule_changed'
      | 'clinic_closed' = 'doctor_time_off',
  ): Promise<AppointmentResponse[]> {
    const cancelled: AppointmentLean[] = [];
    for (const appointment of appointments) {
      const updated = await this.appointments
        .findOneAndUpdate(
          {
            _id: appointment._id,
            status: AppointmentStatus.Scheduled,
            ...NOT_DELETED,
          },
          {
            $set: {
              status: AppointmentStatus.Cancelled,
              cancelledAt: new Date(),
              cancelledBy: new Types.ObjectId(actor.id),
              cancelledByRole: actor.role,
              cancellationReason: reason,
            },
            $unset: { slotKey: 1 },
          },
          { new: true },
        )
        .lean<AppointmentLean>();
      if (!updated) continue;
      cancelled.push(updated);
      this.queueEvents.changed(updated);
      await this.audit.record(actor, {
        action: 'cancel',
        entity: 'appointment',
        entityId: updated._id,
        patientId: updated.patient,
        metadata: { reason: cause },
      });
      await this.notifications.appointmentCancelled(updated, reason);
    }
    return this.toResponses(cancelled);
  }

  // ── Used by visits, patient records, reminders, statistics and trash ───────

  /** A doctor treats a patient with a scheduled or completed appointment between them. */
  async hasCareRelation(doctorId: string, patientId: string): Promise<boolean> {
    if (!isValidObjectId(doctorId) || !isValidObjectId(patientId)) return false;
    const found = await this.appointments.exists({
      doctor: new Types.ObjectId(doctorId),
      patient: new Types.ObjectId(patientId),
      status: { $in: CARE_STATUSES },
      ...NOT_DELETED,
    });
    return found !== null;
  }

  /** patientId → start of their next scheduled appointment (optionally with one doctor). */
  async nextAppointmentDates(
    patientIds: Types.ObjectId[],
    doctorId?: string,
  ): Promise<Map<string, Date>> {
    const now = new Date();
    const found = await Promise.all(
      patientIds.map((patient) =>
        this.appointments
          .findOne({
            patient,
            status: AppointmentStatus.Scheduled,
            startsAt: { $gt: now },
            ...(doctorId ? { doctor: new Types.ObjectId(doctorId) } : {}),
            ...NOT_DELETED,
          })
          .sort({ startsAt: 1 })
          .select('patient startsAt')
          .lean(),
      ),
    );
    return new Map(
      found.flatMap((a) => (a ? [[a.patient.toString(), a.startsAt]] : [])),
    );
  }

  /** A patient's appointments, newest first (for the record export). */
  async listForPatient(
    patient: Types.ObjectId,
    limit: number,
  ): Promise<AppointmentResponse[]> {
    const rows = await this.appointments
      .find({ patient, ...NOT_DELETED })
      .sort({ startsAt: -1, _id: -1 })
      .limit(limit)
      .lean<AppointmentLean[]>();
    return this.toResponses(rows);
  }

  async patientIdsForDoctor(doctorId: string): Promise<Types.ObjectId[]> {
    return this.appointments.distinct('patient', {
      doctor: new Types.ObjectId(doctorId),
      status: { $in: CARE_STATUSES },
      ...NOT_DELETED,
    });
  }

  async findActiveById(id: string): Promise<AppointmentLean | null> {
    if (!isValidObjectId(id)) return null;
    return this.appointments
      .findOne({ _id: id, ...NOT_DELETED })
      .lean<AppointmentLean>();
  }

  /** Marks a scheduled appointment completed; returns false if it wasn't scheduled any more. */
  async markCompletedIfScheduled(id: Types.ObjectId): Promise<boolean> {
    const updated = await this.appointments
      .findOneAndUpdate(
        { _id: id, status: AppointmentStatus.Scheduled, ...NOT_DELETED },
        {
          $set: {
            status: AppointmentStatus.Completed,
            completedAt: new Date(),
          },
        },
        { new: true },
      )
      .lean<AppointmentLean>();
    if (updated) this.queueEvents.changed(updated);
    return updated !== null;
  }

  /** Compensation when creating the visit failed after the appointment was completed. */
  async revertCompleted(id: Types.ObjectId): Promise<void> {
    const reverted = await this.appointments
      .findOneAndUpdate(
        { _id: id, status: AppointmentStatus.Completed },
        { $set: { status: AppointmentStatus.Scheduled, completedAt: null } },
        { new: true },
      )
      .lean<AppointmentLean>();
    if (reverted) this.queueEvents.changed(reverted);
  }

  findDueForReminder(from: Date, to: Date): Promise<AppointmentLean[]> {
    return this.appointments
      .find({
        status: AppointmentStatus.Scheduled,
        startsAt: { $gte: from, $lt: to },
        reminderSentAt: null,
        ...NOT_DELETED,
      })
      .lean<AppointmentLean[]>();
  }

  /** Atomically claims the reminder, so two app instances never send it twice. */
  async claimReminder(id: Types.ObjectId): Promise<boolean> {
    const result = await this.appointments.updateOne(
      { _id: id, reminderSentAt: null },
      { $set: { reminderSentAt: new Date() } },
    );
    return result.modifiedCount === 1;
  }

  releaseReminder(id: Types.ObjectId) {
    return this.appointments.updateOne(
      { _id: id },
      { $set: { reminderSentAt: null } },
    );
  }

  /** The reminder's phone and push copies went out (not sent again on a retry). */
  markReminderPhoneSent(id: Types.ObjectId) {
    return this.appointments.updateOne(
      { _id: id },
      { $set: { reminderPhoneSentAt: new Date() } },
    );
  }

  findForStats(from: Date, to: Date, branchId?: string) {
    return this.appointments
      .find({
        startsAt: { $gte: from, $lt: to },
        ...(branchId ? { branch: new Types.ObjectId(branchId) } : {}),
        ...NOT_DELETED,
      })
      .select('doctor patient status startsAt branch')
      .lean<
        Pick<
          AppointmentLean,
          '_id' | 'doctor' | 'patient' | 'status' | 'startsAt' | 'branch'
        >[]
      >();
  }

  // ── Trash (admin) ──────────────────────────────────────────────────────────

  /** Ids of records in the trash since before `cutoff` (the retention job). */
  async idsDeletedBefore(
    cutoff: Date,
    limit: number,
  ): Promise<Types.ObjectId[]> {
    const rows = await this.appointments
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
  ): Promise<Paginated<AppointmentResponse & DeletionInfo>> {
    const filter = { deletedAt: { $ne: null } };
    const [rows, total] = await Promise.all([
      this.appointments
        .find(filter)
        .sort({ deletedAt: -1 })
        .skip(skipFor(page, limit))
        .limit(limit)
        .lean<AppointmentLean[]>(),
      this.appointments.countDocuments(filter),
    ]);
    return buildPage(
      withDeletionInfo(await this.toResponses(rows), rows),
      total,
      page,
      limit,
    );
  }

  async restore(actor: Actor, id: string): Promise<AppointmentResponse> {
    const appointment = await this.appointments
      .findOne({ _id: this.oid(id), deletedAt: { $ne: null } })
      .lean<AppointmentLean>();
    if (!appointment)
      throw new NotFoundException('Deleted appointment not found');
    const $set: Record<string, unknown> = { deletedAt: null, deletedBy: null };
    const active = (ACTIVE_STATUSES as readonly string[]).includes(
      appointment.status,
    );
    if (appointment.status === AppointmentStatus.Scheduled) {
      // A scheduled appointment comes back only if it can still take place.
      if (appointment.endsAt.getTime() <= Date.now())
        throw new ConflictException(
          'This appointment is in the past; it can only be restored once it is no longer scheduled',
        );
      if (await this.overlapsTimeOff(appointment.doctor, appointment))
        throw new ConflictException(
          'The doctor is away (or the clinic is closed) at this time',
        );
    }
    if (active) {
      $set.slotKey = slotKeyFor(appointment.doctor, appointment.startsAt);
    }
    let restored: AppointmentLean | null;
    try {
      restored = await this.appointments
        .findByIdAndUpdate(appointment._id, { $set }, { new: true })
        .lean<AppointmentLean>();
    } catch (error) {
      if (isDuplicateKey(error)) {
        throw new ConflictException(
          'The slot is now taken by another appointment',
        );
      }
      throw error;
    }
    await this.audit.record(actor, {
      action: 'restore',
      entity: 'appointment',
      entityId: appointment._id,
      patientId: appointment.patient,
    });
    this.queueEvents.changed(restored!);
    return this.toResponse(restored!);
  }

  async purge(actor: Actor, id: string): Promise<void> {
    const removed = await this.appointments.findOneAndDelete({
      _id: this.oid(id),
      deletedAt: { $ne: null },
    });
    if (!removed) throw new NotFoundException('Deleted appointment not found');
    await this.audit.record(actor, {
      action: 'purge',
      entity: 'appointment',
      entityId: removed._id,
      patientId: removed.patient,
    });
  }

  // ── Mapping ────────────────────────────────────────────────────────────────

  async toResponse(appointment: AppointmentLean): Promise<AppointmentResponse> {
    return (await this.toResponses([appointment]))[0];
  }

  async toResponses(rows: AppointmentLean[]): Promise<AppointmentResponse[]> {
    const [doctors, patients, branches] = await Promise.all([
      this.doctors.summaries(rows.map((r) => r.doctor)),
      this.patients.contactSummaries(rows.map((r) => r.patient)),
      this.branches.summaries(rows.map((r) => r.branch)),
    ]);
    return rows.map((a) => ({
      id: a._id.toString(),
      patient: patients.get(a.patient.toString()) ?? {
        id: a.patient.toString(),
        name: 'Unknown',
        medicalRecordNumber: null,
        phone: null,
        gender: null,
        dateOfBirth: null,
      },
      doctor: doctors.get(a.doctor.toString()) ?? {
        id: a.doctor.toString(),
        name: 'Unknown',
        specialization: '',
      },
      startsAt: a.startsAt,
      endsAt: a.endsAt,
      status: a.status,
      reason: a.reason ?? null,
      bookedBy: (a.createdByRole as AppointmentResponse['bookedBy']) ?? null,
      cancelledAt: a.cancelledAt ?? null,
      cancelledBy: a.cancelledByRole
        ? a.cancelledByRole === Role.Patient
          ? ('patient' as const)
          : ('clinic' as const)
        : null,
      cancellationReason: a.cancellationReason ?? null,
      completedAt: a.completedAt ?? null,
      checkedInAt: a.checkedInAt ?? null,
      branch: a.branch ? (branches.get(a.branch.toString()) ?? null) : null,
      branchChangedAt: a.branchChangedAt ?? null,
      createdAt: a.createdAt,
      updatedAt: a.updatedAt,
    }));
  }

  // ── Rules ──────────────────────────────────────────────────────────────────

  /** Patients see their own, doctors theirs, admins and receptionists everything. */
  private scope(actor: Actor): FilterQuery<Appointment> {
    if (actor.role === Role.Patient)
      return { patient: this.oid(actor.patientId) };
    if (actor.role === Role.Doctor) return { doctor: this.oid(actor.doctorId) };
    if (FRONT_DESK_ROLES.includes(actor.role)) return {};
    throw new ForbiddenException(
      'You do not have permission to perform this action',
    );
  }

  /** Appointments outside the caller's scope answer 404, not 403, so ids can't be probed. */
  private async getVisible(actor: Actor, id: string): Promise<AppointmentLean> {
    const appointment = isValidObjectId(id)
      ? await this.appointments
          .findOne({ _id: id, ...NOT_DELETED, ...this.scope(actor) })
          .lean<AppointmentLean>()
      : null;
    if (!appointment) throw new NotFoundException('Appointment not found');
    return appointment;
  }

  private async getForClinician(
    actor: Actor,
    id: string,
  ): Promise<AppointmentLean> {
    if (actor.role !== Role.Doctor && actor.role !== Role.Admin)
      throw new ForbiddenException('Only the doctor can do this');
    const appointment = await this.getVisible(actor, id);
    this.assertScheduled(appointment);
    if (appointment.startsAt.getTime() > Date.now()) {
      throw new BadRequestException('The appointment has not started yet');
    }
    return appointment;
  }

  private async resolveBookingPatient(
    actor: Actor,
    requested?: string,
  ): Promise<string> {
    if (actor.role === Role.Patient) {
      if (!actor.patientId)
        throw new ForbiddenException('No patient profile for this account');
      return actor.patientId;
    }
    if (FRONT_DESK_ROLES.includes(actor.role)) {
      if (!requested)
        throw new BadRequestException(
          'patientId is required when staff book for a patient',
        );
      if (!(await this.patients.exists(requested)))
        throw new NotFoundException('Patient not found');
      return requested;
    }
    throw new ForbiddenException('Doctors cannot book appointments');
  }

  private validateSlot(
    startsAt: Date,
    schedule: Parameters<typeof findSlot>[2],
    slotMinutes: number,
  ): Slot {
    if (Number.isNaN(startsAt.getTime()))
      throw new BadRequestException('Invalid startsAt');
    const now = Date.now();
    if (startsAt.getTime() <= now)
      throw new BadRequestException('Choose a slot in the future');
    if (startsAt.getTime() > now + this.horizonDays * 86400_000) {
      throw new BadRequestException(
        `Appointments can be booked up to ${this.horizonDays} days ahead`,
      );
    }
    const slot = findSlot(startsAt, this.zone, schedule, slotMinutes);
    if (!slot)
      throw new BadRequestException(
        'The doctor has no slot starting at this time',
      );
    return slot;
  }

  private async overlapsTimeOff(
    doctor: Types.ObjectId,
    slot: { startsAt: Date; endsAt: Date },
  ): Promise<boolean> {
    const away = await this.timeOff.exists({
      doctor: { $in: [doctor, null] },
      startsAt: { $lt: slot.endsAt },
      endsAt: { $gt: slot.startsAt },
    });
    return away !== null;
  }

  private async assertDoctorAvailable(
    doctor: Types.ObjectId,
    slot: Slot,
  ): Promise<void> {
    if (await this.overlapsTimeOff(doctor, slot))
      throw new BadRequestException('The doctor is not available at this time');
  }

  /**
   * A reschedule landed in time off that was added at the same moment: move it back.
   * If the old slot was taken meanwhile, the appointment is cancelled (and the patient
   * told) rather than left inside the doctor's absence.
   */
  private async undoReschedule(
    moved: AppointmentLean,
    previous: AppointmentLean,
  ): Promise<void> {
    try {
      await this.appointments.updateOne(
        { _id: moved._id },
        {
          $set: {
            startsAt: previous.startsAt,
            endsAt: previous.endsAt,
            branch: previous.branch ?? null,
            slotKey: slotKeyFor(previous.doctor, previous.startsAt),
          },
        },
      );
    } catch (error) {
      if (!isDuplicateKey(error)) throw error;
      const cancelled = await this.appointments
        .findOneAndUpdate(
          { _id: moved._id, status: AppointmentStatus.Scheduled },
          {
            $set: {
              status: AppointmentStatus.Cancelled,
              cancelledAt: new Date(),
              cancellationReason: SYSTEM_REASON.doctorUnavailable,
            },
            $unset: { slotKey: 1 },
          },
          { new: true },
        )
        .lean<AppointmentLean>();
      if (cancelled)
        await this.notifications.appointmentCancelled(
          cancelled,
          SYSTEM_REASON.doctorUnavailable,
        );
    }
  }

  private async assertPatientFree(
    patientId: string,
    slot: Slot,
    except?: Types.ObjectId,
  ) {
    const clash = await this.appointments.exists({
      patient: new Types.ObjectId(patientId),
      slotKey: { $exists: true },
      startsAt: { $lt: slot.endsAt },
      endsAt: { $gt: slot.startsAt },
      ...(except ? { _id: { $ne: except } } : {}),
    });
    if (clash)
      throw new ConflictException(
        'The patient already has an appointment at this time',
      );
  }

  private assertScheduled(appointment: AppointmentLean): void {
    if (appointment.status !== AppointmentStatus.Scheduled) {
      throw new ConflictException(
        `The appointment is already ${appointment.status}`,
      );
    }
  }

  private assertPatientCanStillChange(
    actor: Actor,
    appointment: AppointmentLean,
  ): void {
    if (
      actor.role === Role.Patient &&
      appointment.startsAt.getTime() - Date.now() < this.cutoffMs
    ) {
      throw new BadRequestException(
        'It is too late to change this appointment online; please contact the clinic',
      );
    }
  }

  private async transition(
    appointment: AppointmentLean,
    update: Record<string, unknown>,
    extraFilter: FilterQuery<Appointment> = {},
  ): Promise<AppointmentLean> {
    const updated = await this.appointments
      .findOneAndUpdate(
        {
          _id: appointment._id,
          status: AppointmentStatus.Scheduled,
          ...NOT_DELETED,
          ...extraFilter,
        },
        update,
        { new: true },
      )
      .lean<AppointmentLean>();
    if (!updated)
      throw new ConflictException(
        'The appointment changed; reload and try again',
      );
    return updated;
  }

  /** The calendar day of an instant in the clinic's timezone ("2026-10-16"). */
  private clinicDay(at: Date): string {
    return DateTime.fromJSDate(at, { zone: this.zone }).toISODate()!;
  }

  private oid(id: string | undefined): Types.ObjectId {
    if (!id || !isValidObjectId(id))
      throw new NotFoundException('Appointment not found');
    return new Types.ObjectId(id);
  }
}

import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DateTime } from 'luxon';
import type { Env } from '../../config/env';
import { parseInstant } from '../../common/mongo/date-range';
import { AppointmentsService } from '../appointments/appointments.service';
import { AppointmentStatus } from '../appointments/schemas/appointment.schema';
import { DoctorsService } from '../doctors/doctors.service';
import { MedicalVisitsService } from '../medical-visits/medical-visits.service';
import { PatientsService } from '../patients/patients.service';
import { StatsQueryDto } from './dto/admin.dto';
import {
  BranchStats,
  DayStats,
  DoctorStats,
  StatsResponse,
} from './dto/stats.response';
import { BranchesService } from '../branches/branches.service';

const MAX_RANGE_DAYS = 366;

/**
 * Operational numbers for the admin dashboard. Appointments in the range are read
 * with a narrow projection and bucketed per clinic-local day in code, which keeps
 * day boundaries correct for the clinic's timezone.
 */
@Injectable()
export class StatsService {
  private readonly zone: string;

  constructor(
    private readonly appointments: AppointmentsService,
    private readonly visits: MedicalVisitsService,
    private readonly patients: PatientsService,
    private readonly doctors: DoctorsService,
    private readonly branches: BranchesService,
    config: ConfigService<Env, true>,
  ) {
    this.zone = config.get('APP_TIMEZONE', { infer: true });
  }

  async stats(query: StatsQueryDto): Promise<StatsResponse> {
    const to = query.to ? parseInstant(query.to, this.zone) : new Date();
    const from = query.from
      ? parseInstant(query.from, this.zone)
      : new Date(to.getTime() - 30 * 86400_000);
    if (from >= to) throw new BadRequestException('from must be before to');
    if (to.getTime() - from.getTime() > MAX_RANGE_DAYS * 86400_000) {
      throw new BadRequestException(
        `The range can be at most ${MAX_RANGE_DAYS} days`,
      );
    }

    const [rows, newPatients] = await Promise.all([
      this.appointments.findForStats(from, to, query.branchId),
      this.patients.countCreatedBetween(from, to),
    ]);
    // A branch's visits are those of its appointments (walk-in visits have no branch).
    const visits = await this.visits.countCreatedBetween(
      from,
      to,
      query.branchId ? rows.map((r) => r._id) : undefined,
    );

    const empty = () => ({
      total: 0,
      scheduled: 0,
      completed: 0,
      cancelled: 0,
      noShow: 0,
    });
    const totals = empty();
    const byDay = new Map<string, ReturnType<typeof empty>>();
    const byDoctor = new Map<string, ReturnType<typeof empty>>();
    const byBranch = new Map<string, ReturnType<typeof empty>>();
    const bump = (
      bucket: ReturnType<typeof empty>,
      status: AppointmentStatus,
    ) => {
      bucket.total++;
      if (status === AppointmentStatus.Scheduled) bucket.scheduled++;
      if (status === AppointmentStatus.Completed) bucket.completed++;
      if (status === AppointmentStatus.Cancelled) bucket.cancelled++;
      if (status === AppointmentStatus.NoShow) bucket.noShow++;
    };

    for (const a of rows) {
      const day = DateTime.fromJSDate(a.startsAt, {
        zone: this.zone,
      }).toISODate()!;
      const doctor = a.doctor.toString();
      if (!byDay.has(day)) byDay.set(day, empty());
      if (!byDoctor.has(doctor)) byDoctor.set(doctor, empty());
      bump(totals, a.status);
      bump(byDay.get(day)!, a.status);
      bump(byDoctor.get(doctor)!, a.status);
      const branch = a.branch?.toString() ?? 'none';
      if (!byBranch.has(branch)) byBranch.set(branch, empty());
      bump(byBranch.get(branch)!, a.status);
    }

    const [summaries, branchNames] = await Promise.all([
      this.doctors.summaries(rows.map((r) => r.doctor)),
      this.branches.summaries(rows.map((r) => r.branch)),
    ]);
    const branches: BranchStats[] = [...byBranch.entries()]
      .map(([id, s]) => ({
        branch: id === 'none' ? null : (branchNames.get(id) ?? null),
        total: s.total,
        completed: s.completed,
        cancelled: s.cancelled,
        noShow: s.noShow,
      }))
      .sort((a, b) => b.total - a.total);
    const days: DayStats[] = [...byDay.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, s]) => ({ date, ...s }));
    const doctors: DoctorStats[] = [...byDoctor.entries()]
      .map(([id, s]) => ({
        doctor: summaries.get(id) ?? {
          id,
          name: 'Unknown',
          specialization: '',
        },
        total: s.total,
        completed: s.completed,
        cancelled: s.cancelled,
        noShow: s.noShow,
      }))
      .sort((a, b) => b.total - a.total);

    const attended = totals.completed + totals.noShow;
    return {
      from,
      to,
      timezone: this.zone,
      branchId: query.branchId ?? null,
      totals: {
        appointments: totals.total,
        scheduled: totals.scheduled,
        completed: totals.completed,
        cancelled: totals.cancelled,
        noShow: totals.noShow,
        visits,
        newPatients,
      },
      rates: {
        cancellation: totals.total ? round(totals.cancelled / totals.total) : 0,
        noShow: attended ? round(totals.noShow / attended) : 0,
      },
      byDay: days,
      byDoctor: doctors,
      byBranch: branches,
    };
  }
}

const round = (n: number) => Math.round(n * 1000) / 1000;

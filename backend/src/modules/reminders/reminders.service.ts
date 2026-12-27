import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SchedulerRegistry } from '@nestjs/schedule';
import { CronJob } from 'cron';
import { DateTime } from 'luxon';
import type { Env } from '../../config/env';
import { AppointmentsService } from '../appointments/appointments.service';
import { DoctorsService } from '../doctors/doctors.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PatientsService } from '../patients/patients.service';
import { UsersService } from '../users/users.service';

export interface ReminderRunResult {
  due: number;
  sent: number;
  skipped: number;
  failed: number;
}

/**
 * Once a day (REMINDER_CRON, clinic timezone) reminds patients of tomorrow's
 * appointments by email, phone message and push. Each reminder is claimed atomically
 * before sending, so several app instances never send duplicates; a failed email is
 * released for retry without sending the phone and push copies again.
 */
@Injectable()
export class RemindersService implements OnModuleInit {
  private readonly logger = new Logger(RemindersService.name);
  private readonly zone: string;

  constructor(
    private readonly appointments: AppointmentsService,
    private readonly patients: PatientsService,
    private readonly doctors: DoctorsService,
    private readonly users: UsersService,
    private readonly notifications: NotificationsService,
    private readonly scheduler: SchedulerRegistry,
    private readonly config: ConfigService<Env, true>,
  ) {
    this.zone = config.get('APP_TIMEZONE', { infer: true });
  }

  onModuleInit(): void {
    if (!this.config.get('REMINDERS_ENABLED', { infer: true })) return;
    const job = CronJob.from({
      cronTime: this.config.get('REMINDER_CRON', { infer: true }),
      timeZone: this.zone,
      onTick: () => {
        this.sendTomorrowsReminders().catch((error: unknown) =>
          this.logger.error('Reminder run failed', error as Error),
        );
      },
    });
    this.scheduler.addCronJob('appointment-reminders', job);
    job.start();
  }

  /** Reminds for every scheduled appointment on the next calendar day (clinic time). */
  async sendTomorrowsReminders(
    now: Date = new Date(),
  ): Promise<ReminderRunResult> {
    const tomorrow = DateTime.fromJSDate(now, { zone: this.zone })
      .plus({ days: 1 })
      .startOf('day');
    return this.sendReminders(
      tomorrow.toJSDate(),
      tomorrow.plus({ days: 1 }).toJSDate(),
    );
  }

  async sendReminders(from: Date, to: Date): Promise<ReminderRunResult> {
    const due = await this.appointments.findDueForReminder(from, to);
    const result: ReminderRunResult = {
      due: due.length,
      sent: 0,
      skipped: 0,
      failed: 0,
    };
    if (!due.length) return result;

    const patients = await this.patients.findByIds(due.map((a) => a.patient));
    const recipients = await this.users.findReminderRecipients(
      patients.map((p) => p.user),
    );
    const userByPatient = new Map(
      patients.map((p) => [
        p._id.toString(),
        recipients.find((u) => u._id.equals(p.user)),
      ]),
    );
    const doctorRows = await this.doctors.findByIds(due.map((a) => a.doctor));
    const activeDoctors = new Set(
      doctorRows.filter((d) => d.active).map((d) => d._id.toString()),
    );
    const doctors = await this.doctors.summaries(due.map((a) => a.doctor));

    for (const appointment of due) {
      const user = userByPatient.get(appointment.patient.toString());
      // No reminder for a doctor who no longer works here (blocked meanwhile).
      if (!user || !activeDoctors.has(appointment.doctor.toString())) {
        result.skipped++;
        continue;
      }
      if (!(await this.appointments.claimReminder(appointment._id))) {
        result.skipped++; // another instance got it first
        continue;
      }
      const delivered = await this.notifications.appointmentReminder(
        appointment,
        user,
        doctors.get(appointment.doctor.toString())?.name ?? '',
        { skipPhoneAndPush: appointment.reminderPhoneSentAt != null },
      );
      // The phone and push copies went out: a retry for a failed email won't resend them.
      if (
        !appointment.reminderPhoneSentAt &&
        (delivered.phone !== null || delivered.push)
      )
        await this.appointments.markReminderPhoneSent(appointment._id);
      if (delivered.email === false) {
        result.failed++;
        await this.appointments.releaseReminder(appointment._id);
      } else {
        result.sent++;
      }
    }
    this.logger.log(`Appointment reminders: ${JSON.stringify(result)}`);
    return result;
  }
}

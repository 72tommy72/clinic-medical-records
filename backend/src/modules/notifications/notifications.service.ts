import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Types } from 'mongoose';
import type { Env } from '../../config/env';
import {
  formatDate,
  formatDateTime,
  Lang,
  toLang,
} from '../../common/i18n/i18n';
import { formatMoney } from '../../common/i18n/money';
import { localizeReason } from '../../common/i18n/system-reasons';
import {
  appointmentBookedTemplate,
  appointmentCancelledTemplate,
  appointmentReminderTemplate,
  appointmentPlaceChangedTemplate,
  appointmentRescheduledTemplate,
  balanceDueTemplate,
  invoiceVoidedTemplate,
  paymentReceivedTemplate,
  paymentRefundedTemplate,
  resultsReadyTemplate,
  smsBilling,
  smsText,
  type StaffAlert,
  staffAlertTemplate,
  staffAlertText,
  twoFactorChangedTemplate,
} from '../../infrastructure/mail/mail-templates';
import { MailService } from '../../infrastructure/mail/mail.service';
import {
  PushMessage,
  PushService,
} from '../../infrastructure/push/push.service';
import { SmsService } from '../../infrastructure/sms/sms.service';
import {
  WhatsAppMessage,
  WhatsAppService,
} from '../../infrastructure/whatsapp/whatsapp.service';
import { BranchesService } from '../branches/branches.service';
import type { BranchSummary } from '../branches/dto/branch.response';
import { DoctorsService } from '../doctors/doctors.service';
import { PatientsService } from '../patients/patients.service';
import { PhoneChannel } from '../users/schemas/user.schema';
import type { UserLean } from '../users/users.mapper';
import { UsersService } from '../users/users.service';
import { DevicesService } from './devices.service';
import { pushText } from './push-texts';

/** The parts of an appointment a notification needs. */
export interface AppointmentRef {
  _id?: Types.ObjectId;
  patient: Types.ObjectId;
  doctor: Types.ObjectId;
  startsAt: Date;
  branch?: Types.ObjectId | null;
}

interface Recipient {
  user: UserLean;
  lang: Lang;
}

/** One notice on every channel; each channel sends only what it was given. */
interface Outgoing {
  email?: { subject: string; html: string; text: string };
  sms?: string;
  whatsapp?: WhatsAppMessage;
  push?: PushMessage;
}

/** What went out: null when a channel had nothing to send or was skipped. */
export interface Delivered {
  email: boolean | null;
  phone: boolean | null;
  push: boolean;
}

/** An invoice as the billing notices need it. */
interface InvoiceRef {
  id?: Types.ObjectId;
  patient: Types.ObjectId;
  number: string;
  currency: string;
}

/**
 * Tells patients about appointments, payments and results by email, by a phone
 * message (SMS or WhatsApp, as the patient prefers and the clinic offers) and by push
 * notification on the phones where they are signed in. Recipients are looked up
 * before the caller's response is sent, and a failed lookup only skips the message;
 * delivery itself is not awaited and never throws, so a slow provider can't hold up
 * or fail the request that triggered it.
 */
@Injectable()
export class NotificationsService {
  private readonly clinicName: string;
  private readonly zone: string;
  private readonly defaultLang: Lang;
  private readonly cutoffHours: number;
  private readonly defaultPhoneChannel: PhoneChannel;
  private readonly frontendUrl: string;
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly mail: MailService,
    private readonly sms: SmsService,
    private readonly whatsapp: WhatsAppService,
    private readonly push: PushService,
    private readonly devices: DevicesService,
    private readonly users: UsersService,
    private readonly patients: PatientsService,
    private readonly doctors: DoctorsService,
    private readonly branches: BranchesService,
    config: ConfigService<Env, true>,
  ) {
    this.clinicName = config.get('CLINIC_NAME', { infer: true });
    this.zone = config.get('APP_TIMEZONE', { infer: true });
    this.defaultLang = config.get('DEFAULT_LANGUAGE', { infer: true });
    this.cutoffHours = config.get('CANCELLATION_CUTOFF_HOURS', {
      infer: true,
    });
    this.defaultPhoneChannel = config.get('DEFAULT_PHONE_CHANNEL', {
      infer: true,
    });
    this.frontendUrl = config
      .get('FRONTEND_URL', { infer: true })
      .replace(/\/+$/, '');
  }

  langOf(user: Pick<UserLean, 'language'>): Lang {
    return toLang(user.language, this.defaultLang);
  }

  /** Channels the clinic has switched on (for GET /clinic). */
  channels() {
    return {
      sms: this.sms.isEnabled(),
      whatsapp: this.whatsapp.isEnabled(),
      push: this.push.isEnabled(),
      defaultPhoneChannel: this.defaultPhoneChannel,
    };
  }

  // ── Appointments ──────────────────────────────────────────────────────────

  async appointmentBooked(appointment: AppointmentRef): Promise<void> {
    const ctx = await this.appointmentContext(appointment);
    if (!ctx) return;
    const { to, doctorName, branch } = ctx;
    const when = this.when(appointment.startsAt, to.lang);
    this.deliver(to, {
      email: appointmentBookedTemplate(to.lang, {
        clinicName: this.clinicName,
        name: to.user.name,
        doctorName,
        when,
        cutoffHours: this.cutoffHours,
        location: this.location(branch),
      }),
      sms: smsText.booked(to.lang, {
        clinicName: this.clinicName,
        doctorName,
        when,
        branch: branch?.name,
      }),
      whatsapp: {
        event: 'appointment_booked',
        params: [this.clinicName, doctorName, when, this.place(branch)],
      },
      push: {
        ...pushText.booked(to.lang, { doctorName, when }),
        data: this.data('appointment', appointment._id),
      },
    });
  }

  /** Sent when the clinic (doctor, receptionist, admin) cancels, not when patients cancel their own. */
  async appointmentCancelled(
    appointment: AppointmentRef,
    reason: string | null,
  ): Promise<void> {
    const ctx = await this.appointmentContext(appointment);
    if (!ctx) return;
    const { to, doctorName } = ctx;
    const when = this.when(appointment.startsAt, to.lang);
    this.deliver(to, {
      email: appointmentCancelledTemplate(to.lang, {
        clinicName: this.clinicName,
        name: to.user.name,
        doctorName,
        when,
        reason: localizeReason(reason, to.lang),
      }),
      sms: smsText.cancelled(to.lang, {
        clinicName: this.clinicName,
        doctorName,
        when,
      }),
      whatsapp: {
        event: 'appointment_cancelled',
        params: [this.clinicName, doctorName, when],
      },
      push: {
        ...pushText.cancelled(to.lang, { doctorName, when }),
        data: this.data('appointment', appointment._id),
      },
    });
  }

  async appointmentRescheduled(
    appointment: AppointmentRef,
    previousStartsAt: Date,
  ): Promise<void> {
    const ctx = await this.appointmentContext(appointment);
    if (!ctx) return;
    const { to, doctorName, branch } = ctx;
    const when = this.when(appointment.startsAt, to.lang);
    this.deliver(to, {
      email: appointmentRescheduledTemplate(to.lang, {
        clinicName: this.clinicName,
        name: to.user.name,
        doctorName,
        previousWhen: this.when(previousStartsAt, to.lang),
        when,
        location: this.location(branch),
      }),
      sms: smsText.rescheduled(to.lang, {
        clinicName: this.clinicName,
        doctorName,
        when,
        branch: branch?.name,
      }),
      whatsapp: {
        event: 'appointment_rescheduled',
        params: [this.clinicName, doctorName, when, this.place(branch)],
      },
      push: {
        ...pushText.rescheduled(to.lang, { doctorName, when }),
        data: this.data('appointment', appointment._id),
      },
    });
  }

  /** Same time, another branch: the doctor's hours for that day moved there. */
  async appointmentPlaceChanged(appointment: AppointmentRef): Promise<void> {
    const ctx = await this.appointmentContext(appointment);
    if (!ctx?.branch) return;
    const { to, doctorName, branch } = ctx;
    const when = this.when(appointment.startsAt, to.lang);
    this.deliver(to, {
      email: appointmentPlaceChangedTemplate(to.lang, {
        clinicName: this.clinicName,
        name: to.user.name,
        doctorName,
        when,
        branchName: branch.name,
        location: this.location(branch),
      }),
      sms: smsText.placeChanged(to.lang, {
        clinicName: this.clinicName,
        doctorName,
        when,
        branch: branch.name,
      }),
      whatsapp: {
        event: 'appointment_place_changed',
        params: [this.clinicName, doctorName, when, this.place(branch)],
      },
      push: {
        ...pushText.placeChanged(to.lang, {
          doctorName,
          when,
          branchName: branch.name,
        }),
        data: this.data('appointment', appointment._id),
      },
    });
  }

  /**
   * The evening-before reminder, awaited so the reminder job knows what went out. A
   * retry after a failed email passes `skipPhoneAndPush` once the phone and push
   * copies were sent, so a mail outage doesn't text the patient again on every run.
   */
  async appointmentReminder(
    appointment: AppointmentRef,
    user: UserLean,
    doctorName: string,
    options: { skipPhoneAndPush?: boolean } = {},
  ): Promise<Delivered> {
    const to: Recipient = { user, lang: this.langOf(user) };
    const branch = await this.branchOf(appointment);
    const when = this.when(appointment.startsAt, to.lang);
    const skip = options.skipPhoneAndPush === true;
    return this.send(to, {
      email: appointmentReminderTemplate(to.lang, {
        clinicName: this.clinicName,
        name: user.name,
        doctorName,
        when,
        location: this.location(branch),
      }),
      ...(skip
        ? {}
        : {
            sms: smsText.reminder(to.lang, {
              clinicName: this.clinicName,
              doctorName,
              when,
              branch: branch?.name,
            }),
            whatsapp: {
              event: 'appointment_reminder' as const,
              params: [this.clinicName, doctorName, when, this.place(branch)],
            },
            push: {
              ...pushText.reminder(to.lang, { doctorName, when }),
              data: this.data('appointment', appointment._id),
            },
          }),
    });
  }

  // ── Billing ───────────────────────────────────────────────────────────────

  /** Receipt after a payment is recorded at the desk or by the payment gateway. */
  async paymentReceived(invoice: {
    id?: Types.ObjectId;
    patient: Types.ObjectId;
    number: string;
    currency: string;
    amount: number;
    balance: number;
  }): Promise<void> {
    // The payment is already saved: a failed lookup must not answer 500 (the desk would retry).
    const to = await this.patientRecipient(invoice.patient);
    if (!to) return;
    const amount = formatMoney(invoice.amount, invoice.currency, to.lang);
    const balance = formatMoney(invoice.balance, invoice.currency, to.lang);
    this.deliver(to, {
      email: paymentReceivedTemplate(to.lang, {
        clinicName: this.clinicName,
        name: to.user.name,
        invoiceNumber: invoice.number,
        amount,
        balance: invoice.balance > 0 ? balance : null,
      }),
      sms: smsBilling.paymentReceived(to.lang, {
        clinicName: this.clinicName,
        amount,
        number: invoice.number,
        balance: invoice.balance > 0 ? balance : null,
      }),
      whatsapp: {
        event: 'payment_received',
        params: [this.clinicName, amount, invoice.number, balance],
      },
      push: {
        ...pushText.paymentReceived(to.lang, {
          amount,
          number: invoice.number,
        }),
        data: this.data('invoice', invoice.id),
      },
    });
  }

  /** The insurer declined part of a claim: what it didn't cover and what is owed now. */
  async balanceDue(invoice: {
    id: Types.ObjectId;
    patient: Types.ObjectId;
    number: string;
    currency: string;
    declined: number;
    balance: number;
    insurer: string;
  }): Promise<void> {
    const to = await this.patientRecipient(invoice.patient);
    if (!to) return;
    const declined = formatMoney(invoice.declined, invoice.currency, to.lang);
    const balance = formatMoney(invoice.balance, invoice.currency, to.lang);
    this.deliver(to, {
      email: balanceDueTemplate(to.lang, {
        clinicName: this.clinicName,
        name: to.user.name,
        invoiceNumber: invoice.number,
        declined,
        balance,
        insurer: invoice.insurer,
      }),
      sms: smsBilling.balanceDue(to.lang, {
        clinicName: this.clinicName,
        amount: balance,
        number: invoice.number,
      }),
      whatsapp: {
        event: 'balance_due',
        params: [this.clinicName, balance, invoice.number],
      },
      push: {
        ...pushText.balanceDue(to.lang, {
          amount: balance,
          number: invoice.number,
        }),
        data: this.data('invoice', invoice.id),
      },
    });
  }

  /** Money given back to the patient (not corrections of mistaken payments). */
  async paymentRefunded(
    invoice: InvoiceRef & { amount: number },
  ): Promise<void> {
    const to = await this.patientRecipient(invoice.patient);
    if (!to) return;
    const amount = formatMoney(invoice.amount, invoice.currency, to.lang);
    this.deliver(to, {
      email: paymentRefundedTemplate(to.lang, {
        clinicName: this.clinicName,
        name: to.user.name,
        invoiceNumber: invoice.number,
        amount,
      }),
      sms: smsBilling.refunded(to.lang, {
        clinicName: this.clinicName,
        amount,
        number: invoice.number,
      }),
      whatsapp: {
        event: 'payment_refunded',
        params: [this.clinicName, amount, invoice.number],
      },
      push: {
        ...pushText.refunded(to.lang, { amount, number: invoice.number }),
        data: this.data('invoice', invoice.id),
      },
    });
  }

  /** The clinic cancelled an invoice the patient was told about. */
  async invoiceVoided(invoice: InvoiceRef): Promise<void> {
    const to = await this.patientRecipient(invoice.patient);
    if (!to) return;
    this.deliver(to, {
      email: invoiceVoidedTemplate(to.lang, {
        clinicName: this.clinicName,
        name: to.user.name,
        invoiceNumber: invoice.number,
      }),
      sms: smsBilling.voided(to.lang, {
        clinicName: this.clinicName,
        number: invoice.number,
      }),
      whatsapp: {
        event: 'invoice_voided',
        params: [this.clinicName, invoice.number],
      },
      push: {
        ...pushText.voided(to.lang, { number: invoice.number }),
        data: this.data('invoice', invoice.id),
      },
    });
  }

  // ── Staff ─────────────────────────────────────────────────────────────────

  /**
   * A critical value on tests the doctor ordered, entered by someone else (an admin or
   * the lab): email and push, without the patient's name or the value.
   */
  async criticalResult(order: {
    id: Types.ObjectId;
    doctor: Types.ObjectId;
    createdAt: Date;
  }): Promise<void> {
    await this.alertDoctor(order.doctor, (lang) => ({
      alert: {
        kind: 'criticalResult',
        ordered: this.day(order.createdAt, lang),
      },
      data: this.data('order', order.id),
      link: this.frontendUrl
        ? `${this.frontendUrl}/orders/${order.id.toString()}`
        : null,
    }));
  }

  /** All results of an urgent order are in (entered by someone other than its doctor). */
  async urgentResultsReady(order: {
    id: Types.ObjectId;
    doctor: Types.ObjectId;
    createdAt: Date;
  }): Promise<void> {
    await this.alertDoctor(order.doctor, (lang) => ({
      alert: {
        kind: 'urgentResultsReady',
        ordered: this.day(order.createdAt, lang),
      },
      data: this.data('order', order.id),
      link: this.frontendUrl
        ? `${this.frontendUrl}/orders/${order.id.toString()}`
        : null,
    }));
  }

  /**
   * A patient cancelled or moved their own appointment: the doctor is told (unless
   * they turned schedule alerts off).
   */
  async patientChangedAppointment(
    appointment: AppointmentRef,
    change:
      | { kind: 'cancelled' }
      | { kind: 'rescheduled'; previousStartsAt: Date },
  ): Promise<void> {
    const branch = await this.branchOf(appointment);
    await this.alertDoctor(
      appointment.doctor,
      (lang) => ({
        alert:
          change.kind === 'cancelled'
            ? {
                kind: 'patientCancelled',
                when: this.when(appointment.startsAt, lang),
                place: branch?.name ?? null,
              }
            : {
                kind: 'patientRescheduled',
                previousWhen: this.when(change.previousStartsAt, lang),
                when: this.when(appointment.startsAt, lang),
                place: branch?.name ?? null,
              },
        data: this.data('appointment', appointment._id),
        link: null,
      }),
      { scheduleAlert: true },
    );
  }

  // ── Results ───────────────────────────────────────────────────────────────

  /** Results are ready: says so, without any of the results themselves. */
  async resultsReady(order: {
    id: Types.ObjectId;
    patient: Types.ObjectId;
  }): Promise<void> {
    const to = await this.patientRecipient(order.patient);
    if (!to) return;
    this.deliver(to, {
      email: resultsReadyTemplate(to.lang, {
        clinicName: this.clinicName,
        name: to.user.name,
        link: this.frontendUrl
          ? `${this.frontendUrl}/results/${order.id.toString()}`
          : null,
      }),
      sms: smsBilling.resultsReady(to.lang, { clinicName: this.clinicName }),
      whatsapp: { event: 'results_ready', params: [this.clinicName] },
      push: {
        ...pushText.resultsReady(to.lang),
        data: this.data('results', order.id),
      },
    });
  }

  // ── Account ───────────────────────────────────────────────────────────────

  /** Security notice to the account owner (email only). */
  twoFactorChanged(user: UserLean, enabled: boolean): void {
    if (!user.email) return;
    void this.mail.send({
      to: user.email,
      ...twoFactorChangedTemplate(this.langOf(user), {
        clinicName: this.clinicName,
        name: user.name,
        enabled,
      }),
    });
  }

  // ── Delivery ──────────────────────────────────────────────────────────────

  /** Sends without holding up the caller (delivery never throws). */
  private deliver(to: Recipient, out: Outgoing): void {
    void this.send(to, out);
  }

  /**
   * Email, then the phone message — by the patient's channel, and by the other one
   * when that fails (WhatsApp down, a template not approved yet) — and push. Resolves
   * with what went out; never rejects.
   */
  private async send(to: Recipient, out: Outgoing): Promise<Delivered> {
    const { user, lang } = to;
    const delivered: Delivered = { email: null, phone: null, push: false };
    try {
      if (out.email && user.email)
        delivered.email = await this.mail.send({
          to: user.email,
          ...out.email,
        });
      const route = this.phoneRoute(user);
      if (route) {
        const sendBy = (channel: PhoneChannel): Promise<boolean> | null =>
          channel === PhoneChannel.WhatsApp
            ? out.whatsapp
              ? this.whatsapp.send(user.phone!, out.whatsapp, lang)
              : null
            : out.sms
              ? this.sms.send(user.phone!, out.sms)
              : null;
        const first = sendBy(route);
        if (first) delivered.phone = await first;
        if (delivered.phone !== true) {
          const other =
            route === PhoneChannel.WhatsApp
              ? PhoneChannel.Sms
              : PhoneChannel.WhatsApp;
          if (this.channelOn(other)) {
            const second = sendBy(other);
            if (second) delivered.phone = await second;
          }
        }
      }
      if (
        out.push &&
        this.push.isEnabled() &&
        (user.pushNotifications ?? true)
      ) {
        delivered.push = true;
        void this.pushToDevices(user._id, out.push);
      }
    } catch (error) {
      this.logger.error(
        `Notification delivery failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    return delivered;
  }

  private channelOn(channel: PhoneChannel): boolean {
    return channel === PhoneChannel.WhatsApp
      ? this.whatsapp.isEnabled()
      : this.sms.isEnabled();
  }

  /**
   * SMS or WhatsApp: the patient's choice (or the clinic's default) when that channel
   * is on, otherwise the other one; nothing when phone messages are off or there's no
   * number.
   */
  private phoneRoute(user: UserLean): PhoneChannel | null {
    if (!(user.smsNotifications ?? true) || !user.phone) return null;
    const preferred = user.phoneChannel ?? this.defaultPhoneChannel;
    const whatsapp = this.whatsapp.isEnabled();
    const sms = this.sms.isEnabled();
    if (preferred === PhoneChannel.WhatsApp)
      return whatsapp ? PhoneChannel.WhatsApp : sms ? PhoneChannel.Sms : null;
    return sms ? PhoneChannel.Sms : whatsapp ? PhoneChannel.WhatsApp : null;
  }

  /** Email and push to the doctor's account (staff alerts carry no clinical content). */
  private async alertDoctor(
    doctorId: Types.ObjectId,
    build: (lang: Lang) => {
      alert: StaffAlert;
      data: Record<string, string>;
      link: string | null;
    },
    options: { scheduleAlert?: boolean } = {},
  ): Promise<void> {
    try {
      const [doctor] = await this.doctors.findByIds([doctorId]);
      if (!doctor) return;
      const [user] = await this.users.findByIds([doctor.user]);
      if (!user || user.isBlocked) return;
      if (options.scheduleAlert && user.scheduleAlerts === false) return;
      const lang = this.langOf(user);
      const { alert, data, link } = build(lang);
      const { title, lines } = staffAlertText(lang, alert);
      this.deliver(
        { user, lang },
        {
          email: staffAlertTemplate(lang, {
            clinicName: this.clinicName,
            name: user.name,
            alert,
            link,
          }),
          push: { title, body: lines[0], data },
        },
      );
    } catch (error) {
      this.lookupFailed(error);
    }
  }

  private async pushToDevices(
    userId: Types.ObjectId,
    message: PushMessage,
  ): Promise<void> {
    try {
      const tokens = await this.devices.activeTokens(userId);
      for (const token of tokens) {
        if ((await this.push.send(token, message)) === 'invalid')
          await this.devices.forget(token);
      }
    } catch (error) {
      this.logger.error(
        `Push notifications skipped: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  // ── Lookups ───────────────────────────────────────────────────────────────

  private when(date: Date, lang: Lang): string {
    return formatDateTime(date, this.zone, lang);
  }

  /** "16 Oct 2026" / "١٦ أكتوبر ٢٠٢٦" with Western digits. */
  private day(date: Date, lang: Lang): string {
    return formatDate(date, this.zone, lang);
  }

  private data(type: string, id?: Types.ObjectId): Record<string, string> {
    return id ? { type, id: id.toString() } : { type };
  }

  /** "Nasr City — 12 Abbas El Akkad St." for emails. */
  private location(branch: BranchSummary | null): string | null {
    return branch ? `${branch.name} — ${branch.address}` : null;
  }

  /** WhatsApp parameters can't be empty: the branch, or the clinic itself. */
  private place(branch: BranchSummary | null): string {
    return this.location(branch) ?? this.clinicName;
  }

  private async branchOf(
    appointment: AppointmentRef,
  ): Promise<BranchSummary | null> {
    if (!appointment.branch) return null;
    try {
      return (
        (await this.branches.summaries([appointment.branch])).get(
          appointment.branch.toString(),
        ) ?? null
      );
    } catch (error) {
      this.lookupFailed(error);
      return null;
    }
  }

  /**
   * The patient, doctor and branch of an appointment, or null. A failed lookup is
   * logged and skips the message: it runs after the caller's change is saved, so it
   * must never fail the request.
   */
  private async appointmentContext(appointment: AppointmentRef): Promise<{
    to: Recipient;
    doctorName: string;
    branch: BranchSummary | null;
  } | null> {
    const to = await this.patientRecipient(appointment.patient);
    if (!to) return null;
    try {
      const [doctors, branch] = await Promise.all([
        this.doctors.summaries([appointment.doctor]),
        this.branchOf(appointment),
      ]);
      return {
        to,
        doctorName: doctors.get(appointment.doctor.toString())?.name ?? '',
        branch,
      };
    } catch (error) {
      this.lookupFailed(error);
      return null;
    }
  }

  private async patientRecipient(
    patientId: Types.ObjectId,
  ): Promise<Recipient | null> {
    try {
      const [patient] = await this.patients.findByIds([patientId]);
      if (!patient) return null;
      const [user] = await this.users.findByIds([patient.user]);
      return user && !user.isBlocked ? { user, lang: this.langOf(user) } : null;
    } catch (error) {
      this.lookupFailed(error);
      return null;
    }
  }

  private lookupFailed(error: unknown): void {
    this.logger.error(
      `Notification skipped, recipient lookup failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

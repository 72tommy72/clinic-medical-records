import { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { useFormatters, useI18n } from '../../lib/i18n';
import { useClinical } from '../../lib/clinical-i18n';
import { dayMonthYear, dayMonthYearTime } from './dates';
import { Detail, GhostButton, IconChip, PrimaryButton, StatusChip, Tag, type Tone } from '../../components/console';
import type { Appointment } from '../../lib/types';
import { errorText } from '../../lib/errors';

type Slot = {
  startsAt: string;
  endsAt: string;
  available: boolean;
  unavailableReason: string | null;
  branch: { name: string } | null;
};
type SlotsResponse = { doctorId: string; date: string; timezone: string; slotMinutes: number; slots: Slot[] };

const STATUS_TONE: Record<Appointment['status'], Tone> = {
  scheduled: 'blue',
  completed: 'teal',
  cancelled: 'slate',
  no_show: 'amber',
};

function todayIso() {
  return new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Africa/Cairo' }).format(new Date());
}

/** A centred console dialog: a scrim, a titled card, a scrolling body and a footer of actions. */
function Modal({
  title,
  subtitle,
  onClose,
  children,
  footer,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const { t } = useI18n();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4">
      <button aria-label={t('adm.apptAct.close')} className="absolute inset-0 bg-on-surface/35" onClick={onClose} type="button" />
      <div
        aria-modal="true"
        className="relative flex max-h-[88vh] w-full max-w-[560px] flex-col overflow-hidden rounded-t-2xl border border-outline-variant/60 bg-surface-container-lowest shadow-[0_18px_50px_rgba(19,27,46,0.22)] sm:rounded-2xl"
        role="dialog"
      >
        <div className="flex items-start justify-between gap-3 border-b border-outline-variant/60 px-4 py-3.5">
          <div className="min-w-0">
            <h2 className="font-title-md text-[16px] leading-6 font-semibold text-on-surface">{title}</h2>
            {subtitle && <p className="mt-0.5 font-caption text-[11px] text-on-surface-variant">{subtitle}</p>}
          </div>
          <button
            aria-label={t('adm.apptAct.close')}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-on-surface-variant transition-colors hover:bg-surface-container-low"
            onClick={onClose}
            type="button"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-4 py-3.5">{children}</div>
        {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-outline-variant/60 bg-surface-container-low px-4 py-3">{footer}</div>}
      </div>
    </div>
  );
}

/** The booking-source value the API stores, said in words. */
function useBookingSource() {
  const { t } = useI18n();
  const LABELS: Record<string, string> = {
    patient: t('adm.bookedBy.patient'),
    admin: t('adm.bookedBy.admin'),
    receptionist: t('adm.bookedBy.receptionist'),
    doctor: t('adm.bookedBy.doctor'),
  };
  return (value: string | null) => (value ? LABELS[value] ?? value.replace(/_/g, ' ') : t('adm.apptAct.notRecorded'));
}

/** The appointment in full, opened from a row's view action. */
export function AppointmentDrawer({
  appointment,
  onClose,
  onReschedule,
  onCancel,
}: {
  appointment: Appointment;
  onClose: () => void;
  onReschedule: () => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const f = useFormatters();
  const { tr, doctor: doctorName } = useClinical();
  const bookingSource = useBookingSource();
  const canAct = appointment.status === 'scheduled';
  // A booking cannot be made after the slot it books: if the stored stamp is not
  // before the start, show no booking time rather than assert an impossible one.
  const bookedAt =
    new Date(appointment.createdAt).getTime() < new Date(appointment.startsAt).getTime() ? appointment.createdAt : null;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button aria-label={t('adm.apptAct.close')} className="absolute inset-0 bg-on-surface/35" onClick={onClose} type="button" />
      <aside className="relative flex h-full w-full max-w-[460px] flex-col border-s border-outline-variant/60 bg-surface-container-lowest shadow-[-8px_0_28px_rgba(19,27,46,0.16)]">
        <div className="border-b border-outline-variant/60 px-4 py-3.5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-caption-bold text-[10px] uppercase tracking-[0.12em] text-on-surface-variant">{t('adm.apptAct.details')}</p>
              <p className="mt-0.5 truncate font-title-md text-[16px] leading-6 font-semibold text-on-surface">{tr(appointment.patient.name)}</p>
              <p className="mt-0.5 font-caption text-[11px] tabular-nums text-on-surface-variant">
                {dayMonthYearTime(f, appointment.startsAt)} – {f.time(appointment.endsAt)}
              </p>
            </div>
            <button
              aria-label={t('adm.apptAct.close')}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-on-surface-variant transition-colors hover:bg-surface-container-low"
              onClick={onClose}
              type="button"
            >
              <span className="material-symbols-outlined text-[20px]">close</span>
            </button>
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <StatusChip tone={STATUS_TONE[appointment.status]}>{t(`adm.status.${appointment.status}` as never)}</StatusChip>
            {appointment.branch && <Tag tone="slate">{tr(appointment.branch.name)}</Tag>}
          </div>
        </div>

        <div className="flex-1 space-y-1 overflow-y-auto px-4 py-3.5">
          <Detail label={t('adm.apptAct.patient')} value={tr(appointment.patient.name)} />
          <Detail label={t('adm.apptAct.phone')} value={<span className="ltr-value">{appointment.patient.phone ?? t('adm.noPhone')}</span>} />
          <Detail label={t('adm.apptAct.doctor')} value={doctorName(appointment.doctor.name)} />
          <Detail label={t('adm.apptAct.specialty')} value={tr(appointment.doctor.specialization)} />
          <Detail label={t('adm.apptAct.branch')} value={appointment.branch ? tr(appointment.branch.name) : t('adm.noBranch')} />
          {appointment.branch?.address && <Detail label={t('adm.apptAct.address')} value={<span dir="auto">{tr(appointment.branch.address)}</span>} />}
          <Detail label={t('adm.apptAct.when')} value={`${dayMonthYear(f, appointment.startsAt)} · ${f.time(appointment.startsAt)} – ${f.time(appointment.endsAt)}`} />
          <Detail label={t('adm.apptAct.reason')} value={appointment.reason ? tr(appointment.reason) : t('adm.apptAct.notRecorded')} />
          {bookedAt && <Detail label={t('adm.apptAct.booked')} value={dayMonthYearTime(f, bookedAt)} />}
          <Detail label={t('adm.apptAct.bookedBy')} value={bookingSource(appointment.bookedBy)} />
          <Detail
            label={t('adm.apptAct.checkedIn')}
            value={appointment.checkedInAt ? dayMonthYearTime(f, appointment.checkedInAt) : t('adm.apptAct.notRecorded')}
          />
          {appointment.status === 'completed' && (
            <Detail label={t('adm.apptAct.completedAt')} value={appointment.completedAt ? dayMonthYearTime(f, appointment.completedAt) : t('adm.apptAct.notRecorded')} />
          )}
          {(appointment.status === 'cancelled' || appointment.status === 'no_show') && (
            <Detail
              label={t('adm.apptAct.cancelledAt')}
              value={appointment.cancelledAt ? dayMonthYearTime(f, appointment.cancelledAt) : t('adm.apptAct.notRecorded')}
            />
          )}
          {appointment.cancellationReason && (
            <Detail label={t('adm.apptAct.cancelReason')} value={<span dir="auto">{appointment.cancellationReason}</span>} />
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-outline-variant/60 bg-surface-container-low px-4 py-3">
          {canAct ? (
            <>
              <GhostButton icon="event" onClick={onCancel}>
                {t('adm.apptAct.cancel')}
              </GhostButton>
              <PrimaryButton icon="event_repeat" onClick={onReschedule}>
                {t('adm.apptAct.reschedule')}
              </PrimaryButton>
            </>
          ) : (
            <p className="me-auto font-caption text-[11px] text-on-surface-variant">{t('adm.apptAct.notScheduled')}</p>
          )}
        </div>
      </aside>
    </div>
  );
}

/** Move an appointment to another free slot with the same doctor. */
export function RescheduleDialog({ appointment, onClose, onDone }: { appointment: Appointment; onClose: () => void; onDone: () => void }) {
  const { t, locale } = useI18n();
  const f = useFormatters();
  const { tr, doctor: doctorName } = useClinical();
  const tag = locale === 'ar' ? 'ar-EG' : 'en-GB';

  const days = useMemo(() => {
    const out: { iso: string; weekday: string; day: string; month: string }[] = [];
    const base = new Date(`${todayIso()}T00:00:00+02:00`);
    for (let index = 0; index < 14; index += 1) {
      const date = new Date(base.getTime() + index * 86_400_000);
      out.push({
        iso: new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Africa/Cairo' }).format(date),
        weekday: new Intl.DateTimeFormat(tag, { weekday: 'short', numberingSystem: 'latn', timeZone: 'Africa/Cairo' }).format(date),
        day: new Intl.DateTimeFormat(tag, { day: 'numeric', numberingSystem: 'latn', timeZone: 'Africa/Cairo' }).format(date),
        month: new Intl.DateTimeFormat(tag, { month: 'short', timeZone: 'Africa/Cairo' }).format(date),
      });
    }
    return out;
  }, [tag]);

  const [date, setDate] = useState(days[0]?.iso ?? todayIso());
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [selected, setSelected] = useState<Slot | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setSlots(null);
    setSelected(null);
    api
      .get<SlotsResponse>(`/doctors/${appointment.doctor.id}/slots`, { date })
      .then((res) => !cancelled && setSlots(res.slots ?? []))
      .catch(() => !cancelled && setSlots([]));
    return () => {
      cancelled = true;
    };
  }, [appointment.doctor.id, date]);

  const save = async () => {
    if (!selected) return;
    setSaving(true);
    setError(null);
    try {
      await api.patch<Appointment>(`/appointments/${appointment.id}`, { startsAt: selected.startsAt });
      onDone();
    } catch (err) {
      setError(errorText(t, err, t('adm.apptAct.failed')));
      setSaving(false);
    }
  };

  return (
    <Modal
      footer={
        <>
          <GhostButton icon="close" onClick={onClose}>{t('adm.apptAct.close')}</GhostButton>
          <PrimaryButton disabled={!selected || saving} icon="event_repeat" onClick={() => void save()}>
            {saving ? t('adm.apptAct.saving') : t('adm.apptAct.confirmMove')}
          </PrimaryButton>
        </>
      }
      onClose={onClose}
      subtitle={`${doctorName(appointment.doctor.name)} · ${tr(appointment.doctor.specialization)}`}
      title={t('adm.apptAct.rescheduleTitle')}
    >
      <div className="rounded-xl bg-surface-container-low px-3 py-2">
        <p className="font-caption-bold text-[10px] uppercase tracking-[0.1em] text-on-surface-variant">{t('adm.apptAct.currentSlot')}</p>
        <p className="mt-0.5 font-body-md text-body-md tabular-nums text-on-surface">
          {dayMonthYearTime(f, appointment.startsAt)} – {f.time(appointment.endsAt)}
        </p>
      </div>

      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-1">
        <p className="font-caption-bold text-[10px] uppercase tracking-[0.1em] text-on-surface-variant">{t('adm.apptAct.date')}</p>
        <p className="font-caption text-[11px] text-on-surface-variant">
          {days.find((day) => day.iso === date)?.weekday} {days.find((day) => day.iso === date)?.day}{' '}
          {days.find((day) => day.iso === date)?.month}
        </p>
      </div>
      <div className="mt-1.5 grid grid-cols-7 gap-1.5">
        {days.map((day) => (
          <button
            className={`flex h-12 flex-col items-center justify-center rounded-xl border transition-colors ${
              date === day.iso
                ? 'border-primary bg-primary-container text-on-primary'
                : 'border-outline-variant/60 bg-surface-container-lowest text-on-surface hover:bg-surface-container-low'
            }`}
            key={day.iso}
            onClick={() => setDate(day.iso)}
            title={`${day.weekday} ${day.day} ${day.month}`}
            type="button"
          >
            <span className="font-body-md text-body-md font-semibold tabular-nums">{day.day}</span>
            <span className="font-caption text-[10px] opacity-80">{day.month}</span>
          </button>
        ))}
      </div>

      <p className="mt-3 font-caption-bold text-[10px] uppercase tracking-[0.1em] text-on-surface-variant">{t('adm.apptAct.pickSlot')}</p>
      {slots === null && <p className="mt-2 font-caption text-[11px] text-on-surface-variant">{t('adm.apptAct.loadingSlots')}</p>}
      {slots !== null && slots.filter((slot) => slot.available).length === 0 && (
        <p className="mt-2 rounded-lg bg-surface-container-low px-3 py-2 font-caption text-[11px] text-on-surface-variant">{t('adm.apptAct.noSlots')}</p>
      )}
      {slots !== null && slots.some((slot) => slot.available) && (
        <div className="mt-1.5 grid grid-cols-3 gap-1.5 sm:grid-cols-4">
          {slots.map((slot) => {
            const active = selected?.startsAt === slot.startsAt;
            return (
              <button
                className={`h-9 rounded-lg border font-caption-bold text-[11px] tabular-nums transition-colors ${
                  active
                    ? 'border-primary bg-primary-container text-on-primary'
                    : slot.available
                      ? 'border-outline-variant/60 bg-surface-container-lowest text-on-surface hover:bg-surface-container-low'
                      : 'cursor-not-allowed border-transparent bg-surface-container-high/60 text-on-surface-variant/50 line-through'
                }`}
                disabled={!slot.available}
                key={slot.startsAt}
                onClick={() => setSelected(slot)}
                title={slot.unavailableReason ?? undefined}
                type="button"
              >
                {f.time(slot.startsAt)}
              </button>
            );
          })}
        </div>
      )}

      {error && <p className="mt-3 rounded-lg bg-error-container px-3 py-2 font-caption text-caption text-on-error-container">{error}</p>}
    </Modal>
  );
}

/** Cancel an appointment, with the reason the audit trail will keep. */
export function CancelDialog({ appointment, onClose, onDone }: { appointment: Appointment; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const f = useFormatters();
  const { tr, doctor: doctorName } = useClinical();
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await api.post<Appointment>(`/appointments/${appointment.id}/cancel`, { reason: reason.trim() || undefined });
      onDone();
    } catch (err) {
      setError(errorText(t, err, t('adm.apptAct.failed')));
      setSaving(false);
    }
  };

  return (
    <Modal
      footer={
        <>
          <GhostButton icon="undo" onClick={onClose}>{t('adm.apptAct.keep')}</GhostButton>
          <PrimaryButton disabled={saving} icon="event_busy" onClick={() => void save()} tone="danger">
            {saving ? t('adm.apptAct.saving') : t('adm.apptAct.confirmCancel')}
          </PrimaryButton>
        </>
      }
      onClose={onClose}
      subtitle={t('adm.apptAct.cancelSub')}
      title={t('adm.apptAct.cancelTitle')}
    >
      <div className="flex items-start gap-2.5 rounded-xl bg-surface-container-low px-3 py-2.5">
        <IconChip icon="event_busy" size={30} tone="red" />
        <div className="min-w-0">
          <p className="truncate font-body-md text-body-md font-semibold text-on-surface">{tr(appointment.patient.name)}</p>
          <p className="font-caption text-[11px] tabular-nums text-on-surface-variant">
            {dayMonthYearTime(f, appointment.startsAt)} – {f.time(appointment.endsAt)}
          </p>
          <p className="font-caption text-[11px] text-on-surface-variant">
            {doctorName(appointment.doctor.name)}
            {appointment.branch ? ` · ${tr(appointment.branch.name)}` : ''}
          </p>
        </div>
      </div>

      <label className="mt-3 block">
        <span className="font-caption-bold text-[10px] uppercase tracking-[0.1em] text-on-surface-variant">{t('adm.apptAct.cancelReasonLabel')}</span>
        <textarea
          className="mt-1 h-20 w-full resize-none rounded-xl border border-outline-variant/60 bg-surface-container-lowest px-3 py-2 font-body-md text-body-md text-on-surface outline-none focus:border-primary/60"
          maxLength={500}
          onChange={(event) => setReason(event.target.value)}
          placeholder={t('adm.apptAct.cancelReasonPlaceholder')}
          value={reason}
        />
      </label>

      {error && <p className="mt-2 rounded-lg bg-error-container px-3 py-2 font-caption text-caption text-on-error-container">{error}</p>}
    </Modal>
  );
}

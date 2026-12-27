import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { BottomNav } from '../components/BottomNav';
import { ChipRow, ErrorNote, PersonAvatar, AppShell, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { useFormatters, useI18n } from '../lib/i18n';
import { useClinical } from '../lib/clinical-i18n';
import type { Appointment } from '../lib/types';

type Slot = { startsAt: string; endsAt: string; available: boolean; unavailableReason: string | null; branch: { name: string } | null };
type SlotsResponse = { doctorId: string; date: string; timezone: string; slotMinutes: number; slots: Slot[] };
type Mode = 'same_booking' | 'rebook' | 'priority_new_booking';

function nextDays(count: number, locale: string) {
  const out: { iso: string; day: string; weekday: string; month: string }[] = [];
  const today = new Date();
  for (let index = 0; index < count; index += 1) {
    const date = new Date(today.getTime() + index * 86_400_000);
    const iso = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Africa/Cairo' }).format(date);
    out.push({
      iso,
      day: new Intl.DateTimeFormat(locale, { day: 'numeric', numberingSystem: 'latn', timeZone: 'Africa/Cairo' }).format(date),
      weekday: new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'Africa/Cairo' }).format(date),
      month: new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'Africa/Cairo' }).format(date),
    });
  }
  return out;
}

/** Move an appointment to another time, then show the outcome the clinic is configured for. */
export default function Reschedule() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { t, locale } = useI18n();
  const f = useFormatters();
  const { tr, doctor: doctorName } = useClinical();

  const [appointment, setAppointment] = useState<Appointment | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [date, setDate] = useState(() => nextDays(1, 'en-GB')[0].iso);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [selected, setSelected] = useState<Slot | null>(null);
  const [saving, setSaving] = useState(false);
  const [outcome, setOutcome] = useState<{ mode: Mode; previousAppointmentId: string | null; startsAt: string } | null>(null);

  const tag = locale === 'ar' ? 'ar-EG' : 'en-GB';
  const days = useMemo(() => nextDays(7, tag), [tag]);

  useEffect(() => {
    let cancelled = false;
    api
      .get<Appointment>(`/appointments/${id}`)
      .then((res) => !cancelled && setAppointment(res))
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : t('rsv.loadError')))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [id, t]);

  useEffect(() => {
    if (!appointment) return;
    let cancelled = false;
    setSlotsLoading(true);
    api
      .get<SlotsResponse>(`/doctors/${appointment.doctor.id}/slots`, { date })
      .then((res) => !cancelled && setSlots(res.slots))
      .catch(() => !cancelled && setSlots([]))
      .finally(() => !cancelled && setSlotsLoading(false));
    return () => {
      cancelled = true;
    };
  }, [appointment, date]);

  async function confirm() {
    if (!selected || !appointment) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await api.patch<Appointment & { reschedule?: { mode: Mode; previousAppointmentId: string | null } }>(
        `/appointments/${appointment.id}`,
        { startsAt: selected.startsAt },
      );
      setOutcome({
        mode: updated.reschedule?.mode ?? 'same_booking',
        previousAppointmentId: updated.reschedule?.previousAppointmentId ?? null,
        startsAt: updated.startsAt,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('rsv.saveError'));
    } finally {
      setSaving(false);
    }
  }

  const when = (iso: string) =>
    f.date(iso, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hour12: false });

  return (
    <AppShell>
      <header className="sticky top-0 z-50 pt-safe bg-surface/80 backdrop-blur-xl shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
        <div className="h-16 px-margin flex items-center justify-between lg:h-20 lg:px-8 xl:px-10">
          <div className="flex items-center gap-2 min-w-0">
            <button
              aria-label={t('common.back')}
              className="w-11 h-11 -ms-3 flex items-center justify-center rounded-full text-on-surface"
              onClick={() => navigate(-1)}
              type="button"
            >
              <span className="material-symbols-outlined text-[22px] flip-rtl">arrow_back</span>
            </button>
            <h1 className="font-title-md text-title-md text-on-surface truncate">{t('rsv.title')}</h1>
          </div>
        </div>
      </header>

      <main className="flex flex-col relative w-full pb-28 bg-surface min-h-screen lg:grid lg:grid-cols-12 lg:content-start lg:items-start lg:gap-6 lg:px-8 lg:pb-12 xl:px-10">
        {loading && <Spinner label={t('rsv.loading')} />}
        {!loading && error && !outcome && (
          <div className="px-margin pt-space-md lg:col-span-12 lg:px-0">
            <ErrorNote message={error} />
          </div>
        )}

        {appointment && !outcome && (
          <>
            <section className="px-margin pt-space-sm lg:col-span-4 lg:row-start-2 lg:px-0">
              <div className="rounded-xl bg-surface-container-lowest p-space-md shadow-[0_1px_6px_rgba(15,23,42,0.03)] flex items-center gap-3">
                <PersonAvatar person={appointment.doctor} size={44} />
                <div className="min-w-0">
                  <p className="font-body-md text-body-md text-on-surface truncate">{doctorName(appointment.doctor.name)}</p>
                  <p className="font-caption text-caption text-on-surface-variant">{tr(appointment.doctor.specialization)}</p>
                  <p className="font-caption text-caption text-on-surface-variant">
                    {t('rsv.current')}:{' '}
                    <bdi className="ltr-value" dir="ltr">
                      {f.time(appointment.startsAt)}
                    </bdi>{' '}
                    · {f.date(appointment.startsAt, { day: 'numeric', month: 'short' })}
                  </p>
                </div>
              </div>
            </section>

            <div className="pt-space-md lg:col-span-8 lg:col-start-5 lg:row-start-2 lg:pt-0">
              <ChipRow className="lg:px-0">
                {days.map((day) => (
                  <button
                    className={`shrink-0 w-14 py-2 rounded-xl flex flex-col items-center transition-colors ${
                      date === day.iso
                        ? 'bg-primary-container text-on-primary shadow-sm'
                        : 'bg-surface-container-lowest text-on-surface shadow-[0_1px_6px_rgba(15,23,42,0.03)]'
                    }`}
                    key={day.iso}
                    onClick={() => {
                      setDate(day.iso);
                      setSelected(null);
                    }}
                    type="button"
                  >
                    <span className={`font-caption text-[11px] ${date === day.iso ? 'text-on-primary/80' : 'text-on-surface-variant'}`}>
                      {day.weekday}
                    </span>
                    <span className="font-title-md text-title-md leading-tight">{day.day}</span>
                    <span className={`font-caption text-[10px] ${date === day.iso ? 'text-on-primary/80' : 'text-on-surface-variant'}`}>
                      {day.month}
                    </span>
                  </button>
                ))}
              </ChipRow>
            </div>

            <div className="px-margin space-y-space-md pt-space-md lg:col-span-8 lg:col-start-5 lg:row-start-3 lg:px-0 lg:pt-0">
              {slotsLoading && <Spinner label={t('rsv.checking')} />}
              {!slotsLoading && slots.filter((slot) => slot.available).length === 0 && (
                <div className="rounded-xl bg-surface-container-lowest p-space-md text-center">
                  <span className="material-symbols-outlined text-outline-variant text-[26px]">event_busy</span>
                  <p className="font-caption text-caption text-on-surface-variant mt-1">{t('rsv.noSlots')}</p>
                </div>
              )}
              {!slotsLoading && slots.some((slot) => slot.available) && (
                <div className="grid grid-cols-3 gap-space-sm lg:grid-cols-5 xl:grid-cols-6">
                  {slots.map((slot) => {
                    const isSelected = selected?.startsAt === slot.startsAt;
                    return (
                      <button
                        className={`h-10 rounded-lg font-label-md text-label-md transition-colors ${
                          !slot.available
                            ? 'bg-surface-container-low text-on-surface-variant/40 line-through'
                            : isSelected
                              ? 'bg-primary-container text-on-primary shadow-sm'
                              : 'bg-surface-container-lowest text-on-surface shadow-[0_1px_6px_rgba(15,23,42,0.03)]'
                        }`}
                        disabled={!slot.available}
                        key={slot.startsAt}
                        onClick={() => setSelected(slot)}
                        type="button"
                      >
                        {f.time(slot.startsAt)}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}

        {outcome && (
          <section className="px-margin pt-space-md space-y-space-md lg:col-span-7 lg:px-0">
            <div className="rounded-xl bg-surface-container-lowest p-space-md shadow-[0_1px_6px_rgba(15,23,42,0.03)] space-y-space-sm">
              <div className="flex items-center gap-2">
                <span className="w-9 h-9 rounded-full bg-primary-container text-on-primary flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-[20px]">check</span>
                </span>
                <div className="min-w-0">
                  <p className="font-title-md text-title-md text-on-surface">{t('rsv.doneTitle')}</p>
                  <p className="font-caption text-caption text-on-surface-variant">{when(outcome.startsAt)}</p>
                </div>
              </div>

              <div className="rounded-lg bg-surface-container-low p-space-sm space-y-1">
                <p className="font-caption-bold text-caption-bold text-on-surface">
                  {outcome.mode === 'same_booking' ? t('rsv.sameBooking') : t('rsv.newBooking')}
                </p>
                <p className="font-caption text-caption text-on-surface-variant leading-relaxed">
                  {outcome.mode === 'same_booking'
                    ? t('rsv.sameBookingNote')
                    : outcome.mode === 'rebook'
                      ? t('rsv.rebookNote')
                      : t('rsv.priorityNote')}
                </p>
              </div>

              {outcome.mode === 'priority_new_booking' && (
                <div className="flex items-center gap-2 rounded-lg bg-secondary-container/40 px-3 py-2">
                  <span className="material-symbols-outlined text-[18px] text-primary-container">bolt</span>
                  <p className="font-caption text-caption text-primary-container">{t('rsv.priorityChip')}</p>
                </div>
              )}
            </div>

            <button
              className="w-full h-11 rounded-lg bg-primary-container text-on-primary font-label-md text-label-md"
              onClick={() => navigate('/appointments')}
              type="button"
            >
              {t('rsv.backToAppointments')}
            </button>
          </section>
        )}
      </main>

      {selected && !outcome && (
        <div className="sticky bottom-16 z-40 px-margin pb-space-sm">
          <div className="rounded-xl bg-surface-container-lowest shadow-[0_-4px_20px_rgba(19,27,46,0.12)] p-space-md flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="font-caption text-caption text-on-surface-variant">{t('rsv.selected')}</p>
              <p className="font-body-md text-body-md font-semibold text-on-surface truncate">
                <bdi className="ltr-value" dir="ltr">
                  {f.time(selected.startsAt)}
                </bdi>{' '}
                · {f.date(selected.startsAt, { day: 'numeric', month: 'short' })}
              </p>
            </div>
            <button
              className="shrink-0 h-10 px-4 rounded-lg bg-primary-container text-on-primary font-label-md text-label-md disabled:opacity-60"
              disabled={saving}
              onClick={() => void confirm()}
              type="button"
            >
              {saving ? t('rsv.confirming') : t('rsv.confirm')}
            </button>
          </div>
        </div>
      )}
      <BottomNav />
    </AppShell>
  );
}

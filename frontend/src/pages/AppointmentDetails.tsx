import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ErrorNote, PersonAvatar, AppShell, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { useFormatters, useI18n } from '../lib/i18n';
import { useClinical } from '../lib/clinical-i18n';
import { useSession } from '../lib/session';
import type { Appointment } from '../lib/types';

export default function AppointmentDetails() {
  const { id = '' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { t } = useI18n();
  const f = useFormatters();
  const { tr, doctor } = useClinical();
  const longDate = (iso: string) =>
    f.date(iso, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const shortStamp = (iso: string) =>
    f.date(iso, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
  const { clinic } = useSession();
  const [appointment, setAppointment] = useState<Appointment | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const wantsCancel = location.hash === '#cancel';

  useEffect(() => {
    let cancelled = false;
    api
      .get<Appointment>(`/appointments/${id}`)
      .then((res) => !cancelled && setAppointment(res))
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : t('appt.loadError')))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [id]);

  async function cancel() {
    setCancelling(true);
    setCancelError(null);
    try {
      const updated = await api.post<Appointment>(`/appointments/${id}/cancel`, {
        reason: reason.trim() || undefined,
      });
      setAppointment(updated);
      setSheetOpen(false);
      setReason('');
    } catch (err) {
      setCancelError(err instanceof Error ? err.message : t('appt.cancelError'));
    } finally {
      setCancelling(false);
    }
  }

  useEffect(() => {
    if (wantsCancel && appointment?.status === 'scheduled') setSheetOpen(true);
  }, [wantsCancel, appointment?.status]);

  const hoursAway = appointment ? (new Date(appointment.startsAt).getTime() - Date.now()) / 3_600_000 : 0;
  const cutoff = clinic?.cancellationCutoffHours ?? 2;
  const canChange = appointment?.status === 'scheduled' && hoursAway > cutoff;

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
            <h1 className="font-title-md text-title-md text-on-surface truncate">{t('appt.title')}</h1>
          </div>
          <Link className="w-8 h-8 rounded-full bg-primary flex items-center justify-center shrink-0" to="/account">
            <span className="material-symbols-outlined text-on-primary text-[18px]">person</span>
          </Link>
        </div>
      </header>

      <main className="flex flex-col relative w-full pb-28 bg-surface min-h-screen px-margin lg:px-8 lg:pb-12 xl:px-10">
        {loading && (
          <div className="lg:col-span-12">
            <Spinner label={t('appt.loading')} />
          </div>
        )}
        {error && <div className="pt-space-md"><ErrorNote message={error} /></div>}

        {appointment && (
          <div className="flex w-full flex-col gap-space-md pb-6 pt-space-sm lg:grid lg:grid-cols-12 lg:items-start lg:gap-6">
            <div className="flex items-center justify-between lg:col-span-12">
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-caption-bold text-[11px] ${
                  appointment.status === 'cancelled'
                    ? 'bg-error-container text-on-error-container'
                    : appointment.status === 'completed'
                      ? 'bg-secondary-container/40 text-primary-container'
                      : 'bg-surface-container-high text-on-surface'
                }`}
              >
                <span className="material-symbols-outlined text-[13px]">
                  {appointment.status === 'cancelled'
                    ? 'event_busy'
                    : appointment.status === 'completed'
                      ? 'check_circle'
                      : 'event_available'}
                </span>
                {appointment.status === 'cancelled'
                  ? t('appt.cancelled')
                  : appointment.status === 'completed'
                    ? t('appt.completed')
                    : appointment.status === 'no_show'
                      ? t('appt.noShow')
                      : t('appt.scheduled')}
              </span>
              <span className="font-caption text-caption text-on-surface-variant">
                <span className="ltr-value">
                  {t('appt.ref', { ref: appointment.id.slice(-6).toUpperCase() })}
                </span>
              </span>
            </div>

            {appointment.cancelledAt && (
              <div className="flex items-start gap-2 rounded-xl bg-error-container/60 p-space-sm lg:col-span-12">
                <span className="material-symbols-outlined text-error text-[18px] mt-0.5">info</span>
                <p className="font-caption text-caption text-on-error-container">
                  {t('appt.cancelledStamp', { stamp: shortStamp(appointment.cancelledAt) })}
                  {appointment.cancellationReason
                    ? t('appt.cancelledReason', { reason: tr(appointment.cancellationReason) })
                    : ''}
                </p>
              </div>
            )}

            <div className="rounded-xl bg-surface-container-lowest shadow-[0_2px_12px_rgba(15,23,42,0.04)] p-space-md space-y-space-sm lg:col-span-7 lg:row-start-3">
              <div className="flex items-center gap-3">
                <PersonAvatar person={{ id: appointment.doctor.id, name: appointment.doctor.name }} size={44} />
                <div className="min-w-0">
                  <h2 className="font-title-md text-title-md text-on-surface truncate">{doctor(appointment.doctor.name)}</h2>
                  <p className="font-caption text-caption text-on-surface-variant">{tr(appointment.doctor.specialization)}</p>
                </div>
              </div>

              <div className="flex items-center gap-2 text-on-surface">
                <span className="material-symbols-outlined text-primary text-[18px]">calendar_today</span>
                <span className="font-body-md text-body-md font-medium">{longDate(appointment.startsAt)}</span>
              </div>
              <div className="flex items-center gap-2 text-on-surface-variant">
                <span className="material-symbols-outlined text-[18px]">schedule</span>
                <span className="font-caption text-caption">
                  <bdi className="ltr-value" dir="ltr">
                    {f.time(appointment.startsAt)} – {f.time(appointment.endsAt)}
                  </bdi>{' '}
                  {t('appt.duration', {
                    mins: String(
                      Math.round(
                        (new Date(appointment.endsAt).getTime() - new Date(appointment.startsAt).getTime()) / 60000,
                      ),
                    ),
                  })}
                </span>
              </div>
              <div className="flex items-start gap-2 text-on-surface-variant">
                <span className="material-symbols-outlined text-[18px] mt-0.5">location_on</span>
                <span className="font-caption text-caption">
                  {appointment.branch
                    ? t('appt.branchLine', {
                        name: tr(appointment.branch.name),
                        address: appointment.branch.address ? ` — ${tr(appointment.branch.address)}` : '',
                      })
                    : t('common.branchTbc')}
                </span>
              </div>
              {appointment.reason && (
                <div className="rounded-lg bg-surface-container-low/70 px-3 py-2">
                  <p className="font-caption text-caption text-on-surface-variant">{t('appt.reasonForVisit')}</p>
                  <p className="font-body-md text-body-md text-on-surface">{tr(appointment.reason)}</p>
                </div>
              )}
            </div>

            <div className="rounded-xl bg-surface-container-lowest shadow-[0_1px_6px_rgba(15,23,42,0.03)] p-space-md lg:col-span-5 lg:col-start-8 lg:row-start-3">
              <h3 className="font-body-md text-body-md font-semibold text-on-surface pb-space-sm">
                {t('appt.progress')}
              </h3>
              <div className="relative pl-5 space-y-space-sm">
                <div className="absolute left-[5px] top-2 bottom-2 w-px bg-outline-variant/60"></div>
                <div className="relative">
                  <span className="absolute -left-5 top-1 w-[11px] h-[11px] rounded-full bg-primary-container ring-4 ring-surface-container-lowest"></span>
                  <p className="font-caption-bold text-caption-bold text-on-surface">{t('appt.booked')}</p>
                  <p className="font-caption text-caption text-on-surface-variant">
                    {shortStamp(appointment.createdAt)} · {t('appt.confirmedOnline')}
                  </p>
                </div>
                <div className="relative">
                  <span
                    className={`absolute -left-5 top-1 w-[11px] h-[11px] rounded-full ring-4 ring-surface-container-lowest ${
                      appointment.status === 'scheduled' ? 'bg-primary-container' : 'bg-outline-variant'
                    }`}
                  ></span>
                  <p className="font-caption-bold text-caption-bold text-on-surface">{t('appt.scheduled')}</p>
                  <p className="font-caption text-caption text-on-surface-variant">
                    {shortStamp(appointment.startsAt)} · {t('appt.arriveEarly')}
                  </p>
                </div>
                <div className="relative">
                  <span
                    className={`absolute -left-5 top-1 w-[11px] h-[11px] rounded-full ring-4 ring-surface-container-lowest ${
                      appointment.status === 'completed' ? 'bg-primary-container' : 'bg-outline-variant'
                    }`}
                  ></span>
                  <p className="font-caption-bold text-caption-bold text-on-surface">{t('appt.consultation')}</p>
                  <p className="font-caption text-caption text-on-surface-variant">
                    {appointment.completedAt
                      ? t('appt.completedStamp', { stamp: shortStamp(appointment.completedAt) })
                      : appointment.status === 'cancelled'
                        ? t('appt.cancelled')
                        : t('appt.pendingCompletion')}
                  </p>
                </div>
              </div>
            </div>

            {canChange ? (
              <div className="space-y-space-sm lg:col-span-7 lg:row-start-4">
                <Link
                  className="h-11 rounded-lg bg-primary-container text-on-primary font-label-md text-label-md flex items-center justify-center gap-2"
                  to={`/appointments/${appointment.id}/reschedule`}
                >
                  <span className="material-symbols-outlined text-[18px]">edit_calendar</span>
                  {t('appt.reschedule')}
                </Link>
                <button
                  className="w-full h-11 rounded-lg bg-error-container text-on-error-container font-label-md text-label-md flex items-center justify-center gap-2"
                  onClick={() => setSheetOpen(true)}
                  type="button"
                >
                  <span className="material-symbols-outlined text-[18px]">cancel</span>
                  {t('appt.cancel')}
                </button>
              </div>
            ) : (
              <div className="flex items-start gap-2 rounded-xl bg-surface-container-low p-space-md lg:col-span-7 lg:row-start-4">
                <span className="material-symbols-outlined text-tertiary text-[18px] mt-0.5">info</span>
                <p className="font-caption text-caption text-on-surface-variant">
                  {appointment.status === 'scheduled'
                    ? t('appt.tooLate', { hours: String(cutoff) })
                    : t('appt.closed')}
                </p>
              </div>
            )}
          </div>
        )}
      </main>

      {sheetOpen && appointment && (
        <div className="absolute inset-0 z-[60] flex flex-col justify-end lg:fixed lg:items-center lg:justify-center">
          <button
            aria-label={t('appt.close')}
            className="absolute inset-0 bg-on-surface/30"
            onClick={() => setSheetOpen(false)}
            type="button"
          />
          <div className="relative rounded-t-2xl bg-surface-container-lowest p-space-md space-y-space-sm shadow-[0_-8px_30px_rgba(19,27,46,0.18)] lg:w-full lg:max-w-[560px] lg:rounded-2xl lg:shadow-[0_18px_50px_rgba(19,27,46,0.22)]">
            <div className="flex items-start justify-between">
              <h2 className="font-title-md text-title-md text-on-surface">{t('appt.sheetTitle')}</h2>
              <button aria-label="Close" className="w-8 h-8 rounded-full bg-surface-container flex items-center justify-center" onClick={() => setSheetOpen(false)} type="button">
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>
            <div className="flex items-start gap-2">
              <span className="material-symbols-outlined text-error text-[16px] mt-0.5">warning</span>
              <p className="font-caption text-caption text-on-surface-variant">
                {t('appt.sheetNote')}
              </p>
            </div>
            <div className="flex items-center gap-2 rounded-lg bg-surface-container-low px-3 py-2">
              <span className="material-symbols-outlined text-primary text-[18px]">calendar_month</span>
              <div className="min-w-0">
                <p className="font-caption-bold text-caption-bold text-on-surface truncate">
                  {doctor(appointment.doctor.name)} • {tr(appointment.doctor.specialization)}
                </p>
                <p className="font-caption text-caption text-on-surface-variant truncate">
                  {t('appt.at', { date: longDate(appointment.startsAt), time: f.time(appointment.startsAt) })}
                  {appointment.branch ? ` (${tr(appointment.branch.name)})` : ''}
                </p>
              </div>
            </div>
            <div className="space-y-1">
              <label className="font-caption text-caption text-on-surface-variant" htmlFor="cancel-reason">
                {t('appt.reasonLabel')}
              </label>
              <textarea
                className="w-full h-20 rounded-lg bg-surface-container-low px-3 py-2 font-body-md text-body-md outline-none resize-none placeholder:text-on-surface-variant/50"
                id="cancel-reason"
                maxLength={500}
                onChange={(event) => setReason(event.target.value)}
                placeholder={t('appt.reasonPlaceholder')}
                value={reason}
              />
            </div>
            {cancelError && <ErrorNote message={cancelError} />}
            <button
              className="w-full h-11 rounded-lg bg-error text-on-error font-label-md text-label-md font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
              disabled={cancelling}
              onClick={cancel}
              type="button"
            >
              <span className="material-symbols-outlined text-[18px]">event_busy</span>
              {cancelling ? t('appt.cancelling') : t('appt.cancel')}
            </button>
            <button
              className="w-full h-11 rounded-lg bg-surface-container-high text-on-surface font-label-md text-label-md"
              onClick={() => setSheetOpen(false)}
              type="button"
            >
              {t('appt.keep')}
            </button>
          </div>
        </div>
      )}
    </AppShell>
  );
}

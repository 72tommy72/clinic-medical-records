import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BottomNav } from '../components/BottomNav';
import { ErrorNote, PersonAvatar, AppShell, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { firstName } from '../lib/format';
import { useClinical } from '../lib/clinical-i18n';
import { useFormatters, useI18n } from '../lib/i18n';
import { useSession } from '../lib/session';
import type { Appointment, DiagnosticOrder, HistoryEntry, Paginated, ResultPoint } from '../lib/types';

export default function Home() {
  const { t, locale } = useI18n();
  const fmt = useFormatters();
  const { tr, doctor } = useClinical();
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Africa/Cairo' }).format(new Date()));
  const { user, patient } = useSession();
  const navigate = useNavigate();
  const [appointment, setAppointment] = useState<Appointment | null>(null);
  const [visits, setVisits] = useState<HistoryEntry[]>([]);
  const [results, setResults] = useState<ResultPoint[]>([]);
  const [orders, setOrders] = useState<DiagnosticOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [appointments, history, resultPoints, allHistory] = await Promise.all([
          api.get<Paginated<Appointment>>('/appointments', { status: 'scheduled', limit: 50 }),
          api.get<Paginated<HistoryEntry>>('/patients/me/history', { limit: 2 }),
          api.get<Paginated<ResultPoint>>('/patients/me/results', { limit: 100 }),
          api.get<Paginated<HistoryEntry>>('/patients/me/history', { limit: 100 }),
        ]);
        if (cancelled) return;
        const now = Date.now();
        const next = appointments.data
          .filter((item) => new Date(item.startsAt).getTime() >= now)
          .sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0];
        setAppointment(next ?? null);
        setVisits(history.data);
        setResults(resultPoints.data);
        setOrders(
          allHistory.data
            .flatMap((entry) => entry.orders.map((order) => ({ ...order, visitDate: entry.createdAt })))
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
        );
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : t('home.loadFailed'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const newestOrder = orders[0] ?? null;
  const newestOrderDone = newestOrder?.status === 'completed';
  const latestResult = results[0] ?? null;
  const latestOrder = latestResult
    ? results.filter((point) => point.orderId === latestResult.orderId)
    : [];
  const channels = [user?.smsNotifications ? 'SMS' : null, user?.pushNotifications ? t('acct.push') : null].filter(Boolean);

  return (
    <AppShell>
      <header className="sticky top-0 z-50 pt-safe bg-surface/80 backdrop-blur-xl shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
        <div className="h-16 px-margin flex items-center justify-between lg:h-20 lg:px-8 xl:px-10">
          <div className="flex items-center gap-space-sm">
            <div className="w-9 h-9 rounded-lg bg-primary-container/10 flex items-center justify-center">
              <span className="material-symbols-outlined text-primary-container text-[22px]">local_hospital</span>
            </div>
            <h1 className="font-title-md text-title-md text-on-surface tracking-tight truncate">{t('nav.home')}</h1>
          </div>
          <div className="flex items-center gap-space-xs">
            <button
              aria-label={t('home.notifications')}
              className="w-11 h-11 flex items-center justify-center rounded-full text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors"
              onClick={() => navigate('/account')}
              type="button"
            >
              <span className="material-symbols-outlined text-[22px]">notifications</span>
            </button>
            <Link className="w-8 h-8 rounded-full bg-primary flex items-center justify-center" to="/account">
              <span className="material-symbols-outlined text-on-primary text-[18px]">person</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="flex flex-col relative w-full pb-24 bg-surface min-h-screen px-margin lg:px-8 lg:pb-12 xl:px-10">
        <div className="flex w-full flex-col gap-space-md pb-6 lg:grid lg:grid-cols-12 lg:items-start lg:gap-6">
          <section className="flex flex-col space-y-space-sm pt-space-md lg:col-span-12">
            <div className="flex items-center justify-between">
              <div className="flex flex-col">
                <span className="font-caption text-caption text-on-surface-variant flex items-center gap-1">
                  <span>
                    {t('home.patientIdLabel')}{' '}
                    <span className="ltr-value">{patient?.medicalRecordNumber ?? '—'}</span>
                  </span>
                  <span className="inline-block w-1.5 h-1.5 rounded-full bg-primary"></span>
                  <span className="text-primary font-caption-bold text-caption-bold">
                    {user?.isConfirmed ? t('home.verified') : t('home.unverified')}
                  </span>
                </span>
                <h2 className="font-title-lg text-title-lg text-on-surface tracking-tight">
                  {hour < 12 ? t('home.greetingMorning') : hour < 17 ? t('home.greetingAfternoon') : t('home.greetingEvening')}{locale === 'ar' ? '، ' : ', '}{firstName(user?.name ?? '')}
                </h2>
              </div>
              <Link className="relative" to="/account">
                <div className="w-11 h-11 rounded-full overflow-hidden shadow-sm bg-surface-container flex items-center justify-center">
                  <PersonAvatar person={{ id: patient?.id, name: user?.name ?? '', gender: patient?.gender }} size={44} />
                </div>
                <span className="absolute bottom-0 right-0 w-3 h-3 bg-secondary-container rounded-full ring-2 ring-surface"></span>
              </Link>
            </div>

            <div className="flex items-center justify-between px-space-md py-2.5 rounded-xl bg-surface-container-low text-on-surface-variant">
              <div className="flex items-center gap-space-sm min-w-0">
                <div className="w-7 h-7 rounded-lg bg-secondary-container/40 flex items-center justify-center shrink-0 text-primary-container">
                  <span className="material-symbols-outlined text-[18px]">
                    {user?.appointmentReminders ? 'notifications_active' : 'notifications_off'}
                  </span>
                </div>
                <p className="font-caption text-caption truncate">
                  {user?.appointmentReminders ? `${t('home.remindersOn')} ` : `${t('home.remindersOff')} `}
                  <span className="font-caption-bold text-caption-bold text-on-surface">{channels.join(locale === 'ar' ? '، ' : ' & ')}</span>
                </p>
              </div>
              <Link
                className="shrink-0 font-caption-bold text-caption-bold text-primary-container hover:underline ps-2 focus:outline-none"
                to="/account/notifications"
              >
                {t('common.settings')}
              </Link>
            </div>
          </section>

          {error && (
            <div className="lg:col-span-12">
              <ErrorNote message={error} />
            </div>
          )}
          {loading && <Spinner label={t('home.loading')} />}

          {!loading && (
            <>
              <section className="flex flex-col lg:col-span-7 lg:row-start-2">
                {appointment ? (
                  <div className="relative overflow-hidden rounded-xl bg-surface-container-lowest p-space-md shadow-[0_2px_12px_rgba(15,23,42,0.04)]">
                    <div className="absolute start-0 top-0 bottom-0 w-1.5 bg-primary-container rounded-s-xl"></div>
                    <div className="flex items-center justify-between mb-space-sm">
                      <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-surface-container-high text-on-surface">
                        <span className="material-symbols-outlined text-[15px] text-primary">event_available</span>
                        <span className="font-caption-bold text-caption-bold text-[12px] text-primary">{t('home.statusScheduled')}</span>
                      </div>
                      <span className="font-caption text-caption text-on-surface-variant">
                        {fmt.relativeDay(appointment.startsAt)}
                      </span>
                    </div>
                    <div className="flex items-start gap-space-md mt-1">
                      <div className="w-12 h-12 rounded-xl bg-surface-container overflow-hidden shrink-0 flex items-center justify-center">
                        <PersonAvatar person={{ id: appointment.doctor.id, name: appointment.doctor.name }} size={48} rounded="xl" />
                      </div>
                      <div className="flex flex-col min-w-0 flex-1">
                        <h3 className="font-title-md text-title-md text-on-surface truncate">
                          {doctor(appointment.doctor.name)}
                        </h3>
                        <p className="font-body-md text-body-md text-on-surface-variant truncate">
                          {tr(appointment.doctor.specialization)}
                        </p>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-2 mt-4 pt-3.5 bg-surface-container-low/60 rounded-lg p-space-sm">
                      <div className="flex items-center gap-2 text-on-surface">
                        <span className="material-symbols-outlined text-primary text-[18px]">schedule</span>
                        <span className="font-body-md text-body-md font-medium">
                          {fmt.weekdayDate(appointment.startsAt)},{' '}
                          <span className="ltr-value">
                            <bdi className="ltr-value" dir="ltr">{fmt.time(appointment.startsAt)}–{fmt.time(appointment.endsAt)}</bdi>
                          </span>{' '}
                          <span className="font-caption text-caption text-on-surface-variant">({t('common.cairoTime')})</span>
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-on-surface-variant">
                        <span className="material-symbols-outlined text-on-surface-variant text-[18px]">location_on</span>
                        <span className="font-caption text-caption">
                          {appointment.branch
                            ? [appointment.branch.name, appointment.branch.address].filter(Boolean).map(tr).join(' · ')
                            : t('common.branchTbc')}
                        </span>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-space-sm mt-space-md">
                      <Link
                        className="h-10 px-space-md rounded-lg bg-surface-container-high text-on-surface font-label-md text-label-md flex items-center justify-center gap-1.5 transition-colors hover:bg-surface-container-highest"
                        to="/appointments"
                      >
                        <span className="material-symbols-outlined text-[18px]">visibility</span>
                        <span>{t('common.view')}</span>
                      </Link>
                      <Link
                        className="h-10 px-space-md rounded-lg bg-primary-container text-on-primary font-label-md text-label-md flex items-center justify-center gap-1.5 transition-opacity hover:opacity-95 shadow-sm"
                        to="/appointments"
                      >
                        <span className="material-symbols-outlined text-[18px]">edit_calendar</span>
                        <span>{t('common.reschedule')}</span>
                      </Link>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl bg-surface-container-lowest p-space-md shadow-[0_2px_12px_rgba(15,23,42,0.04)]">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-surface-container flex items-center justify-center text-primary-container shrink-0">
                        <span className="material-symbols-outlined text-[22px]">event_busy</span>
                      </div>
                      <div>
                        <h3 className="font-body-lg text-body-lg font-semibold text-on-surface">{t('home.noUpcoming')}</h3>
                        <p className="font-caption text-caption text-on-surface-variant">
                          {t('home.noUpcomingNote')}
                        </p>
                      </div>
                    </div>
                    <Link
                      className="mt-space-md h-10 px-space-md rounded-lg bg-primary-container text-on-primary font-label-md text-label-md flex items-center justify-center gap-1.5 shadow-sm hover:opacity-95"
                      to="/book"
                    >
                      <span className="material-symbols-outlined text-[18px]">calendar_add_on</span>
                      <span>{t('home.bookAppointment')}</span>
                    </Link>
                  </div>
                )}
              </section>

              <section className="flex flex-col space-y-space-xs lg:col-span-5 lg:col-start-8 lg:row-start-2">
                <div className="grid grid-cols-4 gap-space-sm lg:grid-cols-2 lg:gap-3">
                  <Link
                    className="flex flex-col items-center justify-start p-2.5 rounded-xl bg-surface-container-lowest shadow-[0_1px_6px_rgba(15,23,42,0.03)] hover:bg-surface-container-low transition-colors text-center group"
                    to="/book"
                  >
                    <div className="w-11 h-11 rounded-xl bg-secondary-container/50 text-primary-container flex items-center justify-center mb-1.5 group-hover:scale-105 transition-transform">
                      <span className="material-symbols-outlined text-[24px]">calendar_add_on</span>
                    </div>
                    <span className="font-caption-bold text-caption-bold text-on-surface leading-tight">{t('home.quickBook')}</span>
                  </Link>
                  <Link
                    className="flex flex-col items-center justify-start p-2.5 rounded-xl bg-surface-container-lowest shadow-[0_1px_6px_rgba(15,23,42,0.03)] hover:bg-surface-container-low transition-colors text-center group"
                    to="/records"
                  >
                    <div className="w-11 h-11 rounded-xl bg-surface-container-high text-primary flex items-center justify-center mb-1.5 group-hover:scale-105 transition-transform">
                      <span className="material-symbols-outlined text-[24px]">folder_shared</span>
                    </div>
                    <span className="font-caption-bold text-caption-bold text-on-surface leading-tight">{t('home.quickRecords')}</span>
                  </Link>
                  <Link
                    className="flex flex-col items-center justify-start p-2.5 rounded-xl bg-surface-container-lowest shadow-[0_1px_6px_rgba(15,23,42,0.03)] hover:bg-surface-container-low transition-colors text-center group"
                    to="/results"
                  >
                    <div className="w-11 h-11 rounded-xl bg-surface-container-high text-secondary flex items-center justify-center mb-1.5 group-hover:scale-105 transition-transform">
                      <span className="material-symbols-outlined text-[24px]">lab_profile</span>
                    </div>
                    <span className="font-caption-bold text-caption-bold text-on-surface leading-tight">{t('home.quickResults')}</span>
                  </Link>
                  <Link
                    className="flex flex-col items-center justify-start p-2.5 rounded-xl bg-surface-container-lowest shadow-[0_1px_6px_rgba(15,23,42,0.03)] hover:bg-surface-container-low transition-colors text-center group"
                    to="/bills"
                  >
                    <div className="w-11 h-11 rounded-xl bg-surface-container-high text-tertiary flex items-center justify-center mb-1.5 group-hover:scale-105 transition-transform">
                      <span className="material-symbols-outlined text-[24px]">receipt_long</span>
                    </div>
                    <span className="font-caption-bold text-caption-bold text-on-surface leading-tight">{t('home.quickBills')}</span>
                  </Link>
                </div>
              </section>

              {(newestOrder || latestResult) && (
                <section className="flex flex-col lg:col-span-5 lg:col-start-8 lg:row-start-3">
                  <div
                    className={`rounded-xl p-space-md shadow-[0_2px_8px_rgba(15,118,110,0.06)] relative overflow-hidden ${
                      newestOrder && !newestOrderDone
                        ? 'bg-surface-container-low text-on-surface'
                        : 'bg-secondary-container/40 text-on-secondary-container'
                    }`}
                  >
                    <div className="flex items-start gap-space-sm">
                      <div className="w-10 h-10 rounded-xl bg-surface-container-lowest flex items-center justify-center text-primary-container shrink-0 shadow-sm mt-0.5">
                        <span className="material-symbols-outlined text-[24px]">
                          {newestOrder && !newestOrderDone ? 'hourglass_top' : 'science'}
                        </span>
                      </div>
                      <div className="flex flex-col flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 mb-1">
                          <span className="font-caption-bold text-caption-bold uppercase tracking-wider text-[11px] text-primary-container">
                            {t('home.labDiagnostic')}
                          </span>
                          <span className="inline-block w-1.5 h-1.5 rounded-full bg-primary-container"></span>
                          <span className="font-caption text-caption text-on-secondary-container">
                            {fmt.shortDate(newestOrder?.createdAt ?? latestResult?.resultedAt ?? '')}
                          </span>
                        </div>
                        <h4 className="font-body-lg text-body-lg font-semibold leading-snug">
                          {newestOrder && !newestOrderDone ? t('home.resultsInProgress') : t('home.resultsReady')}
                        </h4>
                        <p className="font-caption text-caption opacity-90 mt-0.5 line-clamp-2">
                          {newestOrder && !newestOrderDone
                            ? t('home.unlocksNote', { tests: newestOrder.items.map((item) => item.name).join(' & ') })
                            : t('home.readyNote', {
                                tests: latestOrder.map((point) => point.name).join(' & '),
                                date: fmt.shortDate(latestResult?.resultedAt ?? ''),
                              })}
                        </p>
                        <div className="mt-3 flex items-center gap-space-sm">
                          <Link
                            className="h-9 px-4 rounded-lg bg-primary-container text-on-primary font-label-md text-label-md flex items-center gap-1.5 shadow-sm hover:opacity-95 transition-opacity"
                            to={
                              newestOrder && !newestOrderDone
                                ? '/results'
                                : `/results/${latestResult?.orderId}/${latestResult?.testId}`
                            }
                          >
                            <span>{newestOrder && !newestOrderDone ? t('home.trackOrder') : t('home.viewResults')}</span>
                            <span className="material-symbols-outlined text-[16px] flip-rtl">arrow_forward</span>
                          </Link>
                          <Link
                            className="h-9 px-3 rounded-lg bg-surface-container-lowest/80 text-on-secondary-container font-caption-bold text-caption-bold hover:bg-surface-container-lowest flex items-center"
                            to="/results"
                          >
                            {t('home.allResults')}
                          </Link>
                        </div>
                      </div>
                    </div>
                  </div>
                </section>
              )}

              <section className="flex flex-col space-y-space-sm lg:col-span-7 lg:row-start-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-title-md text-title-md text-on-surface">{t('home.recentVisits')}</h3>
                  <Link
                    className="font-caption-bold text-caption-bold text-primary-container hover:underline flex items-center gap-0.5"
                    to="/records"
                  >
                    <span>{t('common.seeAll')}</span>
                    <span className="material-symbols-outlined text-[16px] flip-rtl">chevron_right</span>
                  </Link>
                </div>
                {visits.length === 0 && (
                  <p className="font-caption text-caption text-on-surface-variant">{t('home.noVisits')}</p>
                )}
                {visits.map((visit) => (
                  <Link
                    className="flex flex-col p-space-md rounded-xl bg-surface-container-lowest shadow-[0_1px_6px_rgba(15,23,42,0.03)] space-y-space-xs transition-colors hover:bg-surface-container-low/40"
                    key={visit.id}
                    to="/records"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="font-caption-bold text-caption-bold text-on-surface-variant">
                          {fmt.shortDate(visit.createdAt)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-secondary-container/30 text-primary-container">
                        <span className="material-symbols-outlined text-[14px]">check_circle</span>
                        <span className="font-caption-bold text-caption-bold text-[11px]">{t('home.statusCompleted')}</span>
                      </div>
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <div className="min-w-0">
                        <h4 className="font-body-lg text-body-lg font-semibold text-on-surface truncate">
                          {doctor(visit.doctor.name)}
                        </h4>
                        <p className="font-caption text-caption text-on-surface-variant">{tr(visit.doctor.specialization)}</p>
                      </div>
                      <span className="material-symbols-outlined text-outline-variant text-[20px] flip-rtl">chevron_right</span>
                    </div>
                    <div className="mt-2 pt-2 bg-surface-container-low/50 rounded-lg px-2.5 py-1.5 flex items-start gap-1.5 text-on-surface">
                      <span className="material-symbols-outlined text-secondary text-[16px] shrink-0 mt-0.5">
                        assignment_turned_in
                      </span>
                      <p className="font-caption text-caption line-clamp-1">
                        {tr(visit.diagnosis ?? visit.complaint) || t('home.visitRecorded')}
                      </p>
                    </div>
                  </Link>
                ))}
              </section>

            </>
          )}
        </div>
      </main>
      <BottomNav />
    </AppShell>
  );
}

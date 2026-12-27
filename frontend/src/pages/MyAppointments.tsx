import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BottomNav } from '../components/BottomNav';
import { ErrorNote, PersonAvatar, AppShell, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { formatTime } from '../lib/format';
import { useClinical } from '../lib/clinical-i18n';
import { useI18n } from '../lib/i18n';
import { useSession } from '../lib/session';
import type { Appointment, Paginated } from '../lib/types';

type Tab = 'upcoming' | 'past' | 'cancelled';

function monthLabel(iso: string, tag = 'en-GB') {
  return new Intl.DateTimeFormat(tag, {
    month: 'long',
    year: 'numeric',
    numberingSystem: 'latn',
    timeZone: 'Africa/Cairo',
  }).format(new Date(iso));
}

function dayParts(iso: string, tag = 'en-GB') {
  const date = new Date(iso);
  return {
    day: new Intl.DateTimeFormat(tag, { day: '2-digit', numberingSystem: 'latn', timeZone: 'Africa/Cairo' }).format(date),
    weekday: new Intl.DateTimeFormat(tag, { weekday: 'short', timeZone: 'Africa/Cairo' })
      .format(date)
      .toUpperCase(),
  };
}

function inTab(appointment: Appointment, tab: Tab) {
  if (tab === 'cancelled') return appointment.status === 'cancelled';
  if (tab === 'past')
    return (
      appointment.status === 'completed' ||
      appointment.status === 'no_show' ||
      (appointment.status === 'scheduled' && new Date(appointment.startsAt).getTime() < Date.now())
    );
  return appointment.status === 'scheduled' && new Date(appointment.startsAt).getTime() >= Date.now();
}

export default function MyAppointments() {
  const { t, locale } = useI18n();
  const { tr, doctor } = useClinical();
  const tag = locale === 'ar' ? 'ar-EG' : 'en-GB';
  const { clinic } = useSession();
  const [tab, setTab] = useState<Tab>('upcoming');
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .get<Paginated<Appointment>>('/appointments', { limit: 100 })
      .then((res) => !cancelled && setAppointments(res.data))
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : t('appts.loadFailed')))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, []);

  const cutoffHours = clinic?.cancellationCutoffHours ?? 2;
  const rows = useMemo(
    () =>
      appointments
        .filter((appointment) => inTab(appointment, tab))
        .sort((a, b) =>
          tab === 'upcoming' ? a.startsAt.localeCompare(b.startsAt) : b.startsAt.localeCompare(a.startsAt),
        ),
    [appointments, tab],
  );

  const groups = useMemo(() => {
    const map = new Map<string, Appointment[]>();
    for (const row of rows) {
      const key = monthLabel(row.startsAt, tag);
      map.set(key, [...(map.get(key) ?? []), row]);
    }
    return Array.from(map.entries());
  }, [rows]);

  return (
    <AppShell>
      <header className="sticky top-0 z-50 pt-safe bg-surface/80 backdrop-blur-xl shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
        <div className="h-16 px-margin flex items-center justify-between lg:h-20 lg:px-8 xl:px-10">
          <div className="flex items-center gap-space-sm">
            <div className="w-9 h-9 rounded-lg overflow-hidden bg-secondary-fixed flex items-center justify-center">
              <img alt="MedRecords logo" className="w-full h-full object-cover" src="/images/medrecords-logo.svg" />
            </div>
            <h1 className="font-title-md text-title-md text-on-surface tracking-tight truncate">{t('appts.title')}</h1>
          </div>
          <div className="flex items-center gap-space-xs">
            <Link
              aria-label={t('home.notifications')}
              className="w-11 h-11 flex items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-container transition-colors"
              to="/account/notifications"
            >
              <span className="material-symbols-outlined text-[22px]">notifications</span>
            </Link>
            <Link className="w-8 h-8 rounded-full bg-primary flex items-center justify-center" to="/account">
              <span className="material-symbols-outlined text-on-primary text-[18px]">person</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="flex flex-col relative w-full pb-28 bg-surface min-h-screen px-margin lg:grid lg:grid-cols-12 lg:content-start lg:items-start lg:gap-6 lg:px-8 lg:pb-12 xl:px-10">
        <div className="grid grid-cols-3 gap-1 p-1 mt-space-sm rounded-xl bg-surface-container-low lg:col-span-12 lg:mt-0 lg:max-w-md">
          {(['upcoming', 'past', 'cancelled'] as Tab[]).map((value) => (
            <button
              className={`h-9 rounded-lg font-label-md text-label-md capitalize transition-colors ${
                tab === value ? 'bg-surface-container-lowest text-on-surface shadow-sm' : 'text-on-surface-variant'
              }`}
              key={value}
              onClick={() => setTab(value)}
              type="button"
            >
              {value === 'upcoming'
                ? t('appts.tabUpcoming')
                : value === 'past'
                  ? t('appts.tabPast')
                  : t('appts.tabCancelled')}
            </button>
          ))}
        </div>

        {error && (
          <div className="pt-space-md lg:col-span-12">
            <ErrorNote message={error} />
          </div>
        )}
        {loading && (
          <div className="lg:col-span-12">
            <Spinner label={t('appts.loading')} />
          </div>
        )}

        {!loading && groups.length === 0 && (
          <div className="mt-space-md rounded-xl bg-surface-container-lowest p-space-md text-center lg:col-span-12">
            <span className="material-symbols-outlined text-outline-variant text-[28px]">event_busy</span>
            <p className="font-caption text-caption text-on-surface-variant mt-1">
              {tab === 'upcoming'
                ? t('appts.emptyUpcoming')
                : tab === 'past'
                  ? t('appts.emptyPast')
                  : t('appts.emptyCancelled')}
            </p>
          </div>
        )}

        {groups.map(([month, items]) => (
          <section className="pt-space-md lg:col-span-12 lg:pt-0" key={month}>
            <div className="flex items-center justify-between pb-space-sm lg:justify-start lg:gap-3">
              <h2 className="font-body-lg text-body-lg font-semibold text-on-surface">{month}</h2>
              <span className="px-2 py-0.5 rounded-full bg-secondary-container/40 text-primary-container font-caption-bold text-[11px]">
                {items.length === 1 ? t('appts.countOne') : t('appts.count', { count: items.length })}
              </span>
            </div>
            <div className="flex flex-col space-y-space-sm lg:grid lg:grid-cols-2 lg:gap-4 lg:space-y-0 2xl:grid-cols-3">
              {items.map((appointment) => {
                const parts = dayParts(appointment.startsAt, tag);
                const hoursAway = (new Date(appointment.startsAt).getTime() - Date.now()) / 3_600_000;
                const tooClose = appointment.status === 'scheduled' && hoursAway < cutoffHours && hoursAway > 0;
                const cancelled = appointment.status === 'cancelled';
                const open = appointment.status === 'scheduled';
                return (
                  <div
                    className="p-space-md rounded-xl bg-surface-container-lowest shadow-[0_1px_6px_rgba(15,23,42,0.03)]"
                    key={appointment.id}
                  >
                    <div className="flex gap-space-sm">
                      <div
                        className={`w-12 h-12 shrink-0 self-start rounded-lg flex flex-col items-center justify-center ${
                          cancelled
                            ? 'bg-surface-container-high text-on-surface-variant'
                            : 'bg-secondary-container/50 text-primary-container'
                        }`}
                      >
                        <span className="font-title-md text-title-md leading-none">{parts.day}</span>
                        <span className="font-caption text-[10px] tracking-wide mt-0.5">{parts.weekday}</span>
                      </div>
                      <Link className="flex flex-col min-w-0 flex-1" to={`/appointments/${appointment.id}`}>
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-caption-bold text-[11px] ${
                              cancelled
                                ? 'bg-error-container text-on-error-container'
                                : appointment.status === 'completed'
                                  ? 'bg-secondary-container/30 text-primary-container'
                                  : 'bg-surface-container-high text-on-surface'
                            }`}
                          >
                            <span className="material-symbols-outlined text-[13px]">
                              {cancelled
                                ? 'event_busy'
                                : appointment.status === 'completed'
                                  ? 'check_circle'
                                  : 'event_upcoming'}
                            </span>
                            {cancelled
                              ? t('appts.statusCancelled')
                              : appointment.status === 'completed'
                                ? t('appts.statusCompleted')
                                : appointment.status === 'no_show'
                                  ? t('appts.statusNoShow')
                                  : t('appts.statusScheduled')}
                          </span>
                          {!cancelled && appointment.status === 'scheduled' && hoursAway > 0 && hoursAway < 48 && (
                            <span className="font-caption text-caption text-tertiary">
                              {hoursAway < 1
                                ? t('appts.inMinutes', { minutes: Math.round(hoursAway * 60) })
                                : hoursAway >= 3 && hoursAway <= 10
                                  ? t('appts.inHoursPlural', { hours: Math.round(hoursAway) })
                                  : t('appts.inHours', { hours: Math.round(hoursAway) })}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 mt-1.5">
                          <PersonAvatar
                            person={{ id: appointment.doctor.id, name: appointment.doctor.name }}
                            size={28}
                          />
                          <div className="min-w-0">
                            <p className="font-body-md text-body-md font-semibold text-on-surface truncate">
                              {doctor(appointment.doctor.name)}
                            </p>
                            <p className="font-caption text-caption text-on-surface-variant truncate">
                              {tr(appointment.doctor.specialization)}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 mt-1.5 text-on-surface-variant">
                          <span className="material-symbols-outlined text-[15px]">schedule</span>
                          <span className="font-caption text-caption">
                            <bdi className="ltr-value" dir="ltr">
                              {formatTime(appointment.startsAt)} – {formatTime(appointment.endsAt)}
                            </bdi>{' '}
                            ({t('common.cairoTime')})
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 text-on-surface-variant">
                          <span className="material-symbols-outlined text-[15px]">location_on</span>
                          <span className="font-caption text-caption truncate">
                            {appointment.branch ? t('appts.branch', { name: tr(appointment.branch.name) }) : t('common.branchTbc')}
                          </span>
                        </div>
                        {tooClose && (
                          <div className="mt-space-sm flex items-start gap-1.5 rounded-lg bg-surface-container-high px-2.5 py-2">
                            <span className="material-symbols-outlined text-tertiary text-[15px] mt-0.5">call</span>
                            <p className="font-caption text-caption text-on-surface-variant">
                              Too close to the start time to change online. Call the clinic
                              {clinic?.branches.find((branch) => branch.phone)?.phone
                                ? ` on ${clinic.branches.find((branch) => branch.phone)?.phone}`
                                : ''}
                              .
                            </p>
                          </div>
                        )}
                      </Link>
                    </div>
                    {open && (
                      <div className="flex items-center gap-space-sm mt-space-sm pt-space-sm border-t border-outline-variant/40">
                        <Link
                          className="flex-1 h-9 rounded-lg bg-surface-container-high text-on-surface font-caption-bold text-caption-bold flex items-center justify-center gap-1.5"
                          to={`/appointments/${appointment.id}`}
                        >
                          <span className="material-symbols-outlined text-[16px]">edit_calendar</span>
                          {t('appts.reschedule')}
                        </Link>
                        <Link
                          className="flex-1 h-9 rounded-lg bg-error-container/60 text-on-error-container font-caption-bold text-caption-bold flex items-center justify-center gap-1.5"
                          to={`/appointments/${appointment.id}#cancel`}
                        >
                          <span className="material-symbols-outlined text-[16px]">cancel</span>
                          {t('appts.cancel')}
                        </Link>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        ))}

        <div className="mt-space-md flex items-start gap-3 rounded-xl bg-surface-container-low p-space-md lg:col-span-12 lg:mt-0">
          <div className="w-10 h-10 rounded-full bg-secondary-container/60 text-primary flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[20px]">medical_services</span>
          </div>
          <div className="flex-1">
            <p className="font-caption-bold text-caption-bold text-on-surface">{t('appts.urgent')}</p>
            <p className="font-caption text-caption text-on-surface-variant">
              {clinic?.branches.find((branch) => branch.phone)?.phone
                ? t('appts.callClinicOn', { phone: clinic.branches.find((branch) => branch.phone)?.phone ?? '' })
                : t('appts.callClinic')}
            </p>
          </div>
          <a
            aria-label="Call the clinic"
            className="w-10 h-10 rounded-full bg-secondary-fixed text-primary flex items-center justify-center shrink-0"
            href={`tel:${(clinic?.branches.find((branch) => branch.phone)?.phone ?? '').replace(/\s+/g, '')}`}
          >
            <span className="material-symbols-outlined text-[20px]">phone_in_talk</span>
          </a>
        </div>
      </main>
      <BottomNav />
    </AppShell>
  );
}

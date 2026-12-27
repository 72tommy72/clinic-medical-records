import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { useClinical } from '../../lib/clinical-i18n';
import { useSession } from '../../lib/session';
import { ClinicShell } from './ClinicShell';
import { dayMonthYearTime } from '../admin/dates';
import {
  EmptyState,
  ErrorState,
  FilterChips,
  GhostButton,
  PageHeader,
  PersonCell,
  SearchField,
  SectionCard,
  SkeletonRows,
  StatStrip,
  StatusChip,
  TableWrap,
  TD,
  THead,
  TRow,
  type Tone,
} from '../../components/console';
import type { Appointment, HistoryEntry, Paginated } from '../../lib/types';
import { errorText } from '../../lib/errors';

const STATUS_TONE: Record<string, Tone> = {
  scheduled: 'blue',
  completed: 'green',
  cancelled: 'slate',
  no_show: 'red',
};

type Row = Appointment & { visitId: string | null };

/**
 * The doctor's own day: every appointment booked with them today, in time order, with
 * the visit it produced. Built from the real `/appointments` day window (a doctor only
 * ever sees their own) and `/medical-visits`, which is what tells us a visit exists.
 */
export default function ClinicToday() {
  const { t } = useI18n();
  const { tr, doctor } = useClinical();
  const { user } = useSession();
  const { locale } = useI18n();
  const f = {
    date: (iso: string, options: Record<string, unknown> = {}) =>
      new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en-GB', {
        timeZone: 'Africa/Cairo',
        numberingSystem: 'latn',
        ...options,
      }).format(new Date(iso)),
  };
  const [rows, setRows] = useState<Row[] | null>(null);
  const [week, setWeek] = useState<Appointment[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'scheduled' | 'completed' | 'no_show'>('all');
  const [search, setSearch] = useState('');

  // The day on screen: today until the doctor picks another one.
  const [date, setDate] = useState(todayIso());
  const day = useMemo(() => {
    const after = new Date(`${date}T12:00:00Z`);
    after.setUTCDate(after.getUTCDate() + 7);
    return {
      label: date,
      from: `${date}T00:00:00`,
      to: `${date}T23:59:59`,
      weekTo: `${after.toISOString().slice(0, 10)}T23:59:59`,
    };
  }, [date]);

  const load = useCallback(async () => {
    setError(null);
    setRows(null);
    try {
      const [appointments, visits, upcoming] = await Promise.all([
        api.get<Paginated<Appointment>>('/appointments', { from: day.from, to: day.to, limit: 100 }),
        api.get<Paginated<HistoryEntry>>('/medical-visits', { from: day.from, to: day.to, limit: 100 }),
        api.get<Paginated<Appointment>>('/appointments', { from: day.to, to: day.weekTo, limit: 20 }),
      ]);
      setWeek(upcoming.data.filter((appointment) => appointment.status === 'scheduled'));
      const byAppointment = new Map<string, string>();
      for (const visit of visits.data) byAppointment.set(visit.appointmentId, visit.id);
      setRows(
        appointments.data
          .map((appointment) => ({ ...appointment, visitId: byAppointment.get(appointment.id) ?? null }))
          .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime()),
      );
    } catch (err) {
      setError(errorText(t, err, t('adm.loadError')));
      setRows([]);
    }
  }, [day.from, day.to, day.weekTo, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const counts = useMemo(() => {
    const list = rows ?? [];
    return {
      total: list.length,
      seen: list.filter((row) => row.status === 'completed').length,
      waiting: list.filter((row) => row.status === 'scheduled').length,
      missed: list.filter((row) => row.status === 'no_show').length,
    };
  }, [rows]);

  const visible = useMemo(() => {
    if (!rows) return null;
    const needle = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (filter !== 'all' && row.status !== filter) return false;
      if (!needle) return true;
      return [row.patient.name, row.reason ?? '', row.branch?.name ?? ''].join(' ').toLowerCase().includes(needle);
    });
  }, [rows, filter, search]);

  return (
    <ClinicShell>
      <PageHeader
        actions={
          <GhostButton icon="refresh" onClick={() => void load()}>
            {t('adm.refresh')}
          </GhostButton>
        }
        count={rows ? counts.total : undefined}
        overline={t('clinic.overline.day')}
        subtitle={t('clinic.todaySubtitle', { date: f.date(`${day.label}T12:00:00`, { day: '2-digit', month: 'short', year: 'numeric' }) })}
        title={t('clinic.today')}
      />

      <div className="space-y-4 px-4 py-4 lg:px-8 lg:py-6">
        {rows && rows.length > 0 && (
          <StatStrip
            items={[
              { icon: 'event', label: t('clinic.stat.booked'), value: counts.total, hint: t('clinic.stat.bookedHint') },
              { icon: 'hourglass_top', label: t('clinic.stat.waiting'), value: counts.waiting, tone: 'amber', hint: t('clinic.stat.waitingHint') },
              { icon: 'task_alt', label: t('clinic.stat.seen'), value: counts.seen, tone: 'green', hint: t('clinic.stat.seenHint') },
              { icon: 'person_off', label: t('clinic.stat.missed'), value: counts.missed, tone: counts.missed ? 'red' : 'slate', hint: t('clinic.stat.missedHint') },
            ]}
          />
        )}

        <SectionCard
          icon="stethoscope"
          subtitle={doctor(user?.name ?? '')}
          title={t('clinic.schedule')}
          trailing={
            <span className="hidden items-center gap-1.5 font-caption text-[11px] text-on-surface-variant sm:inline-flex">
              <span className="material-symbols-outlined text-[15px]">schedule</span>
              {t('clinic.africaCairo')}
            </span>
          }
        >
          <div className="flex flex-wrap items-center gap-2 border-b border-outline-variant/50 px-4 py-3">
            <SearchField className="min-w-[220px] flex-1" onChange={setSearch} placeholder={t('clinic.searchDay')} value={search} />
            <div className="relative inline-flex h-10 shrink-0 items-center gap-1.5 overflow-hidden rounded-xl border border-outline-variant/60 bg-surface-container-lowest px-3 font-caption text-caption text-on-surface">
              <span className="material-symbols-outlined text-[17px] text-on-surface-variant">calendar_month</span>
              <span className="tabular-nums">
                {f.date(`${day.label}T12:00:00`, { day: '2-digit', month: 'short', year: 'numeric' })}
              </span>
              <input
                aria-label={t('clinic.pickDate')}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                onChange={(event) => setDate(event.target.value || todayIso())}
                type="date"
                value={date}
              />
            </div>
            {date !== todayIso() && (
              <button
                className="inline-flex h-10 items-center gap-1 rounded-xl px-3 font-caption-bold text-[11px] text-primary hover:bg-surface-container-high"
                onClick={() => setDate(todayIso())}
                type="button"
              >
                <span className="material-symbols-outlined text-[16px]">today</span>
                {t('clinic.backToToday')}
              </button>
            )}
          </div>
          <div className="border-b border-outline-variant/50 px-4 py-2.5">
            <FilterChips
              onChange={setFilter}
              options={[
                { value: 'all' as const, label: t('adm.statusAll') },
                { value: 'scheduled' as const, label: t('adm.status.scheduled') },
                { value: 'completed' as const, label: t('adm.status.completed') },
                { value: 'no_show' as const, label: t('adm.status.no_show') },
              ]}
              value={filter}
            />
          </div>

          {!visible && !error && <SkeletonRows columns={5} />}
          {error && <ErrorState message={error} retry={() => void load()} retryLabel={t('adm.retry')} />}
          {visible && visible.length === 0 && !error && (
            <EmptyState
              body={t('clinic.emptyDayBody')}
              icon="event_available"
              title={t('clinic.emptyDayTitle')}
            />
          )}

          {visible && visible.length > 0 && (
            <div className="hidden md:block">
              <TableWrap minWidth={900}>
                <THead
                  columns={[
                    { key: 'time', label: t('clinic.colTime') },
                    { key: 'patient', label: t('adm.colPatient') },
                    { key: 'reason', label: t('clinic.colReason') },
                    { key: 'branch', label: t('adm.colBranch') },
                    { key: 'status', label: t('adm.colStatus') },
                    { key: 'visit', label: t('clinic.colVisit'), align: 'end' },
                  ]}
                />
                <tbody>
                  {visible.map((row) => (
                    <TRow key={row.id}>
                      <TD>
                        <p className="whitespace-nowrap font-title-md text-[15px] leading-5 font-semibold tabular-nums text-on-surface">
                          {timeOnly(row.startsAt)}
                        </p>
                        <p className="whitespace-nowrap font-caption text-[11px] tabular-nums text-on-surface-variant">
                          {t('clinic.duration', { count: Math.round((new Date(row.endsAt).getTime() - new Date(row.startsAt).getTime()) / 60_000) })}
                        </p>
                      </TD>
                      <TD>
                        <PersonCell
                          meta={
                            <span className="inline-flex items-center gap-1.5" dir="ltr">
                              {row.patient.medicalRecordNumber && <span>{row.patient.medicalRecordNumber}</span>}
                              {row.patient.medicalRecordNumber && row.patient.phone ? <span>·</span> : null}
                              <span>{row.patient.phone ?? ''}</span>
                            </span>
                          }
                          name={tr(row.patient.name)}
                          person={{ id: row.patient.id, name: row.patient.name }}
                        />
                      </TD>
                      <TD>
                        <span className="font-caption text-caption text-on-surface-variant">{tr(row.reason ?? '—')}</span>
                      </TD>
                      <TD>
                        <span className="font-caption text-caption text-on-surface-variant">{tr(row.branch?.name ?? '—')}</span>
                      </TD>
                      <TD>
                        <StatusChip tone={STATUS_TONE[row.status] ?? 'slate'}>{t(`adm.status.${row.status}` as never)}</StatusChip>
                      </TD>
                      <TD align="end">
                        <div className="flex items-center justify-end gap-1.5">
                          <Link
                            className="inline-flex h-8 items-center gap-1 rounded-lg bg-surface-container-high px-2.5 font-caption-bold text-[11px] text-on-surface transition-colors hover:bg-surface-container-highest"
                            to={`/clinic/patient/${row.patient.id}`}
                          >
                            <span className="material-symbols-outlined text-[16px]">folder_open</span>
                            {t('clinic.openRecord')}
                          </Link>
                          {row.visitId ? (
                            <Link
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-primary-container px-2.5 font-caption-bold text-[11px] text-on-primary transition-colors hover:brightness-95"
                              to={`/clinic/visit/${row.visitId}`}
                            >
                              <span className="material-symbols-outlined text-[16px]">clinical_notes</span>
                              {t('clinic.openVisit')}
                            </Link>
                          ) : (
                            <span className="font-caption text-[11px] text-on-surface-variant">{t('clinic.noVisitYet')}</span>
                          )}
                        </div>
                      </TD>
                    </TRow>
                  ))}
                </tbody>
              </TableWrap>
            </div>
          )}

          {visible && visible.length > 0 && (
            <div className="divide-y divide-outline-variant/40 md:hidden">
              {visible.map((row) => (
                <div className="px-4 py-3" key={row.id}>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-title-md text-[16px] leading-5 font-semibold tabular-nums text-on-surface">{timeOnly(row.startsAt)}</p>
                      <p className="font-caption text-[11px] tabular-nums text-on-surface-variant">
                        {t('clinic.duration', { count: Math.round((new Date(row.endsAt).getTime() - new Date(row.startsAt).getTime()) / 60_000) })}
                      </p>
                    </div>
                    <StatusChip tone={STATUS_TONE[row.status] ?? 'slate'}>{t(`adm.status.${row.status}` as never)}</StatusChip>
                  </div>
                  <div className="mt-2">
                    <PersonCell
                      meta={
                        <span className="inline-flex items-center gap-1.5">
                          {row.patient.medicalRecordNumber && (
                            <span className="ltr-value">{row.patient.medicalRecordNumber}</span>
                          )}
                          <span>{tr(row.reason ?? '—')}</span>
                        </span>
                      }
                      name={tr(row.patient.name)}
                      person={{ id: row.patient.id, name: row.patient.name }}
                      size={32}
                    />
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 font-caption text-[11px] text-on-surface-variant">
                      <span className="material-symbols-outlined text-[14px]">location_on</span>
                      {tr(row.branch?.name ?? '—')}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Link
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-surface-container-high px-2.5 font-caption-bold text-[11px] text-on-surface"
                        to={`/clinic/patient/${row.patient.id}`}
                      >
                        <span className="material-symbols-outlined text-[16px]">folder_open</span>
                        {t('clinic.openRecord')}
                      </Link>
                      {row.visitId ? (
                        <Link
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-primary-container px-2.5 font-caption-bold text-[11px] text-on-primary"
                          to={`/clinic/visit/${row.visitId}`}
                        >
                          <span className="material-symbols-outlined text-[16px]">clinical_notes</span>
                          {t('clinic.openVisit')}
                        </Link>
                      ) : null}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </SectionCard>

        <SectionCard
          icon="event_upcoming"
          subtitle={t('clinic.weekSubtitle')}
          title={t('clinic.week')}
          trailing={<span className="font-caption text-[11px] text-on-surface-variant">{week ? t('clinic.weekCount', { count: week.length }) : ''}</span>}
        >
          {!week && <SkeletonRows columns={3} rows={2} />}
          {week && week.length === 0 && (
            <EmptyState body={t('clinic.emptyWeekBody')} icon="event_busy" title={t('clinic.emptyWeekTitle')} />
          )}
          {week && week.length > 0 && (
            <div className="divide-y divide-outline-variant/40">
              {week.map((appointment) => (
                <div className="flex items-center justify-between gap-3 px-4 py-2.5" key={appointment.id}>
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="w-[86px] shrink-0">
                      <p className="whitespace-nowrap font-caption-bold text-[11px] uppercase tracking-[0.06em] text-primary">
                        {f.date(appointment.startsAt, { weekday: 'short', day: '2-digit', month: 'short' })}
                      </p>
                      <p className="whitespace-nowrap font-title-md text-[15px] leading-5 font-semibold tabular-nums text-on-surface">
                        {timeOnly(appointment.startsAt)}
                      </p>
                    </div>
                    <PersonCell
                      meta={
                        <span className="inline-flex items-center gap-1.5">
                          {appointment.patient.medicalRecordNumber && (
                            <span className="ltr-value">{appointment.patient.medicalRecordNumber}</span>
                          )}
                          <span>{tr(appointment.reason ?? '—')}</span>
                        </span>
                      }
                      name={tr(appointment.patient.name)}
                      person={{ id: appointment.patient.id, name: appointment.patient.name }}
                      size={30}
                    />
                  </div>
                  <span className="hidden shrink-0 items-center gap-1 font-caption text-[11px] text-on-surface-variant sm:inline-flex">
                    <span className="material-symbols-outlined text-[14px]">location_on</span>
                    {tr(appointment.branch?.name ?? '—')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      </div>
    </ClinicShell>
  );
}

function todayIso() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
}

function timeOnly(iso: string) {
  return new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Africa/Cairo',
    numberingSystem: 'latn',
  }).format(new Date(iso));
}

export { dayMonthYearTime };

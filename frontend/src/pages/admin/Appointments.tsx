import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, downloadFile } from '../../lib/api';
import { useFormatters, useI18n } from '../../lib/i18n';
import { useClinical } from '../../lib/clinical-i18n';
import { AdminShell } from './AdminShell';
import { AppointmentDrawer, CancelDialog, RescheduleDialog } from './AppointmentActions';
import { dayMonthYear, dayMonthYearTime } from './dates';
import {
  EmptyState,
  ErrorState,
  FilterChips,
  GhostButton,
  PageHeader,
  Pagination,
  PersonCell,
  PrimaryButton,
  RowAction,
  SearchField,
  SectionCard,
  Select,
  SkeletonRows,
  StatStrip,
  StatusChip,
  TableWrap,
  TD,
  THead,
  TRow,
  Tag,
  type Tone,
} from '../../components/console';
import type { Appointment, Paginated } from '../../lib/types';
import { errorText } from '../../lib/errors';

type Status = 'scheduled' | 'completed' | 'cancelled' | 'no_show';
const STATUSES: Status[] = ['scheduled', 'completed', 'cancelled', 'no_show'];
const STATUS_TONE: Record<Status, Tone> = {
  scheduled: 'blue',
  completed: 'teal',
  cancelled: 'slate',
  no_show: 'amber',
};

type Doctor = { id: string; name: string; specialization: string };
type Branch = { id: string; name: string };

function todayIso() {
  return new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Africa/Cairo' }).format(new Date());
}

/** Master appointments: every booking in the clinic for one day, filtered and counted. */
export default function Appointments() {
  const { t } = useI18n();
  const f = useFormatters();
  const { tr, doctor: doctorName } = useClinical();

  const [date, setDate] = useState(todayIso);
  // The console opens on the last 30 days, like the "Last 30 days" header;
  // picking a date narrows it to that day.
  const [range, setRange] = useState<'month' | 'day'>('month');
  const [branchId, setBranchId] = useState('');
  const [doctorId, setDoctorId] = useState('');
  const [status, setStatus] = useState<Status | 'all'>('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<Appointment[] | null>(null);
  const [meta, setMeta] = useState<{ total: number; totalPages: number } | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [error, setError] = useState<string | null>(null);
  const [action, setAction] = useState<{ kind: 'view' | 'reschedule' | 'cancel'; row: Appointment } | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(false);
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);

  const window = useMemo(() => {
    if (range === 'day') {
      const start = new Date(`${date}T00:00:00+02:00`);
      const end = new Date(start.getTime() + 86_400_000);
      return { from: start.toISOString(), to: end.toISOString() };
    }
    const today = new Date(`${todayIso()}T00:00:00+02:00`);
    const start = new Date(today.getTime() - 30 * 86_400_000);
    const end = new Date(today.getTime() + 30 * 86_400_000);
    return { from: start.toISOString(), to: end.toISOString() };
  }, [date, range]);

  useEffect(() => {
    api.get<Doctor[]>('/doctors').then((res) => setDoctors(Array.isArray(res) ? res : [])).catch(() => setDoctors([]));
    api.get<Branch[]>('/branches').then((res) => setBranches(Array.isArray(res) ? res : [])).catch(() => setBranches([]));
  }, []);

  const load = useCallback(async () => {
    setError(null);
    setRows(null);
    try {
      const query: Record<string, string | number> = { from: window.from, to: window.to, page, limit: 10, order: 'asc' };
      if (status !== 'all') query.status = status;
      if (doctorId) query.doctorId = doctorId;
      if (branchId) query.branchId = branchId;
      const res = await api.get<Paginated<Appointment>>('/appointments', query);
      setRows(res.data);
      setMeta({ total: res.meta.total, totalPages: res.meta.totalPages });
    } catch (err) {
      setError(errorText(t, err, t('adm.loadError')));
      setRows([]);
    }
  }, [window, status, doctorId, branchId, page, t]);

  const afterAction = (message: string) => {
    setAction(null);
    setFlash(message);
    void load();
    void loadCounts();
    setTimeout(() => setFlash((current) => (current === message ? null : current)), 4000);
  };

  const loadCounts = useCallback(async () => {
    const base: Record<string, string> = { from: window.from, to: window.to, limit: '1' };
    if (doctorId) base.doctorId = doctorId;
    if (branchId) base.branchId = branchId;
    try {
      const results = await Promise.all(
        STATUSES.map((item) => api.get<Paginated<Appointment>>('/appointments', { ...base, status: item })),
      );
      const next: Record<string, number> = {};
      STATUSES.forEach((item, index) => {
        next[item] = results[index].meta.total;
      });
      next.all = STATUSES.reduce((sum, item) => sum + (next[item] ?? 0), 0);
      setCounts(next);
    } catch {
      setCounts({});
    }
  }, [window, doctorId, branchId]);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    void loadCounts();
  }, [loadCounts]);

  // The list endpoint has no free-text search, so the field filters the page in front of you.
  const visible = useMemo(() => {
    if (!rows) return null;
    const needle = search.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter((row) =>
      [row.patient.name, row.patient.phone ?? '', row.doctor.name, row.doctor.specialization, row.reason ?? '']
        .join(' ')
        .toLowerCase()
        .includes(needle),
    );
  }, [rows, search]);

  const total = counts.all ?? 0;
  const noShow = counts.no_show ?? 0;
  const stats = [
    { icon: 'event', label: t('adm.apptToday'), value: total, hint: range === 'day' ? dayMonthYear(f, `${date}T00:00:00+02:00`) : t('adm.last30') },
    { icon: 'event_available', label: t('adm.apptScheduled'), value: counts.scheduled ?? 0, hint: total ? `${Math.round(((counts.scheduled ?? 0) / total) * 100)}% ${t('adm.ofTotal', { total })}` : undefined },
    { icon: 'check_circle', label: t('adm.apptCompleted'), value: counts.completed ?? 0, hint: total ? `${Math.round(((counts.completed ?? 0) / total) * 100)}% ${t('adm.ofTotal', { total })}` : undefined },
    { icon: 'person_off', label: t('adm.apptNoShowRate'), value: total ? `${Math.round((noShow / total) * 1000) / 10}%` : '—', hint: `${noShow} ${t('adm.status.no_show')}`, tone: 'amber' as Tone },
  ];

  // The export route needs the session token, so the file is fetched and saved as a blob.
  const exportCsv = async () => {
    setExporting(true);
    setExportError(false);
    try {
      const query: Record<string, string> = { from: window.from, to: window.to };
      if (status !== 'all') query.status = status;
      if (doctorId) query.doctorId = doctorId;
      if (branchId) query.branchId = branchId;
      await downloadFile('/appointments/export.csv', query, `appointments-${date}.csv`);
    } catch {
      setExportError(true);
    } finally {
      setExporting(false);
    }
  };

  const filtersActive = Boolean(search || branchId || doctorId || status !== 'all');
  const clearFilters = () => {
    setSearch('');
    setBranchId('');
    setDoctorId('');
    setStatus('all');
    setPage(1);
  };

  return (
    <AdminShell>
      <PageHeader
        actions={
          <>
            <GhostButton icon="download" onClick={() => void exportCsv()}>
              {exporting ? t('adm.dash.exporting') : t('adm.exportCsv')}
            </GhostButton>
            <PrimaryButton icon="refresh" onClick={() => void load()}>
              {t('adm.refresh')}
            </PrimaryButton>
          </>
        }
        count={total ? t('adm.apptCount', { count: total }) : undefined}
        overline={t('adm.overline.appointments')}
        subtitle={t('adm.apptSubtitle')}
        title={t('adm.apptTitle')}
      >
        {exportError && <p className="mt-2 font-caption text-[11px] text-error">{t('adm.dash.exportError')}</p>}
      </PageHeader>

      <div className="space-y-4 px-4 py-4 lg:px-8 lg:py-6">
        {flash && (
          <div className="flex items-center gap-2 rounded-xl border border-primary/30 bg-secondary-container/60 px-3.5 py-2.5 font-caption-bold text-[11px] text-primary-container">
            <span className="material-symbols-outlined text-[16px]">check_circle</span>
            {flash}
          </div>
        )}
        <StatStrip items={stats} />

        <SectionCard
          flush
          icon="filter_list"
          subtitle={t('adm.filtersNote')}
          title={t('adm.filters')}
          trailing={
            filtersActive ? (
              <button className="inline-flex h-8 items-center gap-1 rounded-lg px-2 font-caption-bold text-[11px] text-primary hover:bg-surface-container-high" onClick={clearFilters} type="button">
                <span className="material-symbols-outlined text-[15px]">filter_alt_off</span>
                {t('adm.clearFilters')}
              </button>
            ) : undefined
          }
        >
          <div className="flex flex-wrap items-center gap-2 border-b border-outline-variant/50 px-4 py-3">
            <SearchField className="min-w-[220px] flex-1" onChange={(value) => setSearch(value)} placeholder={t('adm.searchAppointments')} value={search} />
            <div className="relative inline-flex h-10 items-center gap-1.5 rounded-xl border border-outline-variant/60 bg-surface-container-lowest px-3 font-caption text-caption text-on-surface">
              <span className="material-symbols-outlined text-[17px] text-on-surface-variant">calendar_month</span>
              <span className="tabular-nums">{dayMonthYear(f, `${date}T00:00:00+02:00`)}</span>
              <input
                aria-label={t('adm.date')}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                onChange={(event) => {
                  setDate(event.target.value || todayIso());
                  setRange('day');
                  setPage(1);
                }}
                type="date"
                value={date}
              />
            </div>
            <button
              className={`inline-flex h-10 items-center rounded-xl px-3 font-caption-bold text-caption-bold transition-colors ${
                range === 'month' ? 'bg-primary-container text-on-primary' : 'border border-outline-variant/60 bg-surface-container-lowest text-on-surface hover:bg-surface-container-low'
              }`}
              onClick={() => {
                setRange('month');
                setPage(1);
              }}
              type="button"
            >
              {t('adm.last30')}
            </button>
            <Select
              ariaLabel={t('adm.colBranch')}
              onChange={(value) => {
                setBranchId(value);
                setPage(1);
              }}
              value={branchId}
            >
              <option value="">{t('adm.allBranches')}</option>
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {tr(branch.name)}
                </option>
              ))}
            </Select>
            <Select
              ariaLabel={t('adm.colDoctor')}
              onChange={(value) => {
                setDoctorId(value);
                setPage(1);
              }}
              value={doctorId}
            >
              <option value="">{t('adm.allDoctors')}</option>
              {doctors.map((doctor) => (
                <option key={doctor.id} value={doctor.id}>
                  {doctorName(doctor.name)}
                </option>
              ))}
            </Select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant/50 px-4 py-2.5">
            <FilterChips
              onChange={(value) => {
                setStatus(value);
                setPage(1);
              }}
              options={[
                { value: 'all' as const, label: t('adm.statusAll'), count: counts.all ?? 0 },
                ...STATUSES.map((item) => ({ value: item, label: t(`adm.status.${item}` as never), count: counts[item] ?? 0 })),
              ]}
              value={status}
            />
            {search && <p className="font-caption text-[11px] text-on-surface-variant">{t('adm.filteredOnPage')}</p>}
          </div>

          {!visible && !error && <SkeletonRows columns={5} />}
          {error && <ErrorState message={error} retry={() => void load()} retryLabel={t('adm.retry')} />}

          {visible && visible.length === 0 && !error && (
            <EmptyState
              action={
                filtersActive ? (
                  <button className="inline-flex h-9 items-center rounded-xl bg-surface-container-high px-3 font-caption-bold text-caption-bold text-on-surface" onClick={clearFilters} type="button">
                    {t('adm.clearFilters')}
                  </button>
                ) : undefined
              }
              body={t('adm.apptEmptyBody')}
              icon="event_busy"
              title={t('adm.apptEmptyTitle')}
            />
          )}

          {visible && visible.length > 0 && (
            <div className="hidden md:block">
              <TableWrap minWidth={980}>
                <THead
                  columns={[
                    { key: 'when', label: t('adm.colWhen') },
                    { key: 'patient', label: t('adm.colPatient') },
                    { key: 'doctor', label: t('adm.colDoctor') },
                    { key: 'reason', label: t('adm.colReason') },
                    { key: 'branch', label: t('adm.colBranch') },
                    { key: 'status', label: t('adm.colStatus') },
                    { key: 'actions', label: t('adm.colActions'), align: 'end' },
                  ]}
                />
                <tbody>
                  {visible.map((row) => (
                    <TRow key={row.id}>
                      <TD>
                        <p className="whitespace-nowrap font-body-md text-body-md font-semibold tabular-nums text-on-surface">{dayMonthYearTime(f, row.startsAt)}</p>
                        <p className="font-caption text-[11px] text-on-surface-variant">{row.branch ? tr(row.branch.name) : t('adm.noBranch')}</p>
                      </TD>
                      <TD>
                        <PersonCell
                          meta={
                            <span className="ltr-value">
                              {row.patient.medicalRecordNumber
                                ? `${row.patient.medicalRecordNumber} · `
                                : ''}
                              {row.patient.phone ?? t('adm.noPhone')}
                            </span>
                          }
                          name={tr(row.patient.name)}
                          person={{ id: row.patient.id, name: row.patient.name }}
                        />
                      </TD>
                      <TD>
                        <PersonCell
                          meta={tr(row.doctor.specialization)}
                          name={doctorName(row.doctor.name)}
                          person={{ id: row.doctor.id, name: row.doctor.name }}
                        />
                      </TD>
                      <TD>{row.reason ? <Tag>{tr(row.reason)}</Tag> : <span className="text-on-surface-variant">—</span>}</TD>
                      <TD>
                        <span className="font-caption text-caption text-on-surface-variant">{row.branch ? tr(row.branch.name) : t('adm.noBranch')}</span>
                      </TD>
                      <TD>
                        <StatusChip tone={STATUS_TONE[row.status]}>{t(`adm.status.${row.status}` as never)}</StatusChip>
                      </TD>
                      <TD align="end">
                        <div className="flex items-center justify-end gap-1">
                          <RowAction icon="visibility" label={t('adm.apptAct.view')} onClick={() => setAction({ kind: 'view', row })} />
                          {row.status === 'scheduled' && (
                            <>
                              <RowAction icon="event_repeat" label={t('adm.apptAct.reschedule')} onClick={() => setAction({ kind: 'reschedule', row })} />
                              <RowAction danger icon="cancel" label={t('adm.apptAct.cancel')} onClick={() => setAction({ kind: 'cancel', row })} />
                            </>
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
                    <div className="min-w-0">
                      <p className="font-body-md text-body-md font-semibold tabular-nums text-on-surface">{dayMonthYearTime(f, row.startsAt)}</p>
                      <p className="font-caption text-[11px] text-on-surface-variant">{row.branch ? tr(row.branch.name) : t('adm.noBranch')}</p>
                    </div>
                    <StatusChip tone={STATUS_TONE[row.status]}>{t(`adm.status.${row.status}` as never)}</StatusChip>
                  </div>
                  <div className="mt-2 flex items-center gap-2.5">
                    <PersonCell
                      meta={
                        <span className="ltr-value">
                          {row.patient.medicalRecordNumber
                            ? `${row.patient.medicalRecordNumber} · `
                            : ''}
                          {row.patient.phone ?? t('adm.noPhone')}
                        </span>
                      }
                      name={tr(row.patient.name)}
                      person={{ id: row.patient.id, name: row.patient.name }}
                      size={32}
                    />
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <PersonCell meta={tr(row.doctor.specialization)} name={doctorName(row.doctor.name)} person={{ id: row.doctor.id, name: row.doctor.name }} size={26} />
                    {row.reason && <Tag>{tr(row.reason)}</Tag>}
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <button
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-surface-container-high px-2.5 font-caption-bold text-[11px] text-on-surface"
                      onClick={() => setAction({ kind: 'view', row })}
                      type="button"
                    >
                      <span className="material-symbols-outlined text-[15px]">visibility</span>
                      {t('adm.apptAct.view')}
                    </button>
                    {row.status === 'scheduled' && (
                      <>
                        <button
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-surface-container-high px-2.5 font-caption-bold text-[11px] text-on-surface"
                          onClick={() => setAction({ kind: 'reschedule', row })}
                          type="button"
                        >
                          <span className="material-symbols-outlined text-[15px]">event_repeat</span>
                          {t('adm.apptAct.reschedule')}
                        </button>
                        <button
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-error-container/60 px-2.5 font-caption-bold text-[11px] text-on-error-container"
                          onClick={() => setAction({ kind: 'cancel', row })}
                          type="button"
                        >
                          <span className="material-symbols-outlined text-[15px]">event_busy</span>
                          {t('adm.apptAct.cancel')}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {meta && meta.total > 0 && (
            <Pagination
              onPage={setPage}
              page={page}
              summary={t('adm.showing', { from: (page - 1) * 10 + 1, to: Math.min(page * 10, meta.total), total: meta.total })}
              totalPages={Math.max(1, meta.totalPages)}
            />
          )}
        </SectionCard>
      </div>

      {action?.kind === 'view' && (
        <AppointmentDrawer
          appointment={action.row}
          onCancel={() => setAction({ kind: 'cancel', row: action.row })}
          onClose={() => setAction(null)}
          onReschedule={() => setAction({ kind: 'reschedule', row: action.row })}
        />
      )}
      {action?.kind === 'reschedule' && (
        <RescheduleDialog appointment={action.row} onClose={() => setAction(null)} onDone={() => afterAction(t('adm.apptAct.moved'))} />
      )}
      {action?.kind === 'cancel' && (
        <CancelDialog appointment={action.row} onClose={() => setAction(null)} onDone={() => afterAction(t('adm.apptAct.cancelled'))} />
      )}
    </AdminShell>
  );
}

import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, downloadFile } from '../../lib/api';
import { useFormatters, useI18n } from '../../lib/i18n';
import { useClinical } from '../../lib/clinical-i18n';
import { useSession } from '../../lib/session';
import { AdminShell } from './AdminShell';
import {
  EmptyState,
  ErrorState,
  GhostButton,
  PageHeader,
  PersonCell,
  PrimaryButton,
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
  type Stat,
} from '../../components/console';
import type { Appointment, Paginated } from '../../lib/types';
import { errorText } from '../../lib/errors';

type Doctor = { id: string; name: string; specialization: string };
type Branch = { id: string; name: string; address: string | null };
type PatientLite = { id: string; name: string; gender?: 'male' | 'female' | null; createdAt: string };
type Period = '7' | '30' | '90' | '365';

type Bucket = {
  key: string;
  label: string;
  completed: number;
  scheduled: number;
  cancelled: number;
  no_show: number;
  total: number;
};

const DAY = 86_400_000;
const CAIRO = 'Africa/Cairo';

function dayKey(date: Date) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: CAIRO, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}
function startOfDayKey(key: string) {
  return new Date(`${key}T00:00:00+02:00`);
}
function weekdayOfKey(key: string) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Every appointment in a window, page by page. The list endpoint caps a page at 100. */
async function fetchAppointments(from: Date, to: Date, branchId: string) {
  const out: Appointment[] = [];
  for (let page = 1; page <= 20; page += 1) {
    const query: Record<string, string | number> = {
      from: from.toISOString(),
      to: to.toISOString(),
      limit: 100,
      page,
      order: 'asc',
    };
    if (branchId) query.branchId = branchId;
    const res = await api.get<Paginated<Appointment>>('/appointments', query);
    out.push(...res.data);
    if (page >= res.meta.totalPages) break;
  }
  return out;
}

async function fetchPatients() {
  const out: PatientLite[] = [];
  for (let page = 1; page <= 20; page += 1) {
    const res = await api.get<Paginated<PatientLite>>('/patients', { limit: 100, page });
    out.push(...res.data);
    if (page >= res.meta.totalPages) break;
  }
  return out;
}

/**
 * The clinic dashboard: a period and branch header, six KPI tiles, the cancellation and
 * no-show rates with their bars, the daily status chart, and the by-doctor and by-branch
 * breakdowns. Every number is counted from the clinic's own appointments and patients in
 * the chosen window; nothing here is a fixed figure.
 */
export default function Dashboard() {
  const { t } = useI18n();
  const f = useFormatters();
  const { tr, doctor: doctorName } = useClinical();
  const { clinic } = useSession();

  const [period, setPeriod] = useState<Period>('30');
  const [branchId, setBranchId] = useState('');
  const [branches, setBranches] = useState<Branch[]>([]);
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [rows, setRows] = useState<Appointment[] | null>(null);
  const [patients, setPatients] = useState<PatientLite[]>([]);
  const [prior, setPrior] = useState<{ total: number; patients: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exportError, setExportError] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [nonce, setNonce] = useState(0);

  const window = useMemo(() => {
    const todayStart = startOfDayKey(dayKey(new Date()));
    const count = Number(period);
    const from = new Date(todayStart.getTime() - (count - 1) * DAY);
    const to = new Date(todayStart.getTime() + DAY);
    const priorFrom = new Date(from.getTime() - count * DAY);
    return { from, to, priorFrom, priorTo: from };
  }, [period]);

  useEffect(() => {
    api.get<Branch[]>('/branches').then((res) => setBranches(Array.isArray(res) ? res : [])).catch(() => setBranches([]));
    api
      .get<{ data: Doctor[] }>('/doctors')
      .then((res) => setDoctors(Array.isArray(res?.data) ? res.data : []))
      .catch(() => setDoctors([]));
  }, []);

  const load = useCallback(async () => {
    setError(null);
    setRows(null);
    try {
      const [current, priorRows, allPatients] = await Promise.all([
        fetchAppointments(window.from, window.to, branchId),
        fetchAppointments(window.priorFrom, window.priorTo, branchId),
        fetchPatients(),
      ]);
      setRows(current);
      setPatients(allPatients);
      setPrior({
        total: priorRows.length,
        patients: allPatients.filter((p) => {
          const at = new Date(p.createdAt).getTime();
          return at >= window.priorFrom.getTime() && at < window.priorTo.getTime();
        }).length,
      });
    } catch (err) {
      setError(errorText(t, err, t('adm.dash.loadError')));
      setRows([]);
    }
  }, [window, branchId, t]);

  useEffect(() => {
    void load();
  }, [load, nonce]);

  const counts = useMemo(() => {
    const base = { total: 0, completed: 0, scheduled: 0, cancelled: 0, no_show: 0 };
    for (const row of rows ?? []) {
      base.total += 1;
      base[row.status] += 1;
    }
    return base;
  }, [rows]);

  const newPatients = useMemo(
    () =>
      patients.filter((p) => {
        const at = new Date(p.createdAt).getTime();
        return at >= window.from.getTime() && at < window.to.getTime();
      }).length,
    [patients, window],
  );

  const doctorRows = useMemo(() => {
    const map = new Map<string, { id: string; name: string; specialization: string; total: number; completed: number; cancelled: number; no_show: number }>();
    for (const doctor of doctors) {
      map.set(doctor.id, { ...doctor, total: 0, completed: 0, cancelled: 0, no_show: 0 });
    }
    for (const row of rows ?? []) {
      const entry = map.get(row.doctor.id) ?? {
        id: row.doctor.id,
        name: row.doctor.name,
        specialization: row.doctor.specialization,
        total: 0,
        completed: 0,
        cancelled: 0,
        no_show: 0,
      };
      entry.total += 1;
      if (row.status === 'completed') entry.completed += 1;
      if (row.status === 'cancelled') entry.cancelled += 1;
      if (row.status === 'no_show') entry.no_show += 1;
      map.set(row.doctor.id, entry);
    }
    return [...map.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  }, [doctors, rows]);

  const branchRows = useMemo(() => {
    const map = new Map<string, { id: string; name: string; address: string | null; total: number; completed: number; no_show: number }>();
    for (const branch of branches) {
      map.set(branch.id, { ...branch, total: 0, completed: 0, no_show: 0 });
    }
    for (const row of rows ?? []) {
      if (!row.branch) continue;
      const entry = map.get(row.branch.id) ?? { id: row.branch.id, name: row.branch.name, address: row.branch.address, total: 0, completed: 0, no_show: 0 };
      entry.total += 1;
      if (row.status === 'completed') entry.completed += 1;
      if (row.status === 'no_show') entry.no_show += 1;
      map.set(row.branch.id, entry);
    }
    return [...map.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  }, [branches, rows]);

  const buckets = useMemo<Bucket[]>(() => {
    const span = Math.round((window.to.getTime() - window.from.getTime()) / DAY);
    const mode: 'day' | 'week' | 'month' = span <= 45 ? 'day' : span <= 200 ? 'week' : 'month';
    const keyFor = (iso: string) => {
      const key = dayKey(new Date(iso));
      if (mode === 'day') return key;
      if (mode === 'month') return key.slice(0, 7);
      const offset = (weekdayOfKey(key) + 6) % 7;
      return dayKey(new Date(startOfDayKey(key).getTime() - offset * DAY));
    };
    const label = (key: string) => {
      if (mode === 'month') return f.date(`${key}-01T00:00:00+02:00`, { month: 'short', year: '2-digit' });
      return f.shortDate(startOfDayKey(key).toISOString());
    };

    const out: Bucket[] = [];
    const endKey = keyFor(new Date(window.to.getTime() - 1).toISOString());
    let cursorKey = keyFor(window.from.toISOString());
    let guard = 0;
    while (cursorKey <= endKey && guard < 400) {
      out.push({ key: cursorKey, label: label(cursorKey), completed: 0, scheduled: 0, cancelled: 0, no_show: 0, total: 0 });
      const step = mode === 'day' ? DAY : mode === 'week' ? 7 * DAY : 0;
      if (mode === 'month') {
        const [y, m] = cursorKey.split('-').map(Number);
        cursorKey = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
      } else {
        cursorKey = keyFor(new Date(startOfDayKey(cursorKey).getTime() + step).toISOString());
      }
      guard += 1;
    }
    const index = new Map(out.map((bucket, position) => [bucket.key, position]));
    for (const row of rows ?? []) {
      const position = index.get(keyFor(row.startsAt));
      if (position === undefined) continue;
      const bucket = out[position];
      bucket[row.status] += 1;
      bucket.total += 1;
    }
    return out;
  }, [rows, window, f]);

  const rate = (part: number, whole: number) => (whole ? (part / whole) * 100 : 0);
  const pctText = (value: number) => `${f.number(value, { maximumFractionDigits: 1, minimumFractionDigits: 1 })}%`;
  const cancelRate = rate(counts.cancelled, counts.total);
  const noShowRate = rate(counts.no_show, counts.total);

  const delta = (current: number, before: number | undefined) => {
    if (!before) return null;
    return ((current - before) / before) * 100;
  };
  const apptDelta = delta(counts.total, prior?.total);
  const patientDelta = delta(newPatients, prior?.patients);

  const kpis: Stat[] = [
    {
      icon: 'event',
      label: t('adm.dash.kpi.appointments'),
      value: f.number(counts.total),
      hint:
        apptDelta === null
          ? t('adm.dash.noPrior')
          : t('adm.dash.vsPrior', { value: `${f.number(apptDelta, { maximumFractionDigits: 1, signDisplay: 'exceptZero' })}%` }),
    },
    {
      icon: 'event_available',
      label: t('adm.dash.kpi.completed'),
      value: f.number(counts.completed),
      hint: t('adm.dash.completionRate', { value: pctText(rate(counts.completed, counts.total)) }),
      tone: 'green',
    },
    {
      icon: 'event_busy',
      label: t('adm.dash.kpi.cancelled'),
      value: f.number(counts.cancelled),
      hint: t('adm.dash.cancelRateHint', { value: pctText(cancelRate) }),
      tone: 'red',
    },
    {
      icon: 'person_off',
      label: t('adm.dash.kpi.noShow'),
      value: f.number(counts.no_show),
      hint: t('adm.dash.missedHint', { value: pctText(noShowRate) }),
      tone: 'amber',
    },
    {
      icon: 'clinical_notes',
      label: t('adm.dash.kpi.visits'),
      value: f.number(counts.completed),
      hint: t('adm.dash.visitsHint'),
      tone: 'blue',
    },
    {
      icon: 'group_add',
      label: t('adm.dash.kpi.newPatients'),
      value: f.number(newPatients),
      hint:
        patientDelta === null
          ? t('adm.dash.newPatientsHint')
          : t('adm.dash.vsPrior', { value: `${f.number(patientDelta, { maximumFractionDigits: 1, signDisplay: 'exceptZero' })}%` }),
      tone: 'violet',
    },
  ];

  const reminderChannels = [
    clinic?.messaging.sms ? t('adm.dash.chSms') : null,
    clinic?.messaging.whatsapp ? t('adm.dash.chWhatsapp') : null,
    clinic?.messaging.push ? t('adm.dash.chPush') : null,
  ].filter(Boolean) as string[];

  // The export route needs the bearer token, so the file is fetched and handed to the
  // browser as a blob rather than linked to directly.
  const exportReport = async () => {
    setExporting(true);
    setExportError(false);
    try {
      const query: Record<string, string> = { from: window.from.toISOString(), to: window.to.toISOString() };
      if (branchId) query.branchId = branchId;
      await downloadFile(
        '/appointments/export.csv',
        query,
        `appointments-${dayKey(window.from)}-${dayKey(new Date(window.to.getTime() - DAY))}.csv`,
      );
    } catch {
      setExportError(true);
    } finally {
      setExporting(false);
    }
  };

  return (
    <AdminShell>
      <PageHeader
        actions={
          <>
            <Select ariaLabel={t('adm.dash.range')} onChange={(value) => setPeriod(value as Period)} value={period}>
              <option value="7">{t('adm.dash.last7')}</option>
              <option value="30">{t('adm.dash.last30')}</option>
              <option value="90">{t('adm.dash.last90')}</option>
              <option value="365">{t('adm.dash.last365')}</option>
            </Select>
            <Select ariaLabel={t('adm.dash.branchFilter')} onChange={setBranchId} value={branchId}>
              <option value="">{t('adm.dash.allBranches')}</option>
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {tr(branch.name)}
                </option>
              ))}
            </Select>
            <GhostButton icon="download" onClick={() => void exportReport()}>
              {exporting ? t('adm.dash.exporting') : t('adm.dash.export')}
            </GhostButton>
            <PrimaryButton icon="refresh" onClick={() => setNonce((value) => value + 1)}>
              {t('adm.refresh')}
            </PrimaryButton>
          </>
        }
        overline={t('adm.overline.dashboard')}
        subtitle={t('adm.dash.subtitle')}
        title={t('adm.dash.title')}
      >
        <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 font-caption text-[11px] text-on-surface-variant">
          <span className="material-symbols-outlined text-[14px]">calendar_month</span>
          <span>{t('adm.dash.window', { from: f.date(window.from.toISOString(), { day: '2-digit', month: 'short', year: 'numeric' }), to: f.date(new Date(window.to.getTime() - 1).toISOString(), { day: '2-digit', month: 'short', year: 'numeric' }) })}</span>
          <span className="text-on-surface-variant/60">{t('adm.dash.cairoNote')}</span>
          {exportError && <span className="text-error">{t('adm.dash.exportError')}</span>}
        </p>
      </PageHeader>

      <div className="space-y-4 px-4 py-4 lg:px-8 lg:py-6">
        {error ? (
          <ErrorState message={error} retry={() => setNonce((value) => value + 1)} retryLabel={t('adm.retry')} />
        ) : (
          <>
            <StatStrip className="grid-cols-2 md:grid-cols-3 xl:grid-cols-6" items={kpis} />

            <div className="grid gap-4 lg:grid-cols-2">
              <SectionCard
                icon="event_busy"
                subtitle={t('adm.dash.cancelRateSub')}
                title={t('adm.dash.cancelRateTitle')}
                trailing={<Tag tone="red">{t('adm.dash.ofBookings', { count: f.number(counts.cancelled), total: f.number(counts.total) })}</Tag>}
              >
                <p className="font-title-lg text-[30px] leading-9 font-semibold tabular-nums text-on-surface">{pctText(cancelRate)}</p>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-surface-container-high">
                  <div className="h-full rounded-full bg-error" style={{ width: `${Math.min(100, cancelRate)}%` }} />
                </div>
                <p className="mt-2 font-caption text-[11px] text-on-surface-variant">
                  {t('adm.dash.cutoffNote', { hours: f.number(clinic?.cancellationCutoffHours ?? 0) })}
                </p>
              </SectionCard>

              <SectionCard
                icon="person_off"
                subtitle={t('adm.dash.noShowSub')}
                title={t('adm.dash.noShowTitle')}
                trailing={<Tag tone="amber">{t('adm.dash.ofBookings', { count: f.number(counts.no_show), total: f.number(counts.total) })}</Tag>}
              >
                <p className="font-title-lg text-[30px] leading-9 font-semibold tabular-nums text-on-surface">{pctText(noShowRate)}</p>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-surface-container-high">
                  <div className="h-full rounded-full bg-[#b47800]" style={{ width: `${Math.min(100, noShowRate)}%` }} />
                </div>
                <p className="mt-2 font-caption text-[11px] text-on-surface-variant">
                  {reminderChannels.length ? t('adm.dash.remindersNote', { channels: reminderChannels.join(', ') }) : t('adm.dash.remindersOff')}
                </p>
              </SectionCard>
            </div>

            <SectionCard
              icon="bar_chart"
              subtitle={t('adm.dash.dynamicsSub')}
              title={t('adm.dash.dynamics')}
              trailing={
                <div className="flex flex-wrap items-center gap-2.5">
                  {(
                    [
                      ['completed', 'bg-[#0f6b4f]', t('adm.status.completed')],
                      ['scheduled', 'bg-[#a7ded2]', t('adm.status.scheduled')],
                      ['cancelled', 'bg-[#e05c58]', t('adm.status.cancelled')],
                      ['no_show', 'bg-[#e6a63c]', t('adm.status.no_show')],
                    ] as const
                  ).map(([key, color, label]) => (
                    <span className="inline-flex items-center gap-1.5 font-caption text-[11px] text-on-surface-variant" key={key}>
                      <span className={`h-2.5 w-2.5 rounded-sm ${color}`} />
                      {label}
                    </span>
                  ))}
                </div>
              }
            >
              {rows === null ? (
                <SkeletonRows columns={2} rows={4} />
              ) : counts.total === 0 ? (
                <EmptyState body={t('adm.dash.emptyBody')} icon="event_busy" title={t('adm.dash.emptyTitle')} />
              ) : (
                <>
                  <Chart buckets={buckets} label={t('adm.dash.dynamics')} />
                  <p className="mt-1 flex items-center gap-1 font-caption text-[11px] text-on-surface-variant lg:hidden">
                    <span className="material-symbols-outlined text-[14px]">swipe</span>
                    {t('adm.dash.scrollHint')}
                  </p>
                </>
              )}
            </SectionCard>

            <div className="grid gap-4 2xl:grid-cols-2">
              <SectionCard
                flush
                icon="stethoscope"
                subtitle={t('adm.dash.byDoctorSub')}
                title={t('adm.dash.byDoctor')}
                trailing={<Tag tone="teal">{t('adm.dash.doctorsActive', { count: f.number(doctorRows.filter((row) => row.total > 0).length) })}</Tag>}
              >
                {rows === null ? (
                  <div className="p-4">
                    <SkeletonRows columns={4} rows={4} />
                  </div>
                ) : (
                  <>
                    <div className="hidden lg:block">
                      <TableWrap minWidth={600}>
                        <THead
                          columns={[
                            { key: 'doctor', label: t('adm.dash.col.doctor') },
                            { key: 'total', label: t('adm.dash.col.total'), align: 'end' },
                            { key: 'done', label: t('adm.dash.col.done'), align: 'end' },
                            { key: 'cancel', label: t('adm.dash.col.cancel'), align: 'end' },
                            { key: 'noShow', label: t('adm.dash.col.noShow'), align: 'end' },
                            { key: 'rate', label: t('adm.dash.col.rate'), align: 'end' },
                          ]}
                        />
                        <tbody>
                          {doctorRows.map((row) => (
                            <TRow key={row.id}>
                              <TD>
                                <PersonCell
                                  meta={tr(row.specialization)}
                                  name={doctorName(row.name)}
                                  person={{ id: row.id, name: row.name }}
                                  size={32}
                                />
                              </TD>
                              <TD align="end" className="tabular-nums font-semibold">{f.number(row.total)}</TD>
                              <TD align="end">
                                <StatusChip tone="green">{f.number(row.completed)}</StatusChip>
                              </TD>
                              <TD align="end" className="tabular-nums text-on-surface-variant">{f.number(row.cancelled)}</TD>
                              <TD align="end">
                                <StatusChip tone="amber">{f.number(row.no_show)}</StatusChip>
                              </TD>
                              <TD align="end">
                                <div className="flex items-center justify-end gap-2">
                                  <div className="h-1.5 w-14 overflow-hidden rounded-full bg-surface-container-high">
                                    <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, rate(row.completed, row.total))}%` }} />
                                  </div>
                                  <span className="w-12 text-end tabular-nums text-on-surface-variant">{row.total ? pctText(rate(row.completed, row.total)) : '—'}</span>
                                </div>
                              </TD>
                            </TRow>
                          ))}
                        </tbody>
                      </TableWrap>
                    </div>

                    <ul className="divide-y divide-outline-variant/40 lg:hidden">
                      {doctorRows.map((row) => (
                        <li className="px-4 py-3" key={row.id}>
                          <div className="flex items-center justify-between gap-2">
                            <PersonCell name={doctorName(row.name)} person={{ id: row.id, name: row.name }} size={30} />
                            <span className="font-caption-bold text-[11px] tabular-nums text-on-surface-variant">{row.total ? pctText(rate(row.completed, row.total)) : '—'}</span>
                          </div>
                          <p className="mt-1 font-caption text-[11px] text-on-surface-variant">{tr(row.specialization)}</p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            <Tag tone="slate">{t('adm.dash.col.total')} {f.number(row.total)}</Tag>
                            <Tag tone="green">{t('adm.dash.col.done')} {f.number(row.completed)}</Tag>
                            <Tag tone="slate">{t('adm.dash.col.cancel')} {f.number(row.cancelled)}</Tag>
                            <Tag tone="amber">{t('adm.dash.col.noShow')} {f.number(row.no_show)}</Tag>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </SectionCard>

              <SectionCard
                flush
                icon="apartment"
                subtitle={t('adm.dash.byBranchSub')}
                title={t('adm.dash.byBranch')}
                trailing={<Tag tone="teal">{t('adm.dash.branchesActive', { count: f.number(branchRows.length) })}</Tag>}
              >
                {rows === null ? (
                  <div className="p-4">
                    <SkeletonRows columns={3} rows={3} />
                  </div>
                ) : (
                  <>
                    <div className="hidden lg:block">
                      <TableWrap minWidth={520}>
                        <THead
                          columns={[
                            { key: 'branch', label: t('adm.dash.col.branch') },
                            { key: 'appts', label: t('adm.dash.col.appts'), align: 'end' },
                            { key: 'completed', label: t('adm.dash.col.completed'), align: 'end' },
                            { key: 'noShow', label: t('adm.dash.col.noShow'), align: 'end' },
                          ]}
                        />
                        <tbody>
                          {branchRows.map((row) => (
                            <TRow key={row.id}>
                              <TD>
                                <p className="font-body-md text-body-md font-semibold text-on-surface">{tr(row.name)}</p>
                                {row.address && (
                                  <p className="truncate font-caption text-[11px] text-on-surface-variant" dir="auto">
                                    {tr(row.address)}
                                  </p>
                                )}
                              </TD>
                              <TD align="end" className="tabular-nums font-semibold">{f.number(row.total)}</TD>
                              <TD align="end">
                                <div className="flex items-center justify-end gap-2">
                                  <StatusChip tone="green">{f.number(row.completed)}</StatusChip>
                                  <span className="w-12 text-end font-caption text-[11px] tabular-nums text-on-surface-variant">
                                    {row.total ? pctText(rate(row.completed, row.total)) : '—'}
                                  </span>
                                </div>
                              </TD>
                              <TD align="end">
                                <StatusChip tone="amber">{f.number(row.no_show)}</StatusChip>
                              </TD>
                            </TRow>
                          ))}
                        </tbody>
                      </TableWrap>
                    </div>

                    <ul className="divide-y divide-outline-variant/40 lg:hidden">
                      {branchRows.map((row) => (
                        <li className="px-4 py-3" key={row.id}>
                          <div className="flex items-center justify-between gap-2">
                            <p className="font-body-md text-body-md font-semibold text-on-surface">{tr(row.name)}</p>
                            <span className="font-caption-bold text-[11px] tabular-nums text-on-surface-variant">{f.number(row.total)}</span>
                          </div>
                          {row.address && (
                            <p className="mt-0.5 font-caption text-[11px] text-on-surface-variant" dir="auto">
                              {tr(row.address)}
                            </p>
                          )}
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            <Tag tone="green">{t('adm.dash.col.completed')} {f.number(row.completed)}</Tag>
                            <Tag tone="amber">{t('adm.dash.col.noShow')} {f.number(row.no_show)}</Tag>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </>
                )}

                <div className="flex items-center justify-between gap-2 border-t border-outline-variant/50 bg-surface-container-low px-4 py-2.5">
                  <p className="font-caption-bold text-[10px] uppercase tracking-[0.1em] text-on-surface-variant">{t('adm.dash.combined')}</p>
                  <p className="font-caption-bold text-[11px] tabular-nums text-on-surface">{t('adm.dash.totalAppts', { count: f.number(counts.total) })}</p>
                </div>
              </SectionCard>
            </div>
          </>
        )}
      </div>
    </AdminShell>
  );
}

/** The stacked status chart: one column per day, week or month, with a 4-step value axis. */
function Chart({ buckets, label }: { buckets: Bucket[]; label: string }) {
  const width = 960;
  const height = 250;
  const pad = { top: 12, right: 10, bottom: 28, left: 36 };
  const plotWidth = width - pad.left - pad.right;
  const plotHeight = height - pad.top - pad.bottom;
  const peak = Math.max(1, ...buckets.map((bucket) => bucket.total));
  const base = peak <= 8 ? 1 : peak <= 20 ? 2 : peak <= 60 ? 5 : peak <= 120 ? 10 : 25;
  const ceiling = Math.max(base * 4, Math.ceil(peak / (base * 4)) * (base * 4));
  const slot = plotWidth / Math.max(1, buckets.length);
  const barWidth = Math.max(2, Math.min(30, slot * 0.62));
  const y = (value: number) => pad.top + (1 - value / ceiling) * plotHeight;
  const every = Math.max(1, Math.ceil(buckets.length / 12));
  const ticks = [0, ceiling / 4, ceiling / 2, (ceiling * 3) / 4, ceiling];

  return (
    <div className="overflow-x-auto pb-1">
    <svg aria-label={label} role="img" style={{ height, width }} viewBox={`0 0 ${width} ${height}`}>
      {ticks.map((tick) => (
        <g key={tick}>
          <line stroke="#e2e6ee" strokeDasharray="3 4" x1={pad.left} x2={width - pad.right} y1={y(tick)} y2={y(tick)} />
          <text fill="#7c8598" fontSize="10" textAnchor="end" x={pad.left - 6} y={y(tick) + 3}>
            {tick}
          </text>
        </g>
      ))}
      {buckets.map((bucket, index) => {
        const x = pad.left + slot * index + (slot - barWidth) / 2;
        let cursor = 0;
        const segments: { value: number; color: string }[] = [
          { value: bucket.completed, color: '#0f6b4f' },
          { value: bucket.scheduled, color: '#a7ded2' },
          { value: bucket.cancelled, color: '#e05c58' },
          { value: bucket.no_show, color: '#e6a63c' },
        ];
        return (
          <g key={bucket.key}>
            {segments.map((segment, position) => {
              if (segment.value === 0) return null;
              const top = y(cursor + segment.value);
              const bottom = y(cursor);
              cursor += segment.value;
              return (
                <rect
                  fill={segment.color}
                  height={Math.max(1, bottom - top)}
                  key={position}
                  width={barWidth}
                  x={x}
                  y={top}
                />
              );
            })}
            {index % every === 0 && (
              <text fill="#7c8598" fontSize="9.5" textAnchor="middle" x={x + barWidth / 2} y={height - 8}>
                {bucket.label}
              </text>
            )}
          </g>
        );
      })}
      <line stroke="#cfd6e2" x1={pad.left} x2={width - pad.right} y1={y(0)} y2={y(0)} />
    </svg>
    </div>
  );
}

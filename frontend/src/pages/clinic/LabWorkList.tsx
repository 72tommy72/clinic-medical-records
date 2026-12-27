import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { useClinical } from '../../lib/clinical-i18n';
import { ClinicShell } from './ClinicShell';
import { dayMonthYearTime } from '../admin/dates';
import {
  EmptyState,
  ErrorState,
  FilterChips,
  GhostButton,
  PageHeader,
  Pagination,
  PersonCell,
  SearchField,
  SectionCard,
  Select,
  SkeletonRows,
  StatusChip,
  TableWrap,
  Tag,
  TD,
  THead,
  TRow,
  type Tone,
} from '../../components/console';
import type { DiagnosticOrder, Paginated } from '../../lib/types';
import { errorText } from '../../lib/errors';

const FLAG_TONE: Partial<Record<string, Tone>> = {
  normal: 'green',
  high: 'amber',
  low: 'amber',
  critical_high: 'red',
  critical_low: 'red',
  abnormal: 'violet',
};

const STATUS_TONE: Record<string, Tone> = {
  ordered: 'blue',
  in_progress: 'amber',
  completed: 'green',
  cancelled: 'slate',
};

function ageLabel(iso: string, t: (key: never, vars?: Record<string, string | number>) => string) {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (minutes < 2) return t('clinic.agoNow' as never);
  if (minutes < 60) return t('clinic.minutesAgo' as never, { count: minutes });
  const hours = Math.round(minutes / 60);
  if (hours < 24) return t('clinic.hoursAgo' as never, { count: hours });
  return t('clinic.daysAgo' as never, { count: Math.round(hours / 24) });
}

/**
 * The lab and imaging work list: every open order, urgent first, with its progress.
 * Built from `lab_work_list` on the real `/diagnostics/orders` API.
 */
export default function LabWorkList() {
  const { t } = useI18n();
  const f = useFormattersLite();
  const { tr, doctor: doctorName } = useClinical();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'completed' ? 'completed' : 'open';

  const [rows, setRows] = useState<DiagnosticOrder[] | null>(null);
  const [meta, setMeta] = useState<{ total: number; totalPages: number } | null>(null);
  const [counts, setCounts] = useState<{ open: number; completed: number; urgent: number } | null>(null);
  const [priority, setPriority] = useState<'all' | 'urgent' | 'routine'>('all');
  const [sort, setSort] = useState<'urgent' | 'newest'>('urgent');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState<DiagnosticOrder | null>(null);

  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());

  const load = useCallback(async () => {
    setError(null);
    setRows(null);
    try {
      const query: Record<string, string | number> = { page, limit: 10 };
      if (tab === 'open') {
        query.open = 'true';
        if (sort === 'urgent') query.sort = 'urgent_first';
      } else {
        query.status = 'completed';
        query.from = today;
      }
      if (priority !== 'all') query.priority = priority;
      const res = await api.get<Paginated<DiagnosticOrder>>('/diagnostics/orders', query);
      setRows(res.data);
      setMeta({ total: res.meta.total, totalPages: res.meta.totalPages });
    } catch (err) {
      setError(errorText(t, err, t('adm.loadError')));
      setRows([]);
    }
  }, [page, priority, sort, tab, t, today]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    (async () => {
      try {
        const [open, urgent, completed] = await Promise.all([
          api.get<Paginated<DiagnosticOrder>>('/diagnostics/orders', { open: 'true', limit: 1 }),
          api.get<Paginated<DiagnosticOrder>>('/diagnostics/orders', { open: 'true', priority: 'urgent', limit: 1 }),
          api.get<Paginated<DiagnosticOrder>>('/diagnostics/orders', { status: 'completed', from: today, limit: 1 }),
        ]);
        setCounts({ open: open.meta.total, urgent: urgent.meta.total, completed: completed.meta.total });
      } catch {
        setCounts(null);
      }
    })();
  }, [today]);

  const visible = useMemo(() => {
    if (!rows) return null;
    const needle = search.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter((row) =>
      [row.patient.name, row.doctor.name, ...row.items.map((item) => item.name)].join(' ').toLowerCase().includes(needle),
    );
  }, [rows, search]);

  const setTab = (next: 'open' | 'completed') => {
    const paramsNext = new URLSearchParams(params);
    if (next === 'completed') paramsNext.set('tab', 'completed');
    else paramsNext.delete('tab');
    setParams(paramsNext, { replace: true });
    setPage(1);
  };

  return (
    <ClinicShell>
      <PageHeader
        actions={
          <>
            {counts && counts.urgent > 0 && (
              <span className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-error-container px-3 font-caption-bold text-caption-bold text-on-error-container">
                <span className="material-symbols-outlined text-[18px]">bolt</span>
                {t('clinic.urgentQueued', { count: counts.urgent })}
              </span>
            )}
            <GhostButton icon="refresh" onClick={() => void load()}>
              {t('adm.refresh')}
            </GhostButton>
          </>
        }
        count={counts ? (tab === 'open' ? counts.open : counts.completed) : undefined}
        overline={t('clinic.overline.lab')}
        subtitle={t('clinic.workListSubtitle')}
        title={t('clinic.workList')}
      />

      <div className="space-y-4 px-4 py-4 lg:px-8 lg:py-6">
        <SectionCard flush icon="science" subtitle={t('clinic.scopeNote')} title={t('clinic.tabs')}>
          <div className="flex flex-wrap items-center gap-1 border-b border-outline-variant/50 px-4 pt-2">
            {(['open', 'completed'] as const).map((key) => (
              <button
                className={`inline-flex h-10 items-center gap-1.5 border-b-2 px-3 font-caption-bold text-caption-bold transition-colors ${
                  tab === key ? 'border-primary text-primary' : 'border-transparent text-on-surface-variant hover:text-on-surface'
                }`}
                key={key}
                onClick={() => setTab(key)}
                type="button"
              >
                <span className="material-symbols-outlined text-[17px]">{key === 'open' ? 'pending_actions' : 'check_circle'}</span>
                {key === 'open' ? t('clinic.openOrders') : t('clinic.completedToday')}
                <span className="rounded-full bg-surface-container-high px-1.5 text-[10px] tabular-nums text-on-surface-variant">
                  {counts ? (key === 'open' ? counts.open : counts.completed) : '—'}
                </span>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 border-b border-outline-variant/50 px-4 py-3">
            <SearchField className="min-w-[220px] flex-1" onChange={setSearch} placeholder={t('clinic.searchPatient')} value={search} />
            {tab === 'open' && (
              <Select ariaLabel={t('clinic.sort')} onChange={(value) => setSort(value as 'urgent' | 'newest')} value={sort}>
                <option value="urgent">{t('clinic.sortUrgent')}</option>
                <option value="newest">{t('clinic.sortNewest')}</option>
              </Select>
            )}
          </div>
          <div className="border-b border-outline-variant/50 px-4 py-2.5">
            <FilterChips
              onChange={(value) => {
                setPriority(value);
                setPage(1);
              }}
              options={[
                { value: 'all' as const, label: t('adm.statusAll') },
                { value: 'urgent' as const, label: t('adm.priority.urgent') },
                { value: 'routine' as const, label: t('adm.priority.routine') },
              ]}
              value={priority}
            />
          </div>

          {!visible && !error && <SkeletonRows columns={6} />}
          {error && <ErrorState message={error} retry={() => void load()} retryLabel={t('adm.retry')} />}
          {visible && visible.length === 0 && !error && (
            <EmptyState
              body={tab === 'open' ? t('clinic.emptyBody') : t('clinic.emptyCompletedBody')}
              icon={tab === 'open' ? 'science' : 'task_alt'}
              title={tab === 'open' ? t('clinic.emptyTitle') : t('clinic.emptyCompletedTitle')}
            />
          )}

          {visible && visible.length > 0 && (
            <div className="hidden md:block">
              <TableWrap minWidth={1040}>
                <THead
                  columns={[
                    { key: 'priority', label: t('clinic.priority') },
                    { key: 'ordered', label: t('clinic.ordered') },
                    { key: 'patient', label: t('adm.colPatient') },
                    { key: 'tests', label: t('clinic.tests') },
                    { key: 'doctor', label: t('adm.colDoctor') },
                    { key: 'progress', label: t('clinic.progress') },
                    { key: 'status', label: t('adm.colStatus') },
                    { key: 'action', label: '', align: 'end' },
                  ]}
                />
                <tbody>
                  {visible.map((row) => {
                    const done = row.items.filter((item) => item.result).length;
                    const percent = row.items.length ? Math.round((done / row.items.length) * 100) : 0;
                    return (
                      <TRow key={row.id}>
                        <TD>
                          <StatusChip tone={row.priority === 'urgent' ? 'red' : 'slate'}>
                            {row.priority === 'urgent' ? t('adm.priority.urgent') : t('adm.priority.routine')}
                          </StatusChip>
                        </TD>
                        <TD>
                          <p className="whitespace-nowrap font-caption text-[11px] tabular-nums text-on-surface">{dayMonthYearTime(f, row.createdAt)}</p>
                          <p className="font-caption text-[11px] text-on-surface-variant">{ageLabel(row.createdAt, t as never)}</p>
                        </TD>
                        <TD>
                          <PersonCell name={tr(row.patient.name)} person={{ id: row.patient.id, name: row.patient.name }} />
                        </TD>
                        <TD>
                          <div className="flex max-w-[260px] flex-wrap gap-1">
                            {row.items.map((item) => (
                              <Tag key={item.id} tone={item.type === 'imaging' ? 'violet' : 'teal'}>
                                <span className="ltr-value">{item.name}</span>
                              </Tag>
                            ))}
                          </div>
                        </TD>
                        <TD>
                          <span className="font-caption text-caption text-on-surface-variant">{doctorName(row.doctor.name)}</span>
                        </TD>
                        <TD>
                          <div className="min-w-[110px]">
                            <p className="font-caption text-[11px] tabular-nums text-on-surface-variant">
                              <span dir="ltr">{done} / {row.items.length} · {percent}%</span>
                            </p>
                            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-surface-container-high">
                              <div className="h-full rounded-full bg-primary-container" style={{ width: `${percent}%` }} />
                            </div>
                          </div>
                        </TD>
                        <TD>
                          <StatusChip tone={STATUS_TONE[row.status] ?? 'slate'}>{t(`adm.labStatus.${row.status}` as never)}</StatusChip>
                        </TD>
                        <TD align="end">
                          <button
                            className="inline-flex h-8 items-center gap-1 rounded-lg bg-primary-container px-2.5 font-caption-bold text-[11px] text-on-primary transition-colors hover:brightness-95 disabled:opacity-50"
                            disabled={row.status === 'completed' || row.status === 'cancelled'}
                            onClick={() => setActive(row)}
                            type="button"
                          >
                            <span className="material-symbols-outlined text-[16px]">edit_note</span>
                            {t('clinic.enterResults')}
                          </button>
                        </TD>
                      </TRow>
                    );
                  })}
                </tbody>
              </TableWrap>
            </div>
          )}

          {visible && visible.length > 0 && (
            <div className="divide-y divide-outline-variant/40 md:hidden">
              {visible.map((row) => {
                const done = row.items.filter((item) => item.result).length;
                const percent = row.items.length ? Math.round((done / row.items.length) * 100) : 0;
                return (
                  <div className="px-4 py-3" key={row.id}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-caption text-[11px] tabular-nums text-on-surface">{dayMonthYearTime(f, row.createdAt)}</p>
                        <p className="font-caption text-[11px] text-on-surface-variant">{ageLabel(row.createdAt, t as never)}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <StatusChip tone={row.priority === 'urgent' ? 'red' : 'slate'}>
                          {row.priority === 'urgent' ? t('adm.priority.urgent') : t('adm.priority.routine')}
                        </StatusChip>
                        <StatusChip tone={STATUS_TONE[row.status] ?? 'slate'}>{t(`adm.labStatus.${row.status}` as never)}</StatusChip>
                      </div>
                    </div>
                    <div className="mt-2">
                      <PersonCell
                        meta={doctorName(row.doctor.name)}
                        name={tr(row.patient.name)}
                        person={{ id: row.patient.id, name: row.patient.name }}
                        size={30}
                      />
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1">
                      {row.items.map((item) => (
                        <Tag key={item.id} tone={item.type === 'imaging' ? 'violet' : 'teal'}>
                          <span className="ltr-value">{item.name}</span>
                        </Tag>
                      ))}
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-container-high">
                        <div className="h-full rounded-full bg-primary-container" style={{ width: `${percent}%` }} />
                      </div>
                      <span className="font-caption text-[11px] tabular-nums text-on-surface-variant" dir="ltr">
                        {done} / {row.items.length}
                      </span>
                    </div>
                    <button
                      className="mt-2 inline-flex h-8 w-full items-center justify-center gap-1 rounded-lg bg-primary-container font-caption-bold text-[11px] text-on-primary disabled:opacity-50"
                      disabled={row.status === 'completed' || row.status === 'cancelled'}
                      onClick={() => setActive(row)}
                      type="button"
                    >
                      <span className="material-symbols-outlined text-[16px]">edit_note</span>
                      {t('clinic.enterResults')}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {meta && meta.total > 0 && (
            <Pagination
              onPage={setPage}
              page={page}
              summary={t('clinic.showingOrders', { from: (page - 1) * 10 + 1, to: Math.min(page * 10, meta.total), total: meta.total })}
              totalPages={Math.max(1, meta.totalPages)}
            />
          )}
        </SectionCard>
      </div>

      {active && (
        <ResultDrawer
          f={f}
          onClose={() => {
            setActive(null);
            void load();
          }}
          onUpdated={(next) => setActive(next)}
          order={active}
        />
      )}
    </ClinicShell>
  );
}

/**
 * Result entry for one order, in the order `lab_enter_results` lays it out: each test
 * with its unit and reference range, one value box, a comment, and the flag the server
 * classifies it with. Writes the real `PUT /diagnostics/orders/:id/items/:itemId/result`.
 */
function ResultDrawer({
  order,
  f,
  onClose,
  onUpdated,
}: {
  order: DiagnosticOrder;
  f: { date: (iso: string, options?: Record<string, unknown>) => string };
  onClose: () => void;
  onUpdated: (next: DiagnosticOrder) => void;
}) {
  const { t, locale } = useI18n();
  const { tr, doctor: doctorName } = useClinical();
  const [values, setValues] = useState<Record<string, string>>({});
  const [comments, setComments] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  const save = async (itemId: string) => {
    const value = (values[itemId] ?? '').trim();
    if (!value) return;
    setSaving(itemId);
    setError(null);
    try {
      const next = await api.put<DiagnosticOrder>(`/diagnostics/orders/${order.id}/items/${itemId}/result`, {
        value,
        comment: (comments[itemId] ?? '').trim() || undefined,
      });
      onUpdated(next);
      setValues((prev) => ({ ...prev, [itemId]: '' }));
      setComments((prev) => ({ ...prev, [itemId]: '' }));
      setFlash(itemId);
      window.setTimeout(() => setFlash((current) => (current === itemId ? null : current)), 2500);
    } catch (err) {
      setError(errorText(t, err, t('clinic.saveFailed')));
    } finally {
      setSaving(null);
    }
  };

  const done = order.items.filter((item) => item.result).length;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button aria-label={t('clinic.close')} className="absolute inset-0 bg-on-surface/35" onClick={onClose} type="button" />
      <aside className="relative flex h-full w-full max-w-[520px] flex-col border-s border-outline-variant/60 bg-surface-container-lowest shadow-[-8px_0_28px_rgba(19,27,46,0.16)]">
        <div className="border-b border-outline-variant/60 px-4 py-3.5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-caption-bold text-[10px] uppercase tracking-[0.12em] text-on-surface-variant">
                {t('clinic.enterResultsFor')}
              </p>
              <p className="mt-0.5 font-title-md text-[16px] leading-6 font-semibold text-on-surface">
                {tr(order.patient.name)}
              </p>
              <p className="mt-0.5 font-caption text-[11px] text-on-surface-variant">
                {t('clinic.ordered')} {dayMonthYearTime(f, order.createdAt)} · {doctorName(order.doctor.name)}
              </p>
            </div>
            <button
              aria-label={t('clinic.close')}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-on-surface-variant transition-colors hover:bg-surface-container-low"
              onClick={onClose}
              type="button"
            >
              <span className="material-symbols-outlined text-[20px]">close</span>
            </button>
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <StatusChip tone={order.priority === 'urgent' ? 'red' : 'slate'}>
              {order.priority === 'urgent' ? t('adm.priority.urgent') : t('adm.priority.routine')}
            </StatusChip>
            <StatusChip tone={STATUS_TONE[order.status] ?? 'slate'}>{t(`adm.labStatus.${order.status}` as never)}</StatusChip>
            <span className="font-caption text-[11px] tabular-nums text-on-surface-variant">
              {t('clinic.progressOf', { done, total: order.items.length })}
            </span>
          </div>
          {order.clinicalNotes && (
            <div className="mt-2.5 rounded-lg bg-surface-container-low px-2.5 py-2">
              <p className="font-caption-bold text-[10px] uppercase tracking-[0.1em] text-on-surface-variant">{t('clinic.orderNote')}</p>
              <p className="mt-0.5 font-caption text-caption leading-5 text-on-surface" dir="auto">
                {tr(order.clinicalNotes)}
              </p>
            </div>
          )}
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3.5">
          {error && (
            <p className="rounded-lg bg-error-container px-3 py-2 font-caption text-caption text-on-error-container">{error}</p>
          )}
          {order.items.map((item) => {
            const isDone = Boolean(item.result);
            return (
              <div className="rounded-xl border border-outline-variant/60 bg-surface-container-low/40 p-3" key={item.id}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-title-md text-[15px] leading-5 font-semibold text-on-surface">
                      <span className="ltr-value inline-block">{item.name}</span>
                    </p>
                    <p className="mt-0.5 font-caption text-[11px] text-on-surface-variant">
                      {item.unit ? <span className="ltr-value inline-block">{item.unit}</span> : tr(item.type)}
                      {item.referenceRange && (
                        <>
                          <span className="mx-1 text-outline-variant">·</span>
                          {t('clinic.referenceShort')}{' '}
                          <span className="ltr-value inline-block" dir="ltr">
                            {item.referenceRange}
                          </span>
                        </>
                      )}
                    </p>
                  </div>
                  {isDone ? (
                    <StatusChip tone={item.result?.flag ? (FLAG_TONE[item.result.flag] ?? 'green') : 'green'}>
                      {item.result?.flag ? t(`clinic.flag.${item.result.flag}` as never) : t('clinic.flag.normal')}
                    </StatusChip>
                  ) : (
                    <Tag tone="slate">{t('clinic.awaiting')}</Tag>
                  )}
                </div>

                {isDone ? (
                  <div className="mt-2 rounded-lg bg-surface-container-lowest px-3 py-2">
                    <p className="font-title-lg text-[20px] leading-7 font-semibold tabular-nums text-on-surface">
                      <span className="inline-block" dir="auto">{item.result?.value}</span>
                      {item.unit && <span className="ms-1 font-caption text-[11px] font-normal text-on-surface-variant">{item.unit}</span>}
                    </p>
                    {item.result?.comment && (
                      <p className="mt-0.5 font-caption text-[11px] text-on-surface-variant" dir="auto">
                        {item.result.comment}
                      </p>
                    )}
                    <p className="mt-1 font-caption text-[10px] text-on-surface-variant">
                      {t('clinic.itemDone', {
                        time: new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en-GB', {
                          timeZone: 'Africa/Cairo',
                          numberingSystem: 'latn',
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                          hour12: false,
                        }).format(new Date(item.result!.resultedAt)),
                      })}
                    </p>
                  </div>
                ) : (
                  <div className="mt-2 space-y-2">
                    <input
                      className="h-10 w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-3 font-body-md text-body-md tabular-nums text-on-surface outline-none focus:border-primary"
                      dir="ltr"
                      onChange={(event) => setValues((prev) => ({ ...prev, [item.id]: event.target.value }))}
                      placeholder={t('clinic.valuePlaceholder')}
                      value={values[item.id] ?? ''}
                    />
                    <input
                      className="h-9 w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-3 font-caption text-caption text-on-surface outline-none focus:border-primary"
                      onChange={(event) => setComments((prev) => ({ ...prev, [item.id]: event.target.value }))}
                      placeholder={t('clinic.commentPlaceholder')}
                      value={comments[item.id] ?? ''}
                    />
                    <button
                      className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-primary-container font-caption-bold text-caption-bold text-on-primary transition-colors hover:brightness-95 disabled:opacity-50"
                      disabled={saving === item.id || !(values[item.id] ?? '').trim()}
                      onClick={() => void save(item.id)}
                      type="button"
                    >
                      <span className="material-symbols-outlined text-[17px]">
                        {saving === item.id ? 'progress_activity' : flash === item.id ? 'check' : 'save'}
                      </span>
                      {flash === item.id ? t('clinic.saved') : t('clinic.saveResult')}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="border-t border-outline-variant/60 px-4 py-3">
          <GhostButton icon="close" onClick={onClose}>{t('clinic.close')}</GhostButton>
        </div>
      </aside>
    </div>
  );
}

/** Only the date formatters are needed here; the money helpers live on the shared hook. */
function useFormattersLite() {
  const { locale } = useI18n();
  const tag = locale === 'ar' ? 'ar-EG' : 'en-GB';
  const latn = locale === 'ar' ? { numberingSystem: 'latn' as const } : {};
  return {
    date: (iso: string, options: Intl.DateTimeFormatOptions = {}) =>
      new Intl.DateTimeFormat(tag, { ...latn, ...options }).format(new Date(iso)),
  };
}

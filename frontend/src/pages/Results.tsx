import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BottomNav } from '../components/BottomNav';
import { ChipRow, ErrorNote, AppShell, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { orderRef } from '../lib/format';
import { useClinical } from '../lib/clinical-i18n';
import { useFormatters, useI18n } from '../lib/i18n';
import type { DiagnosticOrder, HistoryEntry, Paginated } from '../lib/types';

type OrderRow = DiagnosticOrder & { visitDate: string };

function flagClasses(flag: string | null) {
  switch (flag) {
    case 'normal':
      return 'bg-secondary-container/50 text-primary-container';
    case 'high':
    case 'critical_high':
      return 'bg-error-container text-on-error-container';
    case 'low':
    case 'critical_low':
      return 'bg-tertiary-fixed text-on-tertiary-fixed';
    case 'abnormal':
      return 'bg-error-container text-on-error-container';
    default:
      return 'bg-surface-container-high text-on-surface-variant';
  }
}

function flagIcon(flag: string | null) {
  if (flag === 'high' || flag === 'critical_high') return 'arrow_upward';
  if (flag === 'low' || flag === 'critical_low') return 'arrow_downward';
  if (flag === 'normal') return 'check';
  return 'priority_high';
}

export default function Results() {
  const { t } = useI18n();
  const fmt = useFormatters();
  const { tr, doctor } = useClinical();
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<string>('All');
  const [searchOpen, setSearchOpen] = useState(false);
  const [olderOpen, setOlderOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await api.get<Paginated<HistoryEntry>>('/patients/me/history', { limit: 100 });
        if (cancelled) return;
        const rows: OrderRow[] = res.data
          .flatMap((entry) => entry.orders.map((order) => ({ ...order, visitDate: entry.createdAt })))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        setOrders(rows);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : t('results.loadFailed'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const testNames = useMemo(() => {
    const names = new Set<string>();
    for (const order of orders) for (const item of order.items) names.add(item.name);
    return ['All', ...Array.from(names).slice(0, 4)];
  }, [orders]);

  const visible = orders.filter((order) => {
    const matchesFilter = filter === 'All' || order.items.some((item) => item.name === filter);
    const needle = query.trim().toLowerCase();
    const matchesQuery =
      needle.length === 0 ||
      order.items.some((item) => item.name.toLowerCase().includes(needle)) ||
      order.doctor.name.toLowerCase().includes(needle) ||
      orderRef(order.id).toLowerCase().includes(needle);
    return matchesFilter && matchesQuery;
  });

  const visibleMain = olderOpen ? visible : visible.slice(0, 4);

  return (
    <AppShell>
      <header className="sticky top-0 z-50 pt-safe bg-surface/80 backdrop-blur-xl shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
        <div className="h-16 px-margin flex items-center justify-between lg:h-20 lg:px-8 xl:px-10">
          <div className="flex min-w-0 items-center gap-2">
            <Link
              aria-label={t('common.back')}
              className="hidden lg:flex w-11 h-11 -ms-3 items-center justify-center rounded-full text-on-surface hover:bg-surface-container transition-colors"
              to="/"
            >
              <span className="material-symbols-outlined text-[22px] flip-rtl">arrow_back</span>
            </Link>
            <h1 className="font-title-md text-title-md text-on-surface tracking-tight truncate">{t('results.title')}</h1>
          </div>
          <div className="flex items-center gap-space-xs">
            <Link
              aria-label={t('home.notifications')}
              className="w-11 h-11 flex items-center justify-center rounded-full text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors"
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

      <main className="flex flex-col relative w-full pb-24 bg-surface min-h-screen lg:px-8 lg:pb-12 xl:px-10">
        <div className="flex items-center justify-between px-margin pt-space-sm lg:px-0">
          <Link
            aria-label={t('common.back')}
            className="w-11 h-11 -ms-3 flex items-center justify-center rounded-full text-on-surface hover:bg-surface-container transition-colors lg:hidden"
            to="/"
          >
            <span className="material-symbols-outlined text-[22px] flip-rtl">arrow_back</span>
          </Link>
          <div className="flex items-center gap-1">
            <button
              aria-label={t('results.search')}
              className="w-11 h-11 flex items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-container transition-colors"
              onClick={() => setSearchOpen((value) => !value)}
              type="button"
            >
              <span className="material-symbols-outlined text-[22px]">search</span>
            </button>
            <button
              aria-label="Filter"
              className="w-11 h-11 flex items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-container transition-colors relative"
              onClick={() => setFilter('All')}
              type="button"
            >
              <span className="material-symbols-outlined text-[22px]">tune</span>
              {filter !== 'All' && (
                <span className="absolute top-2.5 right-2.5 w-1.5 h-1.5 rounded-full bg-primary-container"></span>
              )}
            </button>
          </div>
        </div>

        {searchOpen && (
          <div className="px-margin pt-space-sm lg:px-0">
            <div className="relative flex items-center bg-surface-container-low rounded-lg lg:max-w-xl">
              <span className="material-symbols-outlined absolute left-3 text-on-surface-variant/60 text-[20px]">search</span>
              <input
                autoFocus
                className="w-full h-11 pl-10 pr-3 bg-transparent font-body-md text-body-md outline-none placeholder:text-on-surface-variant/50"
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search a test, doctor or order ref"
                value={query}
              />
            </div>
          </div>
        )}

        <ChipRow className="lg:px-0">
          {testNames.map((name) => (
            <button
              className={`shrink-0 h-9 px-4 rounded-full font-label-md text-label-md transition-colors ${
                filter === name
                  ? 'bg-primary-container text-on-primary'
                  : 'bg-surface-container-low text-on-surface-variant hover:bg-surface-container-high'
              }`}
              key={name}
              onClick={() => setFilter(name)}
              type="button"
            >
              {name === 'All' ? t('results.filterAll') : name}
            </button>
          ))}
        </ChipRow>

        <div className="px-margin lg:px-0">
          <div className="flex items-center justify-between pb-space-sm">
            <span className="font-caption-bold text-caption-bold text-on-surface-variant uppercase tracking-wider text-[11px]">
              {t('results.recentOrders')}
            </span>
            <span className="font-caption text-caption text-on-surface-variant">
              {orders.length === 1
                ? t('results.ordersRecordedOne')
                : t('results.ordersRecorded', { count: orders.length })}
            </span>
          </div>

          {error && <ErrorNote message={error} />}
          {loading && <Spinner label="Loading your results" />}

          <div className="flex flex-col space-y-space-md lg:grid lg:grid-cols-2 lg:items-start lg:gap-4 lg:space-y-0 2xl:grid-cols-3">
            {visibleMain.map((order) => {
              const resulted = order.items.filter((item) => item.result);
              const pending = order.items.filter((item) => !item.result);
              const isComplete = order.status === 'completed';
              const firstResult = resulted[0];
              return (
                <div
                  className={`relative overflow-hidden rounded-xl p-space-md shadow-[0_1px_6px_rgba(15,23,42,0.03)] ${
                    isComplete ? 'bg-surface-container-lowest' : 'bg-surface-container-low'
                  }`}
                  key={order.id}
                >
                  {isComplete && <div className="absolute left-0 top-0 bottom-0 w-1.5 bg-primary-container"></div>}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-body-md text-body-md font-semibold text-on-surface truncate">
                        {t('results.orderRef')}{' '}
                        <span className="ltr-value">#{orderRef(order.id)}</span>
                      </p>
                      <p className="font-caption text-caption text-on-surface-variant">
                        {fmt.date(order.createdAt, { day: '2-digit', month: 'short', year: 'numeric' })}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-caption-bold text-caption-bold text-[11px] ${
                        isComplete
                          ? 'bg-secondary-container/40 text-primary-container'
                          : 'bg-surface-container-high text-on-surface-variant'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[14px]">
                        {isComplete ? 'done_all' : 'hourglass_top'}
                      </span>
                      {isComplete
                        ? resulted.length === 1
                          ? t('results.testsCompletedOne')
                          : t('results.testsCompleted', { count: resulted.length })
                        : t('results.inProgress')}
                    </span>
                  </div>

                  <div className="mt-1 flex items-center gap-1.5 text-on-surface-variant">
                    <span className="material-symbols-outlined text-[16px]">
                      {order.items[0]?.type === 'imaging' ? 'cardiology' : 'stethoscope'}
                    </span>
                    <span className="font-caption text-caption">
                      {doctor(order.doctor.name)} · {tr(order.doctor.specialization)}
                    </span>
                  </div>

                  <div className="mt-space-sm rounded-lg bg-surface-container-low/70 p-space-sm divide-y divide-outline-variant/40">
                    {order.items.map((item) => (
                      <div className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0" key={item.id}>
                        <div className="min-w-0 flex-1">
                          <p className="font-body-md text-body-md font-medium text-on-surface truncate">{item.name}</p>
                          <p className="font-caption text-caption text-on-surface-variant">
                            {item.result
                              ? item.type === 'imaging'
                                ? item.result.report ?? t('results.reportAvailable')
                                : item.unit
                                  ? <>
                                {t('results.referenceLabel')}{' '}
                                <span className="ltr-value">
                                  {`${item.referenceRange ?? '—'} ${item.unit ?? ''}`.trim()}
                                </span>
                              </>
                              : <>
                                {t('results.referenceLabel')}{' '}
                                <span className="ltr-value">{item.referenceRange ?? '—'}</span>
                              </>
                              : t('results.resultPending')}
                          </p>
                        </div>
                        {item.result ? (
                          <div className="flex items-center gap-2 shrink-0">
                            {item.result.numericValue !== null && (
                              <span className="font-body-md text-body-md font-semibold text-on-surface">
                                {item.result.value}
                                {item.unit ? ` ${item.unit}` : ''}
                              </span>
                            )}
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-caption-bold text-caption-bold text-[11px] ${flagClasses(
                                item.result.flag,
                              )}`}
                            >
                              <span className="material-symbols-outlined text-[13px]">{flagIcon(item.result.flag)}</span>
                              {t(`results.flag.${item.result.flag}` as 'results.filterAll')}
                            </span>
                          </div>
                        ) : (
                          <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-surface-container-high text-on-surface-variant font-caption text-caption">
                            <span className="material-symbols-outlined text-[13px]">lock_clock</span>
                            {t('results.pendingBadge')}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>

                  {isComplete && firstResult ? (
                    <div className="mt-space-sm flex items-center justify-between">
                      <span className="inline-flex items-center gap-1 font-caption text-caption text-on-surface-variant">
                        <span className="material-symbols-outlined text-[15px]">verified</span>
                        {t('results.labVerified', { date: fmt.shortDate(firstResult.result!.resultedAt) })}
                      </span>
                      <Link
                        className="inline-flex items-center gap-1 font-caption-bold text-caption-bold text-primary-container hover:underline"
                        to={`/results/${order.id}/${firstResult.testId}`}
                      >
                        {t('results.viewFull')}
                        <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
                      </Link>
                    </div>
                  ) : (
                    <div className="mt-space-sm flex items-center justify-between">
                      <span className="inline-flex items-center gap-1 font-caption text-caption text-on-surface-variant">
                        <span className="material-symbols-outlined text-[15px]">schedule</span>
                        {t('results.stillPending', { pending: pending.length, total: order.items.length })}
                      </span>
                      <Link
                        className="inline-flex items-center gap-1 font-caption-bold text-caption-bold text-primary-container hover:underline"
                        to={`/results/${order.id}/${order.items[0]?.testId ?? ''}`}
                      >
                        {t('results.viewOrder')}
                        <span className="material-symbols-outlined text-[16px]">chevron_right</span>
                      </Link>
                    </div>
                  )}
                </div>
              );
            })}

            {!loading && visible.length === 0 && (
              <div className="rounded-xl bg-surface-container-lowest p-space-md text-center">
                <span className="material-symbols-outlined text-outline-variant text-[28px]">science</span>
                <p className="font-caption text-caption text-on-surface-variant mt-1">
                  No results yet. When your doctor orders tests, they appear here once finalised.
                </p>
              </div>
            )}
          </div>

          {!olderOpen && visible.length > 4 && (
            <button
              className="mt-space-md w-full h-11 rounded-lg bg-surface-container-lowest text-primary font-label-md text-label-md flex items-center justify-center gap-1.5 shadow-sm"
              onClick={() => setOlderOpen(true)}
              type="button"
            >
              Show {visible.length - 4} older order{visible.length - 4 === 1 ? '' : 's'}
              <span className="material-symbols-outlined text-[18px]">expand_more</span>
            </button>
          )}

          <div className="mt-space-md rounded-xl bg-surface-container-lowest shadow-[0_1px_6px_rgba(15,23,42,0.03)]">
            <button
              className="w-full flex items-center justify-between px-space-md py-3.5"
              onClick={() => setOlderOpen((value) => !value)}
              type="button"
            >
              <span className="flex items-center gap-2 font-caption-bold text-caption-bold text-on-surface">
                <span className="material-symbols-outlined text-[18px] text-on-surface-variant">help_outline</span>
                {t('results.olderTitle')}
              </span>
              <span className="material-symbols-outlined text-[18px] text-on-surface-variant">
                {olderOpen ? 'expand_less' : 'expand_more'}
              </span>
            </button>
            {olderOpen && (
              <p className="px-space-md pb-space-md font-caption text-caption text-on-surface-variant">
                Every order your doctors placed is listed here, newest first. Ask your care team if a test you
                expected is missing.
              </p>
            )}
          </div>

          <Link
            className="mt-space-md mb-space-md w-full h-11 rounded-lg bg-surface-container-high text-on-surface font-label-md text-label-md flex items-center justify-center gap-2"
            to="/book"
          >
            <span className="material-symbols-outlined text-[18px] text-primary">support_agent</span>
            {t('results.contactTeam')}
          </Link>
        </div>
      </main>
      <BottomNav />
    </AppShell>
  );
}

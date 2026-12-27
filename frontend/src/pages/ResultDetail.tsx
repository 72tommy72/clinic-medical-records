import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { BottomNav } from '../components/BottomNav';
import { ErrorNote, AppShell, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { flagKey, orderRef } from '../lib/format';
import { useFormatters, useI18n } from '../lib/i18n';
import { useClinical } from '../lib/clinical-i18n';
import { useSession } from '../lib/session';
import type { HistoryEntry, OrderItem, Paginated, ResultPoint } from '../lib/types';

function flagTone(flag: string | null) {
  switch (flag) {
    case 'normal':
      return 'bg-secondary-container/60 text-primary-container';
    case 'high':
    case 'critical_high':
    case 'abnormal':
      return 'bg-error-container text-on-error-container';
    case 'low':
    case 'critical_low':
      return 'bg-tertiary-fixed text-on-tertiary-fixed';
    default:
      return 'bg-surface-container-high text-on-surface-variant';
  }
}

/** Line chart of past readings with the reference band drawn behind it. */
function TrendChart({ points }: { points: ResultPoint[] }) {
  const { locale, t } = useI18n();
  const series = [...points].reverse();
  const values = series.map((point) => point.numericValue ?? 0);
  const band = {
    low: series[0]?.referenceLow ?? null,
    high: series[0]?.referenceHigh ?? null,
  };
  const candidates = [...values, ...(band.low !== null ? [band.low] : []), ...(band.high !== null ? [band.high] : [])];
  const min = Math.min(...candidates);
  const max = Math.max(...candidates);
  const pad = Math.max((max - min) * 0.35, 0.5);
  const lo = min - pad;
  const hi = max + pad;

  const W = 320;
  const H = 150;
  const left = 14;
  const right = 18;
  const top = 22;
  const bottom = 26;
  const x = (index: number) => left + (index * (W - left - right)) / Math.max(series.length - 1, 1);
  const y = (value: number) => top + ((hi - value) * (H - top - bottom)) / (hi - lo || 1);

  const path = series.map((point, index) => `${index === 0 ? 'M' : 'L'} ${x(index)} ${y(point.numericValue ?? 0)}`).join(' ');
  const area = `${path} L ${x(series.length - 1)} ${H - bottom} L ${x(0)} ${H - bottom} Z`;

  return (
    <svg className="w-full" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('result.trendTitle')}>
      {band.low !== null && band.high !== null && (
        <rect
          fill="#bdece2"
          opacity="0.55"
          x={left}
          y={y(band.high)}
          width={W - left - right}
          height={Math.max(y(band.low) - y(band.high), 2)}
        />
      )}
      {band.high !== null && (
        <line stroke="#80d5cb" strokeDasharray="3 3" x1={left} x2={W - right} y1={y(band.high)} y2={y(band.high)} />
      )}
      <path d={area} fill="#005c55" opacity="0.08" />
      <path d={path} fill="none" stroke="#005c55" strokeWidth="2.5" strokeLinecap="round" />
      {series.map((point, index) => (
        <g key={`${point.orderId}-${point.resultedAt}`}>
          <circle
            cx={x(index)}
            cy={y(point.numericValue ?? 0)}
            fill={point.flag === 'normal' ? '#ffffff' : '#ffdad6'}
            r="5"
            stroke={point.flag === 'normal' ? '#005c55' : '#ba1a1a'}
            strokeWidth="2.5"
          />
          <text
            fill={point.flag === 'normal' ? '#3e4947' : '#93000a'}
            fontSize="10"
            fontWeight="600"
            textAnchor="middle"
            x={x(index)}
            y={y(point.numericValue ?? 0) - 10}
          >
            {point.value}
          </text>
          <text fill="#6e7977" fontSize="9" textAnchor="middle" x={x(index)} y={H - 8}>
            {new Intl.DateTimeFormat(locale === 'ar' ? 'ar' : 'en-GB', {
              day: '2-digit',
              month: 'short',
              numberingSystem: 'latn',
              timeZone: 'Africa/Cairo',
            }).format(new Date(point.resultedAt))}
          </text>
        </g>
      ))}
    </svg>
  );
}

export default function ResultDetail() {
  const { orderId = '', testId = '' } = useParams();
  const { user } = useSession();
  const { t } = useI18n();
  const f = useFormatters();
  const { tr, doctor } = useClinical();
  const [order, setOrder] = useState<(HistoryEntry['orders'][number] & { visitDate: string }) | null>(null);
  const [selected, setSelected] = useState<OrderItem | null>(null);
  const [trend, setTrend] = useState<ResultPoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const history = await api.get<Paginated<HistoryEntry>>('/patients/me/history', { limit: 100 });
        if (cancelled) return;
        const found = history.data
          .flatMap((entry) => entry.orders.map((item) => ({ ...item, visitDate: entry.createdAt })))
          .find((item) => item.id === orderId);
        setOrder(found ?? null);
        const initial = found?.items.find((item) => item.testId === testId) ?? found?.items[0] ?? null;
        setSelected(initial);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : t('result.loadError'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [orderId, testId]);

  useEffect(() => {
    if (!selected) return;
    let cancelled = false;
    api
      .get<Paginated<ResultPoint>>('/patients/me/results', { testId: selected.testId, limit: 100 })
      .then((res) => !cancelled && setTrend(res.data))
      .catch(() => !cancelled && setTrend([]));
    return () => {
      cancelled = true;
    };
  }, [selected]);

  const isNumeric = selected?.result?.numericValue !== null && selected?.result?.numericValue !== undefined;

  return (
    <AppShell>
      <header className="sticky top-0 z-50 pt-safe bg-surface/80 backdrop-blur-xl shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
        <div className="h-16 px-margin flex items-center justify-between lg:h-20 lg:px-8 xl:px-10">
          <div className="flex items-center gap-2 min-w-0">
            <Link
              aria-label={t('common.back')}
              className="w-11 h-11 -ms-3 flex items-center justify-center rounded-full text-on-surface"
              to="/results"
            >
              <span className="material-symbols-outlined text-[22px] flip-rtl">arrow_back</span>
            </Link>
            <h1 className="font-title-md text-title-md text-on-surface truncate">{t('result.title')}</h1>
          </div>
          <div className="flex items-center gap-space-xs">
            <button
              aria-label={t('result.more')}
              className="w-11 h-11 flex items-center justify-center rounded-full text-on-surface-variant"
              type="button"
            >
              <span className="material-symbols-outlined text-[22px]">more_vert</span>
            </button>
            <Link className="w-8 h-8 rounded-full bg-primary flex items-center justify-center" to="/account">
              <span className="material-symbols-outlined text-on-primary text-[18px]">person</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="flex flex-col relative w-full pb-28 bg-surface min-h-screen px-margin lg:px-8 lg:pb-12 xl:px-10">
        {loading && (
          <div className="lg:col-span-12">
            <Spinner label={t('result.loading')} />
          </div>
        )}
        {error && (
          <div className="lg:col-span-12">
            <ErrorNote message={error} />
          </div>
        )}
        {!loading && !order && !error && (
          <div className="rounded-xl bg-surface-container-lowest p-space-md mt-space-md">
            <p className="font-body-md text-body-md text-on-surface">{t('result.notFound')}</p>
          </div>
        )}

        {order && (
          <div className="flex w-full flex-col gap-space-md pb-6 pt-space-sm lg:grid lg:grid-cols-12 lg:items-start lg:gap-6">
            {order.items.length > 1 && (
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-surface-container-low lg:col-span-12 lg:max-w-xl">
                {order.items.map((item) => (
                  <button
                    className={`h-10 rounded-lg font-label-md text-label-md flex items-center justify-center gap-1.5 transition-colors ${
                      selected?.id === item.id
                        ? 'bg-surface-container-lowest text-on-surface shadow-sm'
                        : 'text-on-surface-variant'
                    }`}
                    key={item.id}
                    onClick={() => setSelected(item)}
                    type="button"
                  >
                    <span className="material-symbols-outlined text-[18px]">
                      {item.type === 'imaging' ? 'radiology' : 'science'}
                    </span>
                    {item.name}
                  </button>
                ))}
              </div>
            )}

            {selected && (
              <div className="rounded-xl bg-surface-container-lowest shadow-[0_2px_12px_rgba(15,23,42,0.04)] p-space-md space-y-space-sm lg:col-span-7 lg:row-start-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="font-title-md text-title-md text-on-surface">{selected.name}</h2>
                    <p className="font-caption text-caption text-on-surface-variant">
                      {t('result.lastRecorded', {
                        date: selected.result
                          ? f.date(selected.result.resultedAt, { day: 'numeric', month: 'short', year: 'numeric' })
                          : t('result.notRecorded'),
                      })}{' '}
                      ·{' '}
                      <span className="ltr-value whitespace-nowrap">
                        {t('result.orderRef', { ref: orderRef(order.id) })}
                      </span>
                    </p>
                  </div>
                  <span
                    className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-caption-bold text-caption-bold text-[11px] ${flagTone(
                      selected.result?.flag ?? null,
                    )}`}
                  >
                    <span className="material-symbols-outlined text-[13px]">
                      {selected.result?.flag === 'normal' ? 'check' : 'arrow_upward'}
                    </span>
                    {t(flagKey(selected.result?.flag ?? null))}
                  </span>
                </div>

                {isNumeric ? (
                  <p className="font-title-lg text-[34px] leading-none text-on-surface font-semibold tracking-tight">
                    {selected.result!.value}
                    <span className="font-body-lg text-body-lg text-on-surface-variant ml-1">{selected.unit}</span>
                  </p>
                ) : (
                  <p className="font-body-lg text-body-lg text-on-surface leading-snug">
                    {selected.result?.report ?? t('result.reportMissing')}
                  </p>
                )}

                {selected.referenceRange && (
                  <div className="rounded-lg bg-surface-container-low/70 p-space-sm space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-caption text-caption text-on-surface-variant">{t('result.referenceGuideline')}</span>
                      <span className="font-caption-bold text-caption-bold text-primary-container">
                        {t('result.normalLabel')}{' '}
                        <span className="ltr-value">
                          {selected.referenceRange} {selected.unit ?? ''}
                        </span>
                      </span>
                    </div>
                    {isNumeric && selected.referenceLow !== null && selected.referenceHigh !== null && (
                      <div className="relative h-2 rounded-full bg-surface-container-high overflow-hidden">
                        <div
                          className="absolute inset-y-0 bg-secondary-container"
                          style={{
                            left: `${Math.max(
                              0,
                              Math.min(
                                100,
                                ((selected.referenceLow - (selected.referenceLow - 2)) /
                                  (selected.referenceHigh + 2 - (selected.referenceLow - 2))) *
                                  100,
                              ),
                            )}%`,
                            right: `${Math.max(
                              0,
                              100 -
                                ((selected.referenceHigh - (selected.referenceLow - 2)) /
                                  (selected.referenceHigh + 2 - (selected.referenceLow - 2))) *
                                  100,
                            )}%`,
                          }}
                        ></div>
                        {selected.result?.numericValue !== null && (
                          <span
                            className="absolute top-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-primary-container ring-2 ring-surface-container-lowest"
                            style={{
                              left: `${Math.max(
                                0,
                                Math.min(
                                  100,
                                  (((selected.result?.numericValue ?? 0) - (selected.referenceLow - 2)) /
                                    (selected.referenceHigh + 2 - (selected.referenceLow - 2))) *
                                    100,
                                ),
                              )}%`,
                            }}
                          ></span>
                        )}
                      </div>
                    )}
                    <div className="flex items-center justify-between font-caption text-caption text-on-surface-variant">
                      <span>{t('result.below', { value: String(selected.referenceLow ?? '—') })}</span>
                      <span>{t('result.targetZone')}</span>
                      <span>{t('result.above', { value: String(selected.referenceHigh ?? '—') })}</span>
                    </div>
                  </div>
                )}

                {selected.result?.resultedBy && (
                  <p className="font-caption text-caption text-on-surface-variant">
                    {t('result.enteredBy', {
                      name: tr(selected.result.resultedBy.name),
                      date: f.date(selected.result.resultedAt, { day: 'numeric', month: 'short', year: 'numeric' }),
                    })}
                  </p>
                )}
              </div>
            )}

            {isNumeric && trend.length > 1 && (
              <div className="rounded-xl bg-surface-container-lowest shadow-[0_1px_6px_rgba(15,23,42,0.03)] p-space-md lg:col-span-7 lg:row-start-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-body-lg text-body-lg font-semibold text-on-surface">{t('result.trendTitle')}</h3>
                    <p className="font-caption text-caption text-on-surface-variant">
                      {t('result.readingsOnRecord', { count: String(trend.length) })}
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-surface-container-low font-caption text-caption text-on-surface-variant">
                    <span className="w-2 h-2 rounded-full bg-secondary-container"></span>
                    {t('result.targetBand')}
                  </span>
                </div>
                <TrendChart points={trend} />
              </div>
            )}

            {trend.length > 0 && (
              <div className="rounded-xl bg-surface-container-lowest shadow-[0_1px_6px_rgba(15,23,42,0.03)] lg:col-span-5 lg:col-start-8 lg:row-start-2 lg:row-span-2">
                <div className="flex items-center justify-between px-space-md py-3">
                  <h3 className="font-body-md text-body-md font-semibold text-on-surface">{t('result.pastReadings')}</h3>
                  <span className="font-caption text-caption text-on-surface-variant">{t('result.recorded', { count: String(trend.length) })}</span>
                </div>
                <div className="divide-y divide-outline-variant/40">
                  {trend.map((point, index) => (
                    <div className="flex items-center justify-between px-space-md py-2.5" key={`${point.orderId}-${point.resultedAt}`}>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-caption-bold text-caption-bold text-on-surface">
                            {f.date(point.resultedAt, { day: 'numeric', month: 'short', year: 'numeric' })}
                          </span>
                          {index === 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-surface-container-high font-caption text-[10px] text-on-surface-variant">
                              {t('result.latest')}
                            </span>
                          )}
                        </div>
                        <p className="font-caption text-caption text-on-surface-variant truncate">
                          {doctor(point.doctor.name)} · {tr(point.doctor.specialization)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-body-md text-body-md font-semibold text-on-surface">
                          {point.value}
                          {point.unit ? ` ${point.unit}` : ''}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full font-caption-bold text-[11px] ${flagTone(point.flag)}`}
                        >
                          {t(flagKey(point.flag))}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-start gap-2 rounded-xl bg-surface-container-low p-space-md lg:col-span-7">
              <span className="material-symbols-outlined text-primary text-[18px] mt-0.5">info</span>
              <p className="font-caption text-caption text-on-surface-variant">
                {t('result.flagNote')}
              </p>
            </div>

            <Link
              className="h-12 rounded-lg lg:col-span-7 bg-primary-container text-on-primary font-label-md text-label-md font-semibold flex items-center justify-center gap-2 shadow-sm"
              to="/book"
            >
              <span className="material-symbols-outlined text-[18px]">event_available</span>
              {t('result.bookFollowUp')}
            </Link>
            <p className="text-center font-caption text-caption text-on-surface-variant/70 lg:col-span-7">
              {t('result.signedInAs', { name: tr(user?.name ?? '') })}
            </p>
          </div>
        )}
      </main>
      <BottomNav />
    </AppShell>
  );
}

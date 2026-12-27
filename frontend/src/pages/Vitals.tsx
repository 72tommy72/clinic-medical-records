import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BottomNav } from '../components/BottomNav';
import { ErrorNote, AppShell, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { localizeHtml, localizeText } from '../lib/clinical-i18n';

import { portraitFor } from '../lib/portraits';
import { useSession } from '../lib/session';
import { useI18n } from '../lib/i18n';
import { useClinical } from '../lib/clinical-i18n';
import type { Paginated } from '../lib/types';

type VitalsEntry = {
  visitId: string;
  recordedAt: string;
  doctor: { id: string; name: string; specialization: string };
  vitals: {
    systolic: number | null;
    diastolic: number | null;
    heartRate: number | null;
    temperatureC: number | null;
    oxygenSaturation: number | null;
    weightKg: number | null;
    heightCm: number | null;
    bmi: number | null;
  };
};

/** WHO adult BMI bands — used only to label the number, never as a diagnosis. */
function bmiBand(bmi: number | null, t: (key: never) => string) {
  if (bmi === null) return null;
  if (bmi < 18.5) return t('vitals.bandUnder' as never);
  if (bmi < 25) return t('vitals.bandHealthy' as never);
  if (bmi < 30) return t('vitals.bandOver' as never);
  return t('vitals.bandObese' as never);
}

function LineChart({
  series,
  min,
  max,
  labels,
}: {
  series: { color: string; points: (number | null)[] }[];
  min: number;
  max: number;
  labels: string[];
}) {
  const width = 300;
  const height = 96;
  const padX = 34;
  const padY = 8;
  const count = series[0].points.length;
  const step = count > 1 ? (width - padX * 2) / (count - 1) : 0;
  const y = (value: number) => height - padY - ((value - min) / (max - min || 1)) * (height - padY * 2);
  const ticks = count <= 1 ? [0] : count === 2 ? [0, 1] : [0, Math.floor((count - 1) / 2), count - 1];
  return (
    <svg className="w-full" viewBox={`0 0 ${width} ${height + 20}`} role="img" aria-label="Trend chart">
      <line x1={padX} x2={width - padX} y1={height - padY} y2={height - padY} stroke="#e6e8ee" strokeWidth="1" />
      {series.map((line, index) => {
        const path = line.points
          .map((point, i) => (point === null ? null : `${i === 0 ? 'M' : 'L'}${padX + i * step},${y(point)}`))
          .filter(Boolean)
          .join(' ');
        return (
          <g key={index}>
            <path d={path} fill="none" stroke={line.color} strokeWidth="2" strokeLinecap="round" />
            {line.points.map((point, i) =>
              point === null ? null : <circle key={i} cx={padX + i * step} cy={y(point)} r="2.5" fill={line.color} />,
            )}
          </g>
        );
      })}
      {ticks.map((i) => (
        <text
          key={i}
          x={padX + i * step}
          y={height + 13}
          textAnchor="middle"
          fontSize="8"
          fill="#6b7280"
        >
          {labels[i]}
        </text>
      ))}
    </svg>
  );
}

export default function Vitals() {
  const navigate = useNavigate();
  const { clinic, user, patient } = useSession();
  const { t, locale } = useI18n();
  // One date format in the reader's language, Western digits.
  const day = (iso: string) =>
    new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      numberingSystem: 'latn',
      timeZone: 'Africa/Cairo',
    }).format(new Date(iso));
  const { tr, doctor: doctorName } = useClinical();
  const [entries, setEntries] = useState<VitalsEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'record' | 'json' | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .get<Paginated<VitalsEntry>>('/patients/me/vitals', { limit: 50 })
      .then((res) => {
        if (cancelled) return;
        setEntries([...res.data].sort((a, b) => +new Date(b.recordedAt) - +new Date(a.recordedAt)));
      })
      .catch((err: Error) => !cancelled && setError(err.message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, []);

  const latest = entries[0] ?? null;
  const previous = entries[1] ?? null;
  const weightDelta =
    latest?.vitals.weightKg != null && previous?.vitals.weightKg != null
      ? latest.vitals.weightKg - previous.vitals.weightKg
      : null;

  const chronological = useMemo(() => [...entries].reverse(), [entries]);
  const labels = chronological.map((entry) =>
    new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en-GB', {
      day: 'numeric',
      month: 'short',
      numberingSystem: 'latn',
      timeZone: 'Africa/Cairo',
    }).format(new Date(entry.recordedAt)),
  );
  const bpSeries = [
    { color: '#0f766e', points: chronological.map((entry) => entry.vitals.systolic) },
    { color: '#93b4b0', points: chronological.map((entry) => entry.vitals.diastolic) },
  ];
  const weightSeries = [{ color: '#4f46e5', points: chronological.map((entry) => entry.vitals.weightKg) }];
  const bpValues = chronological.flatMap((entry) => [entry.vitals.systolic, entry.vitals.diastolic]).filter((v): v is number => v != null);
  const weightValues = chronological.map((entry) => entry.vitals.weightKg).filter((v): v is number => v != null);

  async function openPrintable(kind: 'record' | 'json') {
    setBusy(kind);
    setNote(null);
    try {
      const res = await api.getRaw('/patients/me/export', kind === 'json' ? { format: 'json' } : undefined);
      if (!res.ok) throw new Error(`The record could not be generated (${res.status}).`);
      if (kind === 'json') {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'medical-record.json';
        link.click();
        URL.revokeObjectURL(url);
        setNote(t('vitals.jsonDownloaded'));
      } else {
        // The API renders the record; the app adds the portraits and the clinic contact,
        // which the API does not know about. Absolute URLs because a blob page has no base.
        const origin = window.location.origin;
        const people: { name: string; gender?: 'male' | 'female' | null }[] = [
          ...(patient ? [{ name: patient.name, gender: patient.gender }] : []),
          ...(user ? [{ name: user.name }] : []),
        ];
        let html = await res.text();
        html = html.replace(
          /<span class="avatar avatar-(lg|sm)" data-portrait="([^"]+)">([^<]*)<\/span>/g,
          (_match, size: string, name: string, fallback: string) => {
            const known = people.find((person) => person.name.toLowerCase() === name.toLowerCase());
            const photo = portraitFor({ name, gender: known?.gender ?? null });
            return photo
              ? `<img class="avatar avatar-${size}" alt="" src="${origin}${photo}">`
              : `<span class="avatar avatar-${size}">${fallback}</span>`;
          },
        );
        const contact = (clinic?.branches ?? [])
          .filter((branch) => branch.phone)
          .map((branch) => `${localizeText(branch.name, locale)}: ${branch.phone}`)
          .join(' · ');
        if (contact) html = html.replace('<span data-clinic-contact></span>', contact);
        html = localizeHtml(html, locale);
        const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
        const tab = window.open(url, '_blank');
        if (!tab) setNote(t('vitals.blocked'));
        else setNote(t('vitals.printOpened'));
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      }
    } catch (err) {
      setNote((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <AppShell>
      <header className="sticky top-0 z-50 pt-safe bg-surface/80 backdrop-blur-xl shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
        <div className="h-16 px-margin flex items-center gap-2 lg:h-20 lg:px-8 xl:px-10">
          <button
            aria-label="Back"
            className="w-11 h-11 -ms-3 flex items-center justify-center rounded-full text-on-surface"
            onClick={() => navigate(-1)}
            type="button"
          >
            <span className="material-symbols-outlined text-[22px]">arrow_back_ios_new</span>
          </button>
          <h1 className="font-title-md text-title-md text-on-surface">{t('vitals.title')}</h1>
        </div>
      </header>

      <main className="flex flex-col relative w-full px-margin pt-space-sm pb-28 bg-surface min-h-screen lg:px-8 lg:pb-12 xl:px-10">
        {loading && (
          <div className="lg:col-span-12">
            <Spinner label={t('vitals.loading')} />
          </div>
        )}
        {error && (
          <div className="lg:col-span-12">
            <ErrorNote message={error} />
          </div>
        )}
        {!loading && !error && !latest && (
          <p className="font-body-md text-body-md text-on-surface-variant pt-space-md">
            {t('vitals.empty')}
          </p>
        )}

        {latest && (
          <div className="flex flex-col gap-space-md lg:grid lg:grid-cols-12 lg:items-start lg:gap-6">
            <section className="rounded-xl bg-surface-container-lowest shadow-[0_1px_6px_rgba(15,23,42,0.03)] p-space-md lg:col-span-7">
              <div className="flex items-center justify-between">
                <h2 className="font-title-md text-title-md text-on-surface">{t('vitals.latest')}</h2>
                <span className="material-symbols-outlined text-primary text-[20px]">verified_user</span>
              </div>
              <p className="mt-1 font-caption text-caption text-on-surface-variant">
                {t('vitals.recorded', {
                  date: day(latest.recordedAt),
                  doctor: doctorName(latest.doctor.name),
                  specialty: tr(latest.doctor.specialization),
                })}
              </p>

              <div className="mt-space-sm grid grid-cols-2 gap-space-sm">
                <div className="rounded-lg bg-surface-container-low p-space-sm">
                  <div className="flex items-center gap-1 text-on-surface-variant">
                    <span className="material-symbols-outlined text-[16px]">favorite</span>
                    <span className="font-caption text-caption">{t('vitals.bp')}</span>
                  </div>
                  <p className="font-title-md text-title-md text-on-surface">
                    {latest.vitals.systolic ?? '—'} / {latest.vitals.diastolic ?? '—'}
                  </p>
                  <p className="font-caption text-caption text-on-surface-variant">mmHg</p>
                </div>
                <div className="rounded-lg bg-surface-container-low p-space-sm">
                  <div className="flex items-center gap-1 text-on-surface-variant">
                    <span className="material-symbols-outlined text-[16px]">ecg_heart</span>
                    <span className="font-caption text-caption">{t('vitals.pulse')}</span>
                  </div>
                  <p className="font-title-md text-title-md text-on-surface">{latest.vitals.heartRate ?? '—'}</p>
                  <p className="font-caption text-caption text-on-surface-variant">bpm</p>
                </div>
                <div className="rounded-lg bg-surface-container-low p-space-sm">
                  <div className="flex items-center gap-1 text-on-surface-variant">
                    <span className="material-symbols-outlined text-[16px]">scale</span>
                    <span className="font-caption text-caption">{t('vitals.weight')}</span>
                  </div>
                  <p className="font-title-md text-title-md text-on-surface">
                    {latest.vitals.weightKg != null ? `${latest.vitals.weightKg.toFixed(1)} ${t('vitals.kg')}` : '—'}
                  </p>
                  <p className="font-caption text-caption text-on-surface-variant">
                    {weightDelta == null
                      ? t('vitals.firstReading')
                      : t('vitals.sinceLast', {
                          delta: `${weightDelta > 0 ? '+' : weightDelta < 0 ? '−' : ''}${Math.abs(weightDelta).toFixed(1)}`,
                        })}
                  </p>
                </div>
                <div className="rounded-lg bg-surface-container-low p-space-sm">
                  <div className="flex items-center gap-1 text-on-surface-variant">
                    <span className="material-symbols-outlined text-[16px]">body_system</span>
                    <span className="font-caption text-caption">{t('vitals.bmi')}</span>
                  </div>
                  <p className="font-title-md text-title-md text-on-surface">
                    {latest.vitals.bmi != null ? latest.vitals.bmi.toFixed(1) : '—'}
                  </p>
                  <p className="font-caption text-caption text-on-surface-variant">
                    {bmiBand(latest.vitals.bmi, t as never) ?? t('vitals.notRecorded')}
                  </p>
                </div>
              </div>
              <p className="mt-2 font-caption text-caption text-on-surface-variant/70">
                {t('vitals.bandNote')}
              </p>
            </section>

            <section className="rounded-xl bg-surface-container-lowest shadow-[0_1px_6px_rgba(15,23,42,0.03)] p-space-md lg:col-span-5">
              <h2 className="font-title-md text-title-md text-on-surface">{t('vitals.trends')}</h2>
              <p className="mt-1 font-caption text-caption text-on-surface-variant">
                {entries.length === 1 ? t('vitals.readingsOne', { count: entries.length }) : t('vitals.readingsMany', { count: entries.length })}
              </p>

              <div className="mt-space-sm">
                <div className="flex items-center justify-between">
                  <span className="font-caption-bold text-caption-bold text-on-surface">{t('vitals.bp')}</span>
                  <span className="font-caption text-caption text-on-surface-variant">{t('vitals.bpAxis')}</span>
                </div>
                {bpValues.length > 1 ? (
                  <LineChart
                    labels={labels}
                    max={Math.max(...bpValues) + 5}
                    min={Math.min(...bpValues) - 5}
                    series={bpSeries}
                  />
                ) : (
                  <p className="font-caption text-caption text-on-surface-variant">{t('vitals.notEnough')}</p>
                )}
              </div>

              <div className="mt-space-md">
                <div className="flex items-center justify-between">
                  <span className="font-caption-bold text-caption-bold text-on-surface">{t('vitals.weight')}</span>
                  <span className="font-caption text-caption text-on-surface-variant">{t('vitals.kg')}</span>
                </div>
                {weightValues.length > 1 ? (
                  <LineChart
                    labels={labels}
                    max={Math.max(...weightValues) + 2}
                    min={Math.min(...weightValues) - 2}
                    series={weightSeries}
                  />
                ) : (
                  <p className="font-caption text-caption text-on-surface-variant">{t('vitals.notEnough')}</p>
                )}
              </div>
            </section>

            <section className="rounded-xl bg-surface-container-lowest shadow-[0_1px_6px_rgba(15,23,42,0.03)] p-space-md lg:col-span-7">
              <h2 className="font-title-md text-title-md text-on-surface">{t('vitals.past')}</h2>
              <ul className="mt-space-sm divide-y divide-outline-variant/40">
                {entries.map((entry) => (
                  <li className="py-space-sm first:pt-0 last:pb-0" key={entry.visitId}>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-body-md text-body-md text-on-surface">
                        {entry.vitals.systolic ?? '—'} / {entry.vitals.diastolic ?? '—'} mmHg
                      </span>
                      <span className="font-caption text-caption text-on-surface-variant">
                        {entry.vitals.heartRate != null ? `${entry.vitals.heartRate} bpm` : '—'}
                      </span>
                    </div>
                    <p className="font-caption text-caption text-on-surface-variant">
                      {`${day(entry.recordedAt)} · ${doctorName(entry.doctor.name)}${
                        entry.vitals.weightKg != null ? ` · ${entry.vitals.weightKg.toFixed(1)} ${t('vitals.kg')}` : ''
                      }`}
                    </p>
                  </li>
                ))}
              </ul>
            </section>

            <section className="rounded-xl bg-surface-container-low p-space-md lg:col-span-5">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-primary text-[20px]">verified</span>
                <h2 className="font-title-md text-title-md text-on-surface">{t('vitals.downloadTitle')}</h2>
              </div>
              <p className="mt-1 font-body-md text-body-md text-on-surface-variant">
                {t('vitals.downloadBody')}
              </p>
              <button
                className="mt-space-sm w-full h-11 rounded-lg bg-primary-container text-on-primary font-label-md text-label-md flex items-center justify-center gap-2 disabled:opacity-60"
                disabled={busy !== null}
                onClick={() => openPrintable('record')}
                type="button"
              >
                <span className="material-symbols-outlined text-[18px]">print</span>
                {busy === 'record' ? t('vitals.generating') : t('vitals.openRecord')}
              </button>
              <button
                className="mt-2 w-full h-11 rounded-lg bg-surface-container-high text-on-surface font-label-md text-label-md flex items-center justify-center gap-2 disabled:opacity-60"
                disabled={busy !== null}
                onClick={() => openPrintable('json')}
                type="button"
              >
                <span className="material-symbols-outlined text-[18px]">data_object</span>
                {busy === 'json' ? t('vitals.preparing') : t('vitals.json')}
              </button>
              <p className="mt-2 font-caption text-caption text-on-surface-variant">
                {t('vitals.downloadNote')}
              </p>
              {note && <p className="mt-2 font-caption text-caption text-primary">{note}</p>}
            </section>
          </div>
        )}
      </main>
      <BottomNav />
    </AppShell>
  );
}

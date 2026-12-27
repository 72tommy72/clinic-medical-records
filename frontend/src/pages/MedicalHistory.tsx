import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BottomNav } from '../components/BottomNav';
import { ErrorNote, AppShell, Spinner } from '../components/ui';
import { api, tokens } from '../lib/api';
import { useClinical } from '../lib/clinical-i18n';
import { useFormatters, useI18n } from '../lib/i18n';
import { useSession } from '../lib/session';
import type { HistoryEntry, Paginated } from '../lib/types';

export default function MedicalHistory() {
  const { t } = useI18n();
  const fmt = useFormatters();
  const { tr, trAll, doctor } = useClinical();
  const { user, patient } = useSession();
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .get<Paginated<HistoryEntry>>('/patients/me/history', { page, limit: 10 })
      .then((res) => {
        if (cancelled) return;
        setEntries((current) => (page === 1 ? res.data : [...current, ...res.data]));
        setTotalPages(res.meta.totalPages);
      })
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : t('records.loadFailed')))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [page]);

  async function openRecordExport() {
    const res = await fetch('/api/v1/patients/me/export', {
      headers: { Authorization: `Bearer ${tokens.access}` },
    });
    const html = await res.text();
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    window.open(url, '_blank', 'noopener');
  }

  return (
    <AppShell>
      <header className="sticky top-0 z-50 pt-safe bg-surface/80 backdrop-blur-xl shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
        <div className="h-16 px-margin flex items-center justify-between lg:h-20 lg:px-8 xl:px-10">
          <div className="flex items-center gap-space-sm">
            <div className="w-9 h-9 rounded-lg overflow-hidden bg-secondary-fixed flex items-center justify-center">
              <img alt="MedRecords logo" className="w-full h-full object-cover" src="/images/medrecords-logo.svg" />
            </div>
            <h1 className="font-title-md text-title-md text-on-surface tracking-tight truncate">{t('records.title')}</h1>
          </div>
          <div className="flex items-center gap-space-xs">
            <Link
              aria-label="Notifications"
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

      <main className="flex flex-col relative w-full pb-24 bg-surface min-h-screen px-margin lg:px-8 lg:pb-12 xl:px-10">
        <div className="flex w-full flex-col gap-space-md pb-6 pt-space-md lg:grid lg:grid-cols-12 lg:items-start lg:gap-6">
          <div className="flex items-start justify-between gap-3 lg:col-span-12">
            <h2 className="font-title-lg text-title-lg text-on-surface tracking-tight">{t('records.heading')}</h2>
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-secondary-container/40 text-primary-container shrink-0">
              <span className="material-symbols-outlined text-[15px]">verified</span>
              <span className="font-caption-bold text-caption-bold text-[11px]">
                {user?.isConfirmed ? t('records.synced') : t('records.unverified')}
              </span>
            </span>
          </div>
          <p className="font-body-md text-body-md text-on-surface-variant -mt-2 lg:col-span-12">
            {t('records.subtitle')}
          </p>

          <div className="rounded-xl bg-surface-container-lowest shadow-[0_2px_12px_rgba(15,23,42,0.04)] p-space-md space-y-space-md lg:col-span-4 lg:col-start-9 lg:row-span-2 lg:row-start-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-full bg-secondary-container/50 text-primary-container flex items-center justify-center shrink-0 font-caption-bold">
                  {patient?.bloodType ?? '—'}
                </div>
                <div className="min-w-0">
                  <p className="font-caption text-caption text-on-surface-variant">{t('records.bloodGroup')}</p>
                  <p className="font-body-md text-body-md font-semibold text-on-surface truncate">
                    {patient?.bloodType ? t(patient.bloodType.includes('-') ? 'records.rhNegative' : 'records.rhPositive', { type: patient.bloodType }) : t('records.notRecorded')}
                  </p>
                </div>
              </div>
              <Link
                className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-surface-container-high text-primary"
                to="/records/profile"
              >
                <span className="material-symbols-outlined text-[15px]">shield</span>
                <span className="font-caption-bold text-caption-bold text-[11px]">{t('records.activeProfile')}</span>
              </Link>
            </div>

            <div className="space-y-space-xs">
              <div className="flex items-center gap-1.5 text-on-surface">
                <span className="material-symbols-outlined text-error text-[16px]">warning</span>
                <span className="font-caption-bold text-caption-bold">{t('records.allergies')}</span>
              </div>
              <div className="flex flex-wrap items-center gap-space-sm">
                {trAll(patient?.allergies).map((allergy) => (
                  <span
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-error-container text-on-error-container font-caption text-caption"
                    key={allergy}
                  >
                    <span className="material-symbols-outlined text-[14px]">coronavirus</span>
                    {allergy}
                  </span>
                ))}
                {(patient?.allergies ?? []).length === 0 && (
                  <span className="font-caption text-caption text-on-surface-variant">{t('records.noneRecorded')}</span>
                )}
                <Link
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-surface-container-high text-primary-container font-caption text-caption"
                  to="/records/profile"
                >
                  <span className="material-symbols-outlined text-[14px]">add</span>
                  {t('records.addAllergy')}
                </Link>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-space-sm">
              <Link
                className="h-11 rounded-lg bg-surface-container-high text-on-surface font-label-md text-label-md flex items-center justify-center gap-1.5 hover:bg-surface-container-highest transition-colors"
                to="/records/vitals"
              >
                <span className="material-symbols-outlined text-[18px] text-primary">ecg_heart</span>
                {t('records.myVitals')}
              </Link>
              <button
                className="h-11 rounded-lg bg-surface-container-high text-on-surface font-label-md text-label-md flex items-center justify-center gap-1.5 hover:bg-surface-container-highest transition-colors"
                onClick={openRecordExport}
                type="button"
              >
                <span className="material-symbols-outlined text-[18px] text-primary">download</span>
                {t('records.downloadRecord')}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between pt-space-xs lg:col-span-8 lg:row-start-3 lg:pt-0">
            <span className="font-caption-bold text-caption-bold text-on-surface-variant uppercase tracking-wider text-[11px]">
              {t('records.consultations')}
            </span>
            <span className="font-caption text-caption text-on-surface-variant">
              {totalPages > page
                ? t('records.encountersMore', { count: entries.length })
                : entries.length >= 3 && entries.length <= 10
                  ? t('records.encountersPlural', { count: entries.length })
                  : t('records.encounters', { count: entries.length })}
            </span>
          </div>

          {error && (
            <div className="lg:col-span-7">
              <ErrorNote message={error} />
            </div>
          )}
          {loading && page === 1 && (
            <div className="lg:col-span-7">
              <Spinner label={t('records.loadingHistory')} />
            </div>
          )}

          <div className="relative ps-5 lg:col-span-8 lg:row-start-4">
            <div className="absolute start-[5px] top-2 bottom-2 w-px bg-outline-variant/60"></div>
            <div className="flex flex-col space-y-space-md">
              {entries.map((entry, index) => {
                const pending = entry.orders.filter((order) => order.status !== 'completed');
                const completed = entry.orders.filter((order) => order.status === 'completed');
                const testCount = entry.orders.reduce((sum, order) => sum + order.items.length, 0);
                return (
                  <div className="relative" key={entry.id}>
                    <span
                      className={`absolute -start-5 top-3 w-[11px] h-[11px] rounded-full ring-4 ring-surface ${
                        index === 0 ? 'bg-primary-container' : 'bg-outline-variant'
                      }`}
                    ></span>
                    <div className="rounded-xl bg-surface-container-lowest shadow-[0_1px_6px_rgba(15,23,42,0.03)] p-space-md space-y-space-sm">
                      <div className="flex items-center justify-between">
                        <span className="font-caption-bold text-caption-bold text-on-surface">
                          {fmt.date(entry.createdAt, { day: '2-digit', month: 'short', year: 'numeric' })}
                        </span>
                        {index === 0 && (
                          <span className="inline-flex items-center gap-1 font-caption text-caption text-on-surface-variant">
                            <span className="material-symbols-outlined text-[14px]">schedule</span>
                            {t('records.latestVisit')}
                          </span>
                        )}
                      </div>
                      <h3 className="font-title-md text-title-md text-on-surface leading-snug">
                        {tr(entry.diagnosis) || tr(entry.complaint) || t('records.consultation')}
                      </h3>
                      <div className="flex items-center gap-1.5 text-on-surface-variant">
                        <span className="material-symbols-outlined text-[16px]">stethoscope</span>
                        <span className="font-caption text-caption">
                          {doctor(entry.doctor.name)} · {tr(entry.doctor.specialization)}
                        </span>
                      </div>
                      {entry.complaint && (
                        <div className="rounded-lg bg-surface-container-low/60 px-3 py-2">
                          <p className="font-caption text-caption text-on-surface">{tr(entry.complaint)}</p>
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-space-sm">
                        {entry.prescriptions.length > 0 && (
                          <Link
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-secondary-container/30 text-primary-container font-caption text-caption"
                            to={`/records/prescriptions/${entry.id}`}
                          >
                            <span className="material-symbols-outlined text-[14px]">pill</span>
                            {t('records.prescriptionCount', { count: entry.prescriptions.length })}
                            <span className="material-symbols-outlined text-[14px] flip-rtl">chevron_right</span>
                          </Link>
                        )}
                        {entry.files.length > 0 && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-surface-container-high text-on-surface-variant font-caption text-caption">
                            <span className="material-symbols-outlined text-[14px]">description</span>
                            {t('records.fileCount', { count: entry.files.length })}
                          </span>
                        )}
                        {testCount > 0 && (
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-caption text-caption ${
                              pending.length > 0
                                ? 'bg-tertiary-fixed text-on-tertiary-fixed'
                                : 'bg-secondary-container/30 text-primary-container'
                            }`}
                          >
                            <span className="material-symbols-outlined text-[14px]">
                              {pending.length > 0 ? 'biotech' : 'check_circle'}
                            </span>
                            {t('records.labCount', { count: testCount })} ·{' '}
                            {pending.length > 0 ? t('records.resultsPending') : t('records.resultsReady')}
                          </span>
                        )}
                        {testCount === 0 && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-surface-container-high text-on-surface-variant font-caption text-caption">
                            <span className="material-symbols-outlined text-[14px]">block</span>
                            {t('records.noLabTests')}
                          </span>
                        )}
                      </div>
                      {pending.length > 0 && (
                        <div className="flex items-start gap-2 rounded-lg bg-surface-container-low/60 px-3 py-2">
                          <span className="material-symbols-outlined text-on-surface-variant text-[16px] mt-0.5">
                            info
                          </span>
                          <p className="font-caption text-caption text-on-surface-variant">
                            {t('records.unlockNote')}
                          </p>
                        </div>
                      )}
                      {completed.length > 0 && (
                        <Link
                          className="flex items-center justify-between rounded-lg bg-surface-container-low/60 px-3 py-2 hover:bg-surface-container-low"
                          to="/results"
                        >
                          <span className="font-caption text-caption text-on-surface">
                            {t('records.viewResults')}
                          </span>
                          <span className="material-symbols-outlined text-primary text-[18px] flip-rtl">chevron_right</span>
                        </Link>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {entries.length === 0 && !loading && !error && (
            <div className="rounded-xl bg-surface-container-lowest p-space-md text-center lg:col-span-7">
              <p className="font-caption text-caption text-on-surface-variant">
                {t('records.noConsultations')}
              </p>
            </div>
          )}

          {page < totalPages && (
            <button
              className="h-11 rounded-lg bg-surface-container-lowest text-primary font-label-md text-label-md flex items-center justify-center gap-1.5 shadow-sm hover:bg-surface-container-low transition-colors lg:col-span-7 lg:row-start-5"
              onClick={() => setPage((value) => value + 1)}
              type="button"
            >
              <span className="material-symbols-outlined text-[18px]">history</span>
              {loading ? t('records.loading') : t('records.loadMore')}
            </button>
          )}
        </div>
      </main>
      <BottomNav />
    </AppShell>
  );
}

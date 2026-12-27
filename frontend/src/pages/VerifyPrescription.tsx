import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useFormatters, useI18n } from '../lib/i18n';
import { localizeText } from '../lib/clinical-i18n';
import type { Clinic, PrescriptionVerification } from '../lib/types';

/**
 * What the QR on a printed prescription resolves to. Public: a pharmacist holding the
 * paper has no account here, so this page asks for nothing and shows only what the paper
 * already shows. The verdict line says exactly what was checked: that a live prescription
 * holds this identifier, and that its stored content still matches the stamp printed
 * beside the code.
 */
export default function VerifyPrescription() {
  const { code = '' } = useParams();
  const { t, locale, setLocale } = useI18n();
  const tr = (value: string | null | undefined) => localizeText(value, locale);
  const f = useFormatters();

  const [result, setResult] = useState<PrescriptionVerification | null>(null);
  const [clinic, setClinic] = useState<Clinic | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setFailed(false);
    Promise.all([
      api.get<PrescriptionVerification>(`/verify/prescriptions/${encodeURIComponent(code)}`, { auth: false }),
      api.get<Clinic>('/clinic', { auth: false }).catch(() => null),
    ])
      .then(([verification, info]) => {
        if (cancelled) return;
        setResult(verification);
        setClinic(info);
      })
      .catch(() => !cancelled && setFailed(true))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [code]);

  const compliance = locale === 'ar'
    ? (clinic?.complianceStatementAr ?? clinic?.complianceStatementEn)
    : (clinic?.complianceStatementEn ?? clinic?.complianceStatementAr);

  return (
    <div className="min-h-screen bg-surface-container-low">
      <header className="border-b border-outline-variant/50 bg-surface-container-lowest">
        <div className="mx-auto flex h-16 w-full max-w-[720px] items-center justify-between gap-3 px-margin">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary text-on-primary">
              <span className="material-symbols-outlined text-[20px]">verified_user</span>
            </span>
            <div className="min-w-0">
              <p className="truncate font-title-md text-[15px] font-semibold text-on-surface">{t('verify.title')}</p>
              <p className="truncate font-caption text-[11px] text-on-surface-variant">
                {clinic?.name ?? 'MedRecords Clinic'}
              </p>
            </div>
          </div>
          <div className="flex rounded-full bg-surface-container-high p-0.5">
            {(['en', 'ar'] as const).map((option) => (
              <button
                className={`h-7 rounded-full px-2.5 font-caption-bold text-[11px] transition-colors ${
                  locale === option ? 'bg-surface-container-lowest text-on-surface shadow-sm' : 'text-on-surface-variant'
                }`}
                key={option}
                onClick={() => setLocale(option)}
                type="button"
              >
                {option === 'en' ? 'English' : 'العربية'}
              </button>
            ))}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[720px] px-margin py-space-md pb-16">
        {loading && (
          <div className="flex items-center justify-center py-16">
            <span className="font-caption text-caption text-on-surface-variant">{t('verify.checking')}</span>
          </div>
        )}

        {!loading && failed && (
          <section className="rounded-2xl bg-surface-container-lowest p-space-lg text-center shadow-[0_1px_10px_rgba(15,23,42,0.06)]">
            <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-error-container">
              <span className="material-symbols-outlined text-[26px] text-error">cloud_off</span>
            </span>
            <p className="mt-3 font-title-md text-title-md text-on-surface">{t('verify.error')}</p>
            <p className="mt-1 font-caption text-caption text-on-surface-variant">{t('verify.errorBody')}</p>
          </section>
        )}

        {!loading && !failed && result && !result.found && (
          <section className="rounded-2xl bg-surface-container-lowest p-space-lg text-center shadow-[0_1px_10px_rgba(15,23,42,0.06)]">
            <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-error-container">
              <span className="material-symbols-outlined text-[26px] text-error">gpp_bad</span>
            </span>
            <p className="mt-3 font-title-md text-title-md text-on-surface">{t('verify.notFound')}</p>
            <p className="mt-1 font-caption text-caption text-on-surface-variant">{t('verify.notFoundBody')}</p>
            <p className="mt-2 font-mono text-[12px] text-on-surface-variant ltr-value" dir="ltr">
              {code.toUpperCase()}
            </p>
          </section>
        )}

        {!loading && !failed && result?.found && (
          <article className="space-y-space-md">
            <section
              className={`rounded-2xl p-space-lg shadow-[0_1px_10px_rgba(15,23,42,0.06)] ${
                result.hashMatches ? 'bg-primary/5' : 'bg-error-container/40'
              }`}
            >
              <div className="flex items-start gap-3">
                <span
                  className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
                    result.hashMatches ? 'bg-primary text-on-primary' : 'bg-error text-on-error'
                  }`}
                >
                  <span className="material-symbols-outlined text-[22px]">
                    {result.hashMatches ? 'verified' : 'report'}
                  </span>
                </span>
                <div className="min-w-0">
                  <p className="font-title-lg text-title-lg font-semibold text-on-surface">
                    {result.hashMatches ? t('verify.verified') : t('verify.hashBad')}
                  </p>
                  <p className="mt-1 font-caption text-caption text-on-surface-variant">
                    {result.hashMatches ? t('verify.verifiedBody') : t('verify.hashBadBody')}
                  </p>
                </div>
              </div>
            </section>

            <section className="grid grid-cols-1 gap-space-sm sm:grid-cols-2">
              <div className="rounded-2xl bg-surface-container-lowest p-space-md shadow-[0_1px_10px_rgba(15,23,42,0.06)]">
                <p className="font-caption-bold text-[11px] uppercase tracking-[0.06em] text-on-surface-variant">
                  {t('verify.identifier')}
                </p>
                <p className="mt-1 font-title-md text-title-md text-on-surface ltr-value" dir="ltr">
                  {result.identifier}
                </p>
                {result.issuedAt && (
                  <p className="mt-1 font-caption text-caption text-on-surface-variant">
                    {t('verify.issued')}: <span className="text-on-surface">{f.date(result.issuedAt, { day: 'numeric', month: 'long', year: 'numeric' })}</span>
                  </p>
                )}
                {result.hash && (
                  <p className="mt-1 break-all font-mono text-[11px] text-on-surface-variant" dir="ltr">
                    {t('verify.stamp')}: SHA256-{result.hash.slice(0, 12).toUpperCase()}
                  </p>
                )}
              </div>

              <div className="rounded-2xl bg-surface-container-lowest p-space-md shadow-[0_1px_10px_rgba(15,23,42,0.06)]">
                <p className="font-caption-bold text-[11px] uppercase tracking-[0.06em] text-on-surface-variant">
                  {t('verify.prescriber')}
                </p>
                <p className="mt-1 font-title-md text-title-md text-on-surface">
                  {t('verify.doctorPrefix')} {result.doctor?.name ? tr(result.doctor.name) : '—'}
                </p>
                <p className="font-caption text-caption text-on-surface-variant">{tr(result.doctor?.specialization)}</p>
                {result.doctor?.licenseNumber && (
                  <p className="font-caption text-caption text-on-surface-variant">
                    {t('verify.licence')}: <span className="ltr-value text-on-surface">{result.doctor.licenseNumber}</span>
                  </p>
                )}
                {result.doctor?.syndicateNumber && (
                  <p className="font-caption text-caption text-on-surface-variant">
                    {t('verify.syndicate')}: <span className="ltr-value text-on-surface">{result.doctor.syndicateNumber}</span>
                  </p>
                )}
              </div>
            </section>

            <section className="rounded-2xl bg-surface-container-lowest p-space-md shadow-[0_1px_10px_rgba(15,23,42,0.06)]">
              <p className="font-caption-bold text-[11px] uppercase tracking-[0.06em] text-on-surface-variant">
                {t('verify.medicines')}
              </p>
              <ol className="mt-space-sm space-y-space-sm">
                {result.drugs.map((drug, index) => (
                  <li className="rounded-xl bg-surface-container-low p-space-sm" key={`${drug.name}-${index}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-body-md text-body-md font-semibold text-on-surface">{drug.name}</p>
                      {drug.dosageForm && (
                        <span className="rounded-full bg-primary/10 px-2.5 py-0.5 font-caption-bold text-[11px] text-primary">
                          {tr(drug.dosageForm)}
                        </span>
                      )}
                    </div>
                    <div className="mt-1.5 grid grid-cols-1 gap-1 sm:grid-cols-2">
                      <p className="font-caption text-caption text-on-surface-variant">
                        {t('verify.dosage')}: <span className="text-on-surface">{tr(drug.dosage)}</span>
                      </p>
                      <p className="font-caption text-caption text-on-surface-variant">
                        {t('verify.duration')}: <span className="text-on-surface">{tr(drug.duration)}</span>
                      </p>
                      {drug.packSize && (
                        <p className="font-caption text-caption text-on-surface-variant">
                          {t('verify.pack')}: <span className="text-on-surface">{tr(drug.packSize)}</span>
                        </p>
                      )}
                      <p className="font-caption text-caption text-on-surface-variant">
                        {t('verify.refills')}:{' '}
                        <span className="text-on-surface">
                          {drug.refills > 0 ? t('verify.refillsSome', { count: drug.refills }) : t('verify.refillsNone')}
                        </span>
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            </section>

            <section className="grid grid-cols-1 gap-space-sm sm:grid-cols-2">
              <div className="rounded-2xl bg-surface-container-lowest p-space-md shadow-[0_1px_10px_rgba(15,23,42,0.06)]">
                <p className="font-caption-bold text-[11px] uppercase tracking-[0.06em] text-on-surface-variant">
                  {t('verify.patient')}
                </p>
                <p className="mt-1 font-title-md text-title-md text-on-surface" dir="ltr">
                  {result.patient?.initials ?? '—'}
                </p>
                <p className="font-caption text-caption text-on-surface-variant">{t('verify.patientNote')}</p>
              </div>
              <div className="rounded-2xl bg-surface-container-lowest p-space-md shadow-[0_1px_10px_rgba(15,23,42,0.06)]">
                <p className="font-caption-bold text-[11px] uppercase tracking-[0.06em] text-on-surface-variant">
                  {t('verify.clinic')}
                </p>
                <p className="mt-1 font-title-md text-title-md text-on-surface">{result.clinic?.name}</p>
                {result.clinic?.licenseNumber && (
                  <p className="font-caption text-caption text-on-surface-variant">
                    {t('verify.licence')}: <span className="ltr-value text-on-surface">{result.clinic.licenseNumber}</span>
                  </p>
                )}
                {result.clinic?.taxRegistrationNumber && (
                  <p className="font-caption text-caption text-on-surface-variant">
                    {t('verify.tax')}: <span className="ltr-value text-on-surface">{result.clinic.taxRegistrationNumber}</span>
                  </p>
                )}
              </div>
            </section>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-outline-variant/60 pt-space-sm">
              <p className="font-caption text-[11px] text-on-surface-variant">{compliance ?? t('verify.appName')}</p>
              <Link className="font-caption-bold text-[11px] text-primary" to="/">
                {t('verify.openApp')}
              </Link>
            </div>
          </article>
        )}
      </main>
    </div>
  );
}

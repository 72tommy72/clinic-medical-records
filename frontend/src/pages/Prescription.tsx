import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ErrorNote, PersonAvatar, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { useFormatters, useI18n } from '../lib/i18n';
import { useClinical } from '../lib/clinical-i18n';
import { useSession } from '../lib/session';
import type { HistoryEntry, Paginated } from '../lib/types';
import { qrSvg } from '../lib/qr';

/**
 * A visit's prescription as an A4 document. Every block the printed form needs is here:
 * the clinic's registrations in the letterhead, the
 * prescriber's licence and syndicate, each drug's form, pack and refills, the QR that
 * resolves to the verification page, and the compliance line at the foot.
 */
export default function Prescription() {
  const { visitId = '' } = useParams();
  const navigate = useNavigate();
  const { t, locale, setLocale } = useI18n();
  const f = useFormatters();
  const { tr, doctor: doctorName } = useClinical();
  const { clinic, patient } = useSession();

  const [entry, setEntry] = useState<HistoryEntry | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [doctorInfo, setDoctorInfo] = useState<{
    slotMinutes: number;
    bio: string | null;
    licenseNumber: string | null;
    syndicateNumber: string | null;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .get<Paginated<HistoryEntry>>('/patients/me/history', { page: 1, limit: 100 })
      .then((res) => {
        if (cancelled) return;
        const found = res.data.find((item) => item.id === visitId) ?? null;
        setEntry(found);
        if (!found) setError(t('rx.notFound'));
        else
          api
            .get<{
              slotMinutes: number;
              bio: string | null;
              licenseNumber: string | null;
              syndicateNumber: string | null;
            }>(`/doctors/${found.doctor.id}`)
            .then(
              (doctor) =>
                !cancelled &&
                setDoctorInfo({
                  slotMinutes: doctor.slotMinutes,
                  bio: doctor.bio,
                  licenseNumber: doctor.licenseNumber ?? null,
                  syndicateNumber: doctor.syndicateNumber ?? null,
                }),
            )
            .catch(() => undefined);
      })
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : t('rx.loadError')))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [visitId, t]);

  const medicines = entry?.prescriptions ?? [];
  const longDate = (iso: string) =>
    f.date(iso, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const shortDate = (iso: string) => f.date(iso, { day: 'numeric', month: 'long', year: 'numeric' });
  // Numeric and left-to-right, like the document footer: a localised month name
  // inside an LTR run reorders in Arabic.
  const printedAt = (() => {
    const now = new Date();
    const two = (value: number) => String(value).padStart(2, '0');
    return `${two(now.getDate())}/${two(now.getMonth() + 1)}/${now.getFullYear()} ${two(now.getHours())}:${two(now.getMinutes())}`;
  })();
  const age = patient?.dateOfBirth
    ? Math.max(
        0,
        Math.floor(
          (Date.now() - new Date(patient.dateOfBirth).getTime()) / (365.25 * 24 * 3600 * 1000),
        ),
      )
    : null;
  // Only name a branch when the clinic has exactly one: the visit does not record which.
  const branch = clinic && clinic.branches.length === 1 ? clinic.branches[0] : null;

  return (
    <div className="rx-page min-h-screen bg-surface-container-low">
      <header className="rx-no-print sticky top-0 z-50 pt-safe bg-surface/85 backdrop-blur-xl shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
        <div className="mx-auto w-full max-w-[900px] px-margin h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <button
              aria-label={t('rx.back')}
              className="w-10 h-10 -ms-2 flex items-center justify-center rounded-full text-on-surface"
              onClick={() => navigate(-1)}
              type="button"
            >
              <span className="material-symbols-outlined text-[22px] flip-rtl">arrow_back</span>
            </button>
            <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-secondary-container/40 text-primary-container font-caption-bold text-[11px] whitespace-nowrap">
              <span className="material-symbols-outlined text-[14px]">description</span>
              {t('rx.viewTitle')}
            </span>
            <h1 className="font-title-md text-title-md text-on-surface truncate">{t('rx.title')}</h1>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden sm:flex rounded-full bg-surface-container-high p-0.5">
              {(['en', 'ar'] as const).map((code) => (
                <button
                  className={`px-2.5 h-7 rounded-full font-caption-bold text-[11px] ${
                    locale === code ? 'bg-surface-container-lowest text-on-surface shadow-sm' : 'text-on-surface-variant'
                  }`}
                  key={code}
                  onClick={() => setLocale(code)}
                  type="button"
                >
                  {code === 'en' ? 'English' : 'العربية'}
                </button>
              ))}
            </div>
            <button
              className="h-9 px-3 rounded-lg bg-primary-container text-on-primary font-caption-bold text-caption-bold flex items-center gap-1.5"
              onClick={() => window.print()}
              type="button"
            >
              <span className="material-symbols-outlined text-[16px]">print</span>
              <span className="hidden sm:inline">{t('rx.print')}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[900px] px-margin py-space-md pb-16">
        {loading && <Spinner label={t('rx.loading')} />}
        {!loading && error && (
          <div className="space-y-space-sm">
            <ErrorNote message={error} />
            <button className="text-primary font-label-md text-label-md" onClick={() => navigate('/records')} type="button">
              {t('rx.backToRecord')}
            </button>
          </div>
        )}

        {entry && (
          <article className="rx-sheet rounded-2xl bg-surface-container-lowest p-space-lg shadow-[0_1px_10px_rgba(15,23,42,0.06)] space-y-space-lg">
            {/* Letterhead */}
            <div className="rx-in flex flex-col sm:flex-row items-start sm:items-center justify-between gap-space-md pb-space-md border-b-2 border-primary/20">
              <div className="flex items-center gap-3">
                <span className="w-11 h-11 rounded-lg bg-primary text-on-primary flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-[24px]">add</span>
                </span>
                <div>
                  <p className="font-title-lg text-title-lg text-primary">{clinic?.name ?? 'MedRecords Clinic'}</p>
                  <p className="font-caption text-caption text-on-surface-variant">{t('rx.clinicLine')}</p>
                </div>
              </div>
              <div className="text-start sm:text-end">
                {clinic?.licenseNumber && (
                  <p className="font-caption text-caption text-on-surface-variant">
                    {t('rx.clinicLicence')}: <span className="text-on-surface ltr-value">{clinic.licenseNumber}</span>
                  </p>
                )}
                {clinic?.taxRegistrationNumber && (
                  <p className="font-caption text-caption text-on-surface-variant">
                    {t('rx.taxRegistration')}: <span className="text-on-surface ltr-value">{clinic.taxRegistrationNumber}</span>
                  </p>
                )}
              </div>
              {branch && (
                <div className="text-start sm:text-end">
                  <p className="font-caption-bold text-caption-bold text-on-surface">{tr(branch.name)}</p>
                  {branch.address && (
                    <p className="font-caption text-caption text-on-surface-variant">{tr(branch.address)}</p>
                  )}
                  {branch.phone && (
                    <p className="font-caption text-caption text-on-surface-variant ltr-value">{branch.phone}</p>
                  )}
                </div>
              )}
            </div>

            {/* Patient and physician */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-space-md">
              <section className="rx-in rounded-xl bg-surface-container-low p-space-md space-y-1.5" style={{ animationDelay: '90ms' }}>
                <p className="font-caption-bold text-[11px] uppercase tracking-[0.06em] text-on-surface-variant">
                  {t('rx.patientInfo')}
                </p>
                <div className="flex items-center gap-2.5">
                  {patient && (
                    <span className="rx-no-print">
                      <PersonAvatar person={{ name: patient.name, gender: patient.gender }} size={44} />
                    </span>
                  )}
                  <p className="font-title-lg text-title-lg text-on-surface">{tr(patient?.name)}</p>
                </div>
                {patient?.medicalRecordNumber && (
                  <p className="font-caption text-caption text-on-surface-variant">
                    {/* The label ends in a parenthesis, so it is its own RTL run: without
                        that the number jumps inside it when the page is Arabic. */}
                    <bdi dir="auto">{t('rx.mrn')}:</bdi>{' '}
                    <bdi className="text-on-surface ltr-value" dir="ltr">
                      {patient.medicalRecordNumber}
                    </bdi>
                  </p>
                )}
                {patient?.dateOfBirth && (
                  <p className="font-caption text-caption text-on-surface-variant">
                    {t('rx.dob')}: <span className="text-on-surface">{shortDate(patient.dateOfBirth)}</span>
                    {age !== null && ` (${t('rx.years', { count: age })})`}
                  </p>
                )}
                {patient?.bloodType && (
                  <p className="font-caption text-caption text-on-surface-variant">
                    {t('rx.bloodType')}: <span className="text-on-surface ltr-value">{patient.bloodType}</span>
                  </p>
                )}
                {patient?.phone && (
                  <p className="font-caption text-caption text-on-surface-variant">
                    {t('rx.phone')}: <span className="text-on-surface ltr-value">{patient.phone}</span>
                  </p>
                )}
                <p className="font-caption text-caption text-on-surface-variant">
                  {t('rx.visitDate')}: <span className="text-on-surface">{longDate(entry.createdAt)}</span>
                </p>
              </section>

              <section className="rx-in rounded-xl bg-surface-container-low p-space-md flex flex-col justify-center gap-1.5" style={{ animationDelay: '150ms' }}>
                <p className="font-caption-bold text-[11px] uppercase tracking-[0.06em] text-on-surface-variant">
                  {t('rx.physician')}
                </p>
                <div className="flex items-center gap-3">
                  <span className="rx-no-print shrink-0">
                    <PersonAvatar person={entry.doctor} size={56} />
                  </span>
                  <div className="min-w-0">
                    <p className="font-title-lg text-title-lg text-on-surface">{doctorName(entry.doctor.name)}</p>
                    <p className="font-caption text-caption text-on-surface-variant">
                      {tr(entry.doctor.specialization)}
                    </p>
                  </div>
                </div>
                {doctorInfo?.licenseNumber && (
                  <p className="font-caption text-caption text-on-surface-variant">
                    {t('rx.licence')}: <span className="text-on-surface ltr-value">{doctorInfo.licenseNumber}</span>
                  </p>
                )}
                {doctorInfo?.syndicateNumber && (
                  <p className="font-caption text-caption text-on-surface-variant">
                    {t('rx.syndicate')}: <span className="text-on-surface ltr-value">{doctorInfo.syndicateNumber}</span>
                  </p>
                )}
                {doctorInfo && (
                  <p className="font-caption text-caption text-on-surface-variant">
                    {t('rx.consultDuration')}:{' '}
                    <span className="text-on-surface">{t('rx.minutes', { count: doctorInfo.slotMinutes })}</span>
                  </p>
                )}
                {doctorInfo?.bio && (
                  <p className="font-caption text-caption text-on-surface-variant leading-relaxed">{tr(doctorInfo.bio)}</p>
                )}
              </section>
            </div>

            {/* Order header */}
            <div className="rx-in flex flex-wrap items-baseline justify-between gap-2" style={{ animationDelay: '210ms' }}>
              <div className="flex items-center gap-2">
                <span className="w-7 h-7 rounded-md bg-primary text-on-primary flex items-center justify-center font-title-md text-[15px]">
                  ℞
                </span>
                <h2 className="font-title-lg text-title-lg font-bold text-on-surface">{t('rx.order')}</h2>
              </div>
              <p className="font-caption text-caption text-on-surface-variant">
                {t('rx.issued')}: <span className="text-on-surface">{longDate(entry.createdAt)}</span>
              </p>
            </div>

            {/* The document's own reference, always shown: it is what the paper is filed by. */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-container-low px-3 py-2">
              {entry.diagnosis ? (
                <p className="font-caption text-caption text-on-surface">
                  {t('rx.diagnosisRef')}: <span className="font-caption-bold text-caption-bold">{tr(entry.diagnosis)}</span>
                </p>
              ) : (
                <span />
              )}
              <p className="font-caption text-caption text-on-surface-variant">
                {t('rx.code')}: <span className="ltr-value text-on-surface">{medicines[0]?.documentNumber ?? '—'}</span>
              </p>
            </div>

            {/* Medicines */}
            <section className="space-y-space-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-body-lg text-body-lg font-semibold text-on-surface">{t('rx.medicinesTitle')}</h2>
                <p className="font-caption text-caption text-on-surface-variant">{t('rx.dispenseNote')}</p>
              </div>
              <ol className="space-y-space-sm">
                {medicines.map((item, index) => (
                  <li
                    className="rx-in rounded-xl bg-surface-container-low p-space-md space-y-2"
                    key={item.id}
                    style={{ animationDelay: `${270 + index * 70}ms` }}
                  >
                    <div className="flex items-start gap-2.5">
                      <span className="w-7 h-7 rounded-full bg-primary text-on-primary flex items-center justify-center font-caption-bold text-caption-bold shrink-0">
                        {index + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="font-title-md text-title-md text-on-surface ltr-value">{item.medicationName}</p>
                        {item.dosageForm && (
                          <span className="mt-1 inline-flex items-center rounded-full bg-primary/10 px-2.5 py-0.5 font-caption-bold text-[11px] text-primary">
                            {tr(item.dosageForm)}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div className="rounded-lg bg-surface-container-lowest p-2.5">
                        <p className="font-caption text-caption text-on-surface-variant">{t('rx.doseLabel')}</p>
                        <p className="font-body-md text-body-md text-on-surface">{tr(item.dosage)}</p>
                      </div>
                      <div className="rounded-lg bg-surface-container-lowest p-2.5">
                        <p className="font-caption text-caption text-on-surface-variant">{t('rx.durationLabel')}</p>
                        <p className="font-body-md text-body-md text-on-surface">
                          {tr(item.duration)}
                          {item.packSize && <span className="text-on-surface-variant"> · {tr(item.packSize)}</span>}
                        </p>
                      </div>
                    </div>
                    <p className="font-caption text-caption text-on-surface-variant">
                      {t('rx.refills')}:{' '}
                      <span className="text-on-surface">
                        {item.refills > 0 ? t('rx.refillsSome', { count: item.refills }) : t('rx.refillsNone')}
                      </span>
                    </p>
                    {item.instructions && (
                      <div className="flex items-start gap-2">
                        <span className="material-symbols-outlined text-primary text-[16px] mt-0.5 shrink-0">info</span>
                        <p className="font-caption text-caption text-on-surface">
                          {t('rx.instructionsLabel')}: {tr(item.instructions)}
                        </p>
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            </section>

            {medicines.some((item) => item.verificationCode) && (
              <section className="space-y-space-sm">
                <p className="font-caption-bold text-[11px] uppercase tracking-[0.06em] text-on-surface-variant">
                  {t('rx.verifyTitle')}
                </p>
                <div className="flex flex-wrap gap-space-sm">
                  {medicines
                    .filter((item) => item.verificationCode)
                    .map((item) => {
                      const url = `${window.location.origin}/verify/rx/${item.verificationCode}`;
                      return (
                        <div
                          className="flex min-w-[260px] flex-1 items-center gap-3 rounded-xl bg-surface-container-low p-space-sm"
                          key={`verify-${item.id}`}
                        >
                          <span
                            className="h-[92px] w-[92px] shrink-0 [&>svg]:h-full [&>svg]:w-full"
                            dangerouslySetInnerHTML={{ __html: qrSvg(url, 4, 4) }}
                          />
                          <div className="min-w-0">
                            <p className="font-caption text-caption text-on-surface-variant">
                              {t('rx.identifier')}:{' '}
                              <span className="font-caption-bold text-on-surface ltr-value">{item.verificationCode}</span>
                            </p>
                            <p className="font-caption text-[11px] text-on-surface-variant">{t('rx.verifyHint')}</p>
                            <p className="mt-0.5 break-all font-mono text-[10px] text-on-surface-variant" dir="ltr">
                              {url}
                            </p>
                            {item.contentHash && (
                              <p className="font-mono text-[10px] text-on-surface-variant" dir="ltr">
                                {t('rx.stamp')}: SHA256-{item.contentHash.slice(0, 12).toUpperCase()}
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })}
                </div>
              </section>
            )}

            {entry.notes && (
              <section className="space-y-1">
                <p className="font-caption-bold text-[11px] uppercase tracking-[0.06em] text-on-surface-variant">
                  {t('rx.clinicalNotes')}
                </p>
                <p className="font-body-md text-body-md text-on-surface">{tr(entry.notes)}</p>
              </section>
            )}

            {/* Signature */}
            <div className="pt-space-md border-t-2 border-primary/20 flex flex-wrap items-end justify-between gap-space-md">
              <p className="font-caption text-caption text-on-surface-variant max-w-[38ch]">{t('rx.issuedNote')}</p>
              <div className="text-end">
                <p className="font-caption text-caption text-on-surface-variant">{t('rx.signature')}</p>
                <p className="font-body-md text-body-md text-on-surface">{doctorName(entry.doctor.name)}</p>
                <p className="font-caption text-caption text-on-surface-variant">{tr(entry.doctor.specialization)}</p>
              </div>
            </div>

            <div className="pt-space-sm border-t border-outline-variant/60 flex flex-wrap items-center justify-between gap-2">
              <p className="font-caption text-caption text-on-surface-variant font-mono ltr-value">
                {t('rx.footerRef')}: {entry.id.slice(-8).toUpperCase()}
              </p>
              <p className="font-caption text-caption text-on-surface-variant">
                {locale === 'ar'
                  ? (clinic?.complianceStatementAr ?? clinic?.complianceStatementEn)
                  : (clinic?.complianceStatementEn ?? clinic?.complianceStatementAr)}
              </p>
              <p className="font-caption text-caption text-on-surface-variant">
                <span className="ltr-value">{printedAt}</span>
                {' · '}
                {t('rx.page')}
              </p>
            </div>
          </article>
        )}
      </main>
    </div>
  );
}

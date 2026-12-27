import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, openPrintPage } from '../../lib/api';
import { useFormatters, useI18n } from '../../lib/i18n';
import { useClinical } from '../../lib/clinical-i18n';
import { ClinicShell } from './ClinicShell';
import {
  Detail,
  EmptyState,
  ErrorState,
  GhostButton,
  PageHeader,
  SectionCard,
  SkeletonRows,
  StatusChip,
  TableWrap,
  TD,
  THead,
  TRow,
  type Tone,
} from '../../components/console';
import type { HistoryEntry, Invoice, Paginated, Patient, ResultPoint, Vitals } from '../../lib/types';
import { errorText } from '../../lib/errors';

type InvoiceRow = Invoice & { issuedAt?: string; number: string };
type VitalsRow = { visitId: string; recordedAt: string; doctor: { id: string; name: string }; vitals: Vitals };

const TABS = ['overview', 'visits', 'results', 'vitals', 'invoices'] as const;
type Tab = (typeof TABS)[number];

const FLAG_TONE: Record<string, Tone> = {
  normal: 'green',
  high: 'amber',
  low: 'amber',
  abnormal: 'amber',
  critical_high: 'red',
  critical_low: 'red',
};

const INVOICE_TONE: Record<string, Tone> = {
  paid: 'green',
  partially_paid: 'amber',
  issued: 'blue',
  awaiting_insurer: 'blue',
  void: 'slate',
  refunded: 'slate',
  draft: 'slate',
};

/**
 * ملف المريض: the whole record for one patient, in the console's own chrome. The API
 * scopes every call to the doctor's care relations, so another doctor's patient is a
 * 404 here as well as on the invoices.
 */
export default function PatientRecord() {
  const { patientId = '' } = useParams();
  const { t } = useI18n();
  const { tr } = useClinical();
  const f = useFormatters();
  const [tab, setTab] = useState<Tab>('overview');
  const [patient, setPatient] = useState<Patient | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [printNote, setPrintNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    setPatient(null);
    try {
      setPatient(await api.get<Patient>(`/patients/${patientId}`));
    } catch (err) {
      setError(errorText(t, err, t('adm.loadError')));
    }
  }, [patientId, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const age = useMemo(() => {
    if (!patient?.dateOfBirth) return null;
    const born = new Date(patient.dateOfBirth);
    const now = new Date();
    let years = now.getFullYear() - born.getFullYear();
    const before = now.getMonth() < born.getMonth() || (now.getMonth() === born.getMonth() && now.getDate() < born.getDate());
    if (before) years -= 1;
    return years;
  }, [patient?.dateOfBirth]);

  return (
    <ClinicShell>
      <PageHeader
        actions={
          <>
            <GhostButton icon="print" onClick={() => void printRecord()}>
              {t('clinic.print')}
            </GhostButton>
            <GhostButton icon="arrow_back" href="/clinic/patients">
              {t('clinic.backToPatients')}
            </GhostButton>
          </>
        }
        overline={patient?.medicalRecordNumber ?? t('clinic.record')}
        subtitle={patient ? `${patient.phone ?? '—'} · ${patient.email ?? '—'}` : t('clinic.patientsSubtitle')}
        title={patient ? tr(patient.name) : t('clinic.record')}
      />

      <div className="space-y-4 px-4 py-4 lg:px-8 lg:py-6">
        {printNote && (
          <div className="flex items-center gap-2 rounded-xl border border-outline-variant/60 bg-surface-container-low px-3.5 py-2.5 font-caption text-[11px] text-on-surface-variant">
            <span className="material-symbols-outlined text-[16px]">info</span>
            {printNote}
          </div>
        )}
        {error && <ErrorState message={error} retry={() => void load()} retryLabel={t('adm.retry')} />}
        {!patient && !error && <SkeletonRows columns={4} rows={4} />}

        {patient && (
          <>
            <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-outline-variant/50 bg-surface-container-lowest p-1.5">
              {TABS.map((name) => (
                <button
                  className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3 font-caption-bold text-[11px] transition-colors ${
                    tab === name
                      ? 'bg-primary-container text-on-primary shadow-[0_1px_3px_rgba(15,118,110,0.28)]'
                      : 'text-on-surface-variant hover:bg-surface-container-low'
                  }`}
                  key={name}
                  onClick={() => setTab(name)}
                  type="button"
                >
                  {t(`clinic.tab.${name}` as never)}
                </button>
              ))}
            </div>

            {tab === 'overview' && (
              <div className="grid gap-4 lg:grid-cols-2">
                <SectionCard icon="badge" title={t('clinic.patientDetails')}>
                  <div className="grid gap-x-4 gap-y-3 px-4 py-3 sm:grid-cols-2">
                    <Detail label={t('clinic.mrn')} value={patient.medicalRecordNumber ?? '—'} />
                    <Detail label={t('adm.colPhone')} value={patient.phone ?? '—'} />
                    <Detail label={t('clinic.email')} value={patient.email ?? '—'} />
                    <Detail
                      label={t('clinic.birth')}
                      value={
                        patient.dateOfBirth
                          ? `${f.date(patient.dateOfBirth, { day: '2-digit', month: 'short', year: 'numeric' })}${age !== null ? ` · ${t('clinic.years', { count: age })}` : ''}`
                          : '—'
                      }
                    />
                    <Detail label={t('clinic.gender')} value={patient.gender ? t(`clinic.sex.${patient.gender}` as never) : '—'} />
                    <Detail label={t('clinic.bloodType')} value={patient.bloodType ?? '—'} />
                  </div>
                </SectionCard>

                <SectionCard icon="clinical_notes" title={t('clinic.medicalSummary')}>
                  <div className="space-y-3 px-4 py-3">
                    <Detail
                      label={t('clinic.allergies')}
                      value={
                        patient.allergies.length ? (
                          <span className="flex flex-wrap gap-1.5">
                            {patient.allergies.map((item) => (
                              <StatusChip key={item} tone="red">
                                {tr(item)}
                              </StatusChip>
                            ))}
                          </span>
                        ) : (
                          t('clinic.noneRecorded')
                        )
                      }
                    />
                    <Detail
                      label={t('clinic.chronic')}
                      value={
                        patient.chronicDiseases.length ? (
                          <span className="flex flex-wrap gap-1.5">
                            {patient.chronicDiseases.map((item) => (
                              <StatusChip key={item} tone="amber">
                                {tr(item)}
                              </StatusChip>
                            ))}
                          </span>
                        ) : (
                          t('clinic.noneRecorded')
                        )
                      }
                    />
                    <Detail
                      label={t('clinic.insurance')}
                      value={
                        patient.insurance
                          ? `${tr(patient.insurance.insurerName)} · ${patient.insurance.memberNumber}`
                          : t('clinic.noInsurance')
                      }
                    />
                    <Detail
                      label={t('clinic.emergency')}
                      value={
                        patient.emergencyContact
                          ? `${tr(patient.emergencyContact.name)} · ${tr(patient.emergencyContact.relation)} · ${patient.emergencyContact.phone}`
                          : '—'
                      }
                    />
                  </div>
                </SectionCard>
              </div>
            )}

            {tab !== 'overview' && <RecordTab patientId={patient.id} tab={tab} />}
          </>
        )}
      </div>
    </ClinicShell>
  );

  async function printRecord() {
    setPrintNote(null);
    try {
      if (!(await openPrintPage(`/patients/${patientId}/export`))) setPrintNote(t('adm.printBlocked'));
    } catch (err) {
      setPrintNote(errorText(t, err, t('adm.loadError')));
    }
  }
}

/** One panel per tab, each loading its own endpoint so a slow tab never blocks the record. */
function RecordTab({ patientId, tab }: { patientId: string; tab: Tab }) {
  const { t } = useI18n();
  const { tr, doctor: doctorName } = useClinical();
  const f = useFormatters();
  const [visits, setVisits] = useState<HistoryEntry[] | null>(null);
  const [results, setResults] = useState<ResultPoint[] | null>(null);
  const [vitals, setVitals] = useState<VitalsRow[] | null>(null);
  const [invoices, setInvoices] = useState<InvoiceRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      if (tab === 'visits') {
        setVisits(null);
        setVisits((await api.get<Paginated<HistoryEntry>>(`/patients/${patientId}/history`, { limit: 50 })).data);
      }
      if (tab === 'results') {
        setResults(null);
        setResults((await api.get<Paginated<ResultPoint>>(`/patients/${patientId}/results`, { limit: 50 })).data);
      }
      if (tab === 'vitals') {
        setVitals(null);
        setVitals((await api.get<Paginated<VitalsRow>>(`/patients/${patientId}/vitals`, { limit: 50 })).data);
      }
      if (tab === 'invoices') {
        setInvoices(null);
        setInvoices((await api.get<Paginated<InvoiceRow>>('/billing/invoices', { patientId, limit: 50 })).data);
      }
    } catch (err) {
      setError(errorText(t, err, t('adm.loadError')));
    }
  }, [patientId, tab, t]);

  useEffect(() => {
    void load();
  }, [load]);

  if (error) return <ErrorState message={error} retry={() => void load()} retryLabel={t('adm.retry')} />;

  if (tab === 'visits') {
    if (!visits) return <SkeletonRows columns={4} rows={3} />;
    if (visits.length === 0) return <EmptyState body={t('clinic.noVisitsBody')} icon="clinical_notes" title={t('clinic.noVisits')} />;
    return (
      <SectionCard icon="clinical_notes" title={t('clinic.tab.visits')}>
        <div className="divide-y divide-outline-variant/40">
          {visits.map((visit) => (
            <div className="px-4 py-3" key={visit.id}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-title-md text-[15px] font-semibold text-on-surface">
                  {f.date(visit.createdAt, { day: '2-digit', month: 'short', year: 'numeric' })}
                </p>
                <span className="font-caption text-[11px] text-on-surface-variant">{doctorName(visit.doctor.name)}</span>
              </div>
              <p className="mt-1 font-body-md text-body-md text-on-surface">{tr(visit.diagnosis ?? visit.complaint ?? '—')}</p>
              {visit.notes && <p className="mt-0.5 font-caption text-[11px] text-on-surface-variant">{tr(visit.notes)}</p>}
              <Link
                className="mt-2 inline-flex h-8 items-center gap-1 rounded-lg bg-surface-container-high px-2.5 font-caption-bold text-[11px] text-on-surface"
                to={`/clinic/visit/${visit.id}`}
              >
                <span className="material-symbols-outlined text-[16px]">open_in_new</span>
                {t('clinic.openVisit')}
              </Link>
            </div>
          ))}
        </div>
      </SectionCard>
    );
  }

  if (tab === 'results') {
    if (!results) return <SkeletonRows columns={4} rows={3} />;
    if (results.length === 0) return <EmptyState body={t('clinic.noResultsBody')} icon="science" title={t('clinic.noResults')} />;
    return (
      <SectionCard icon="science" title={t('clinic.tab.results')}>
        <TableWrap minWidth={720}>
          <THead
            columns={[
              { key: 'test', label: t('clinic.test') },
              { key: 'value', label: t('clinic.value') },
              { key: 'flag', label: t('clinic.flag') },
              { key: 'date', label: t('clinic.resulted'), align: 'end' },
            ]}
          />
          <tbody>
            {results.map((row) => (
              <TRow key={`${row.orderId}-${row.testId}`}>
                <TD>
                  <p className="font-body-md text-body-md text-on-surface">{row.name}</p>
                  <p className="font-caption text-[11px] text-on-surface-variant">{tr(row.referenceRange ?? '')}</p>
                </TD>
                <TD>
                  <span className="font-title-md text-[15px] font-semibold tabular-nums text-on-surface" dir="ltr">
                    {row.value}
                    {row.unit ? ` ${row.unit}` : ''}
                  </span>
                </TD>
                <TD>
                  {row.flag ? (
                    <StatusChip tone={FLAG_TONE[row.flag] ?? 'slate'}>{t(`clinic.flagValue.${row.flag}` as never)}</StatusChip>
                  ) : (
                    <span className="font-caption text-[11px] text-on-surface-variant">—</span>
                  )}
                </TD>
                <TD align="end">
                  <span className="font-caption text-[11px] tabular-nums text-on-surface-variant">
                    {f.date(row.resultedAt, { day: '2-digit', month: 'short', year: 'numeric' })}
                  </span>
                </TD>
              </TRow>
            ))}
          </tbody>
        </TableWrap>
      </SectionCard>
    );
  }

  if (tab === 'vitals') {
    if (!vitals) return <SkeletonRows columns={4} rows={3} />;
    if (vitals.length === 0) return <EmptyState body={t('clinic.noVitalsBody')} icon="monitor_heart" title={t('clinic.noVitals')} />;
    return (
      <SectionCard icon="monitor_heart" title={t('clinic.tab.vitals')}>
        <div className="divide-y divide-outline-variant/40">
          {vitals.map((row) => (
            <div className="px-4 py-3" key={row.visitId}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-caption-bold text-[11px] uppercase tracking-[0.06em] text-primary">
                  {f.date(row.recordedAt, { day: '2-digit', month: 'short', year: 'numeric' })}
                </p>
                <span className="font-caption text-[11px] text-on-surface-variant">{doctorName(row.doctor.name)}</span>
              </div>
              <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5">
                {[
                  ['clinic.vital.bp', row.vitals.systolic && row.vitals.diastolic ? `${row.vitals.systolic}/${row.vitals.diastolic} mmHg` : null],
                  ['clinic.vital.pulse', row.vitals.heartRate ? `${row.vitals.heartRate} bpm` : null],
                  ['clinic.vital.temp', row.vitals.temperatureC ? `${row.vitals.temperatureC} °C` : null],
                  ['clinic.vital.oxygen', row.vitals.oxygenSaturation ? `${row.vitals.oxygenSaturation}%` : null],
                  ['clinic.vital.weight', row.vitals.weightKg ? `${row.vitals.weightKg} kg` : null],
                  ['clinic.vital.bmi', row.vitals.bmi ? `${row.vitals.bmi}` : null],
                ]
                  .filter(([, value]) => !!value)
                  .map(([label, value]) => (
                    <span className="inline-flex items-baseline gap-1.5" key={label}>
                      <span className="font-caption text-[11px] text-on-surface-variant">{t(label as never)}</span>
                      <span className="font-title-md text-[14px] font-semibold tabular-nums text-on-surface" dir="ltr">
                        {value}
                      </span>
                    </span>
                  ))}
              </div>
            </div>
          ))}
        </div>
      </SectionCard>
    );
  }

  if (tab === 'invoices') {
    if (!invoices) return <SkeletonRows columns={4} rows={3} />;
    if (invoices.length === 0) return <EmptyState body={t('clinic.noInvoicesBody')} icon="receipt_long" title={t('clinic.noInvoices')} />;
    return (
      <SectionCard icon="receipt_long" title={t('clinic.tab.invoices')}>
        <TableWrap minWidth={720}>
          <THead
            columns={[
              { key: 'number', label: t('clinic.invoiceNumber') },
              { key: 'date', label: t('clinic.issued') },
              { key: 'total', label: t('clinic.total') },
              { key: 'status', label: t('adm.colStatus'), align: 'end' },
            ]}
          />
          <tbody>
            {invoices.map((row) => (
              <TRow key={row.id}>
                <TD>
                  <p className="font-body-md text-body-md text-on-surface" dir="ltr">
                    {row.number}
                  </p>
                </TD>
                <TD>
                  <span className="font-caption text-[11px] tabular-nums text-on-surface-variant">
                    {row.issuedAt ? f.date(row.issuedAt, { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}
                  </span>
                </TD>
                <TD>
                  <span className="font-title-md text-[15px] font-semibold tabular-nums text-on-surface">
                    {f.money(row.total, row.currency)}
                  </span>
                </TD>
                <TD align="end">
                  <StatusChip tone={INVOICE_TONE[row.status] ?? 'slate'}>{t(`clinic.invoiceStatus.${row.status}` as never)}</StatusChip>
                </TD>
              </TRow>
            ))}
          </tbody>
        </TableWrap>
      </SectionCard>
    );
  }

  return null;
}

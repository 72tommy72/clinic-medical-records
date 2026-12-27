import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { useClinical } from '../../lib/clinical-i18n';
import { ClinicShell } from './ClinicShell';
import { dayMonthYear, dayMonthYearTime } from '../admin/dates';
import {
  Detail,
  EmptyState,
  ErrorState,
  GhostButton,
  IconChip,
  PageHeader,
  SectionCard,
  SkeletonRows,
  StatusChip,
  Tag,
  type Tone,
} from '../../components/console';
import type {
  Appointment,
  DiagnosticOrder,
  HistoryEntry,
  MedicalFile,
  Paginated,
  Prescription,
  ResultFlag,
} from '../../lib/types';
import { errorText } from '../../lib/errors';

const FLAG_TONE: Record<ResultFlag, Tone> = {
  normal: 'green',
  high: 'amber',
  low: 'amber',
  critical_high: 'red',
  critical_low: 'red',
  abnormal: 'violet',
};

const ORDER_TONE: Record<string, Tone> = {
  ordered: 'blue',
  in_progress: 'amber',
  completed: 'green',
  cancelled: 'slate',
};

/**
 * One visit, read-only, for the doctor who saw the patient: the clinical summary,
 * vitals, prescriptions, the lab orders it produced and its documents, in the order
 * `visit_details` lays them out.
 */
export default function ClinicVisit() {
  const { id } = useParams<{ id: string }>();
  const { t, locale } = useI18n();
  const { tr, doctor } = useClinical();
  const f = {
    date: (iso: string, options: Record<string, unknown> = {}) =>
      new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en-GB', {
        timeZone: 'Africa/Cairo',
        numberingSystem: 'latn',
        ...options,
      }).format(new Date(iso)),
  };
  const [visit, setVisit] = useState<HistoryEntry | null>(null);
  const [appointment, setAppointment] = useState<Appointment | null>(null);
  const [orders, setOrders] = useState<DiagnosticOrder[]>([]);
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);
  const [files, setFiles] = useState<MedicalFile[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setVisit(null);
    setError(null);
    api
      .get<HistoryEntry>(`/medical-visits/${id}`)
      .then((res) => {
        if (cancelled) return;
        setVisit(res);
        // The single-visit response carries the note and vitals; its orders, prescriptions
        // and files are the visit's own lists, fetched by visitId.
        void Promise.all([
          api.get<Paginated<DiagnosticOrder>>('/diagnostics/orders', { visitId: id, limit: 50 }),
          api.get<Paginated<Prescription>>('/prescriptions', { visitId: id, limit: 50 }),
          api.get<Paginated<MedicalFile>>('/medical-files', { visitId: id, limit: 50 }),
        ])
          .then(([orderRes, prescriptionRes, fileRes]) => {
            if (cancelled) return;
            setOrders(orderRes.data);
            setPrescriptions(prescriptionRes.data);
            setFiles(fileRes.data);
          })
          .catch(() => undefined);
        if (res.appointmentId) {
          api
            .get<Appointment>(`/appointments/${res.appointmentId}`)
            .then((appointmentRes) => !cancelled && setAppointment(appointmentRes))
            .catch(() => undefined);
        }
      })
      .catch((err) => !cancelled && setError(errorText(t, err, t('adm.loadError'))));
    return () => {
      cancelled = true;
    };
  }, [id, t]);

  return (
    <ClinicShell>
      <PageHeader
        actions={
          <GhostButton href="/clinic/today" icon="arrow_back">
            {t('clinic.backToDay')}
          </GhostButton>
        }
        overline={t('clinic.overline.visit')}
        subtitle={
          visit
            ? `${tr(visit.patient.name)} · ${doctor(visit.doctor.name)}`
            : error
              ? t('clinic.visitErrorSub')
              : t('clinic.loadingVisit')
        }
        title={visit ? t('clinic.visitOn', { date: dayMonthYear(f, visit.createdAt) }) : t('clinic.visit')}
      />

      <div className="space-y-4 px-4 py-4 lg:px-8 lg:py-6">
        {!visit && !error && <SkeletonRows columns={2} rows={4} />}
        {error && (
          <div className="rounded-xl border border-outline-variant/50 bg-surface-container-lowest">
            <ErrorState message={error} retryLabel={t('adm.retry')} />
          </div>
        )}

        {visit && (
          <>
            {/* Visit identity: who, when, where, and how long it was booked for. */}
            <div className="rounded-xl border border-outline-variant/50 bg-surface-container-lowest p-4 shadow-[0_1px_2px_rgba(19,27,46,0.05)] lg:p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusChip tone="green">{t('clinic.visitRecorded')}</StatusChip>
                    <Tag tone="teal">
                      <span className="material-symbols-outlined text-[13px]">apartment</span>
                      {tr(appointment?.branch?.name ?? '')}
                    </Tag>
                    {visit.patient.medicalRecordNumber && (
                      <Tag tone="slate">
                        <span className="material-symbols-outlined text-[13px]">badge</span>
                        <span dir="ltr">{visit.patient.medicalRecordNumber}</span>
                      </Tag>
                    )}
                  </div>
                  <h2 className="mt-2 font-title-lg text-[22px] leading-7 font-semibold text-on-surface">
                    {t('clinic.visitOn', { date: dayMonthYear(f, visit.createdAt) })}
                  </h2>
                  <p className="mt-1 inline-flex items-center gap-1.5 font-body-md text-body-md text-on-surface-variant">
                    <span className="material-symbols-outlined text-[17px]">stethoscope</span>
                    {doctor(visit.doctor.name)}
                    <span className="text-outline-variant"> · </span>
                    {tr(visit.doctor.specialization ?? '')}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-surface-container-high/70 px-3 font-caption-bold text-caption-bold text-on-surface-variant">
                    <span className="material-symbols-outlined text-[16px]">schedule</span>
                    {t('clinic.recordedAt', { time: dayMonthYearTime(f, visit.createdAt) })}
                  </span>
                  {appointment && (
                    <Link
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-outline-variant px-3 font-caption-bold text-caption-bold text-on-surface-variant transition-colors hover:bg-surface-container-low"
                      to={`/clinic/today`}
                    >
                      <span className="material-symbols-outlined text-[16px]">receipt_long</span>
                      {t('clinic.appointment', { status: t(`adm.status.${appointment.status}` as never) })}
                    </Link>
                  )}
                </div>
              </div>
            </div>

            <div className="grid gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
              <div className="space-y-4">
                <SectionCard icon="clinical_notes" subtitle={t('clinic.summaryNote')} title={t('clinic.summary')}>
                  <div className="space-y-3">
                    <Block label={t('clinic.chiefComplaint')} value={tr(visit.complaint ?? '')} />
                    <div className="rounded-xl bg-primary-container/10 p-3">
                      <p className="font-caption-bold text-[10px] uppercase tracking-[0.1em] text-primary">{t('clinic.diagnosis')}</p>
                      <p className="mt-1 font-title-md text-[17px] leading-6 font-semibold text-on-surface" dir="auto">
                        {tr(visit.diagnosis ?? t('clinic.noDiagnosis'))}
                      </p>
                    </div>
                    <Block label={t('clinic.notes')} value={tr(visit.notes ?? '')} />
                  </div>
                </SectionCard>

                <SectionCard icon="biotech" title={t('clinic.labsAndImaging')} trailing={<span className="font-caption text-[11px] text-on-surface-variant">{t('clinic.ordersCount', { count: orders.length })}</span>}>
                  {orders.length === 0 ? (
                    <EmptyState body={t('clinic.noOrdersBody')} icon="science" title={t('clinic.noOrders')} />
                  ) : (
                    <div className="space-y-3">
                      {orders.map((order) => (
                        <OrderCard f={f} key={order.id} order={order} />
                      ))}
                    </div>
                  )}
                </SectionCard>
              </div>

              <div className="space-y-4">
                <SectionCard icon="monitor_heart" subtitle={t('clinic.normalRange')} title={t('clinic.vitals')}>
                  {visit.vitals ? (
                    <div className="grid grid-cols-2 gap-2.5">
                      <Vital
                        icon="blood_pressure"
                        label={t('clinic.bp')}
                        unit={t('clinic.unitMmhg')}
                        value={visit.vitals.systolic && visit.vitals.diastolic ? `${visit.vitals.systolic}/${visit.vitals.diastolic}` : '—'}
                      />
                      <Vital icon="favorite" label={t('clinic.pulse')} unit={t('clinic.unitBpm')} value={visit.vitals.heartRate ?? '—'} />
                      <Vital icon="device_thermostat" label={t('clinic.temp')} unit={t('clinic.unitC')} value={visit.vitals.temperatureC ?? '—'} />
                      <Vital icon="spo2" label={t('clinic.oxygen')} unit="%" value={visit.vitals.oxygenSaturation ?? '—'} />
                      {visit.vitals.weightKg !== null && (
                        <Vital icon="weight" label={t('clinic.weight')} unit={t('clinic.unitKg')} value={visit.vitals.weightKg} />
                      )}
                      {visit.vitals.bmi !== null && <Vital icon="straighten" label={t('clinic.bmi')} unit="" value={visit.vitals.bmi} />}
                    </div>
                  ) : (
                    <p className="font-caption text-caption text-on-surface-variant">{t('clinic.noVitals')}</p>
                  )}
                </SectionCard>

                <SectionCard
                  icon="medication"
                  title={t('clinic.prescriptions')}
                  trailing={
                    prescriptions.length > 0 ? (
                      <Tag tone="teal">{t('clinic.activeMeds', { count: prescriptions.length })}</Tag>
                    ) : undefined
                  }
                >
                  {prescriptions.length === 0 ? (
                    <EmptyState body={t('clinic.noRxBody')} icon="medication" title={t('clinic.noRx')} />
                  ) : (
                    <div className="space-y-2.5">
                      {prescriptions.map((prescription) => (
                        <div className="rounded-xl border border-outline-variant/60 bg-surface-container-low/60 p-3" key={prescription.id}>
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate font-title-md text-[15px] leading-5 font-semibold text-on-surface">
                                <span className="ltr-value inline-block">{prescription.medicationName}</span>
                              </p>
                              <p className="mt-0.5 font-caption text-[11px] text-on-surface-variant">
                                <span className="inline-block" dir="auto">
                                  {tr(prescription.dosage)}
                                </span>
                              </p>
                            </div>
                            <IconChip icon="medication" size={28} />
                          </div>
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            <Tag tone="slate">
                              <span className="material-symbols-outlined text-[12px]">event_repeat</span>
                              {t('clinic.durationDays', { count: tr(prescription.duration) })}
                            </Tag>
                            {prescription.instructions && <Tag tone="violet">{tr(prescription.instructions)}</Tag>}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </SectionCard>

                <SectionCard icon="folder_open" title={t('clinic.documents')} trailing={<span className="font-caption text-[11px] text-on-surface-variant">{t('clinic.filesCount', { count: files.length })}</span>}>
                  {files.length === 0 ? (
                    <EmptyState body="" icon="folder_off" title={t('clinic.noFiles')} />
                  ) : (
                    <div className="space-y-2">
                      {files.map((file) => (
                        <div className="flex items-center gap-2.5 rounded-xl border border-outline-variant/60 bg-surface-container-low/60 px-3 py-2" key={file.id}>
                          <IconChip icon="description" size={28} />
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-body-md text-body-md text-on-surface">{file.title}</p>
                            <p className="font-caption text-[11px] text-on-surface-variant">
                              {tr(file.kind)} · {dayMonthYear(f, file.createdAt)}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </SectionCard>
              </div>
            </div>
          </>
        )}
      </div>
    </ClinicShell>
  );
}

function Block({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-surface-container-low px-3 py-2.5">
      <p className="font-caption-bold text-[10px] uppercase tracking-[0.1em] text-on-surface-variant">{label}</p>
      <p className="mt-1 font-body-md text-body-md leading-6 text-on-surface" dir="auto">
        {value || '—'}
      </p>
    </div>
  );
}

function Vital({ icon, label, value, unit }: { icon: string; label: string; value: string | number; unit: string }) {
  return (
    <div className="rounded-xl border border-outline-variant/60 bg-surface-container-low/60 px-2.5 py-2">
      <div className="flex items-center gap-1.5">
        <span className="material-symbols-outlined text-[15px] text-primary">{icon}</span>
        <p className="truncate font-caption text-[11px] text-on-surface-variant">{label}</p>
      </div>
      <p className="mt-1 font-title-md text-[17px] leading-6 font-semibold tabular-nums text-on-surface">
        {value}
        {unit ? <span className="font-caption text-[10px] font-normal text-on-surface-variant"> {unit}</span> : null}
      </p>
    </div>
  );
}

function OrderCard({ order, f }: { order: DiagnosticOrder; f: { date: (iso: string, options?: Record<string, unknown>) => string } }) {
  const { t } = useI18n();
  const done = order.items.filter((item) => item.result).length;
  return (
    <div className="rounded-xl border border-outline-variant/60 bg-surface-container-low/40 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-caption-bold text-[11px] text-on-surface-variant">
          <span className="material-symbols-outlined text-[15px]">receipt</span>
          {dayMonthYear(f, order.createdAt)}
        </span>
        <div className="flex items-center gap-1.5">
          {order.priority === 'urgent' && <Tag tone="red">{t('adm.priority.urgent')}</Tag>}
          <StatusChip tone={ORDER_TONE[order.status] ?? 'slate'}>{t(`adm.labStatus.${order.status}` as never)}</StatusChip>
        </div>
      </div>
      <div className="mt-2 space-y-2">
        {order.items.map((item) => (
          <div className="rounded-lg bg-surface-container-lowest px-3 py-2" key={item.id}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-body-md text-body-md font-medium text-on-surface">
                <span className="ltr-value inline-block">{item.name}</span>
                {item.unit && <span className="font-caption text-[11px] text-on-surface-variant"> ({item.unit})</span>}
              </p>
              {item.result ? (
                <span className="inline-flex items-center gap-1.5">
                  <span className="font-title-md text-[15px] font-semibold tabular-nums text-on-surface">
                    <span className="inline-block" dir="auto">{item.result.value}</span>
                  </span>
                  {item.result.flag && (
                    <StatusChip tone={FLAG_TONE[item.result.flag]}>
                      {t(`clinic.flag.${item.result.flag}` as never)}
                    </StatusChip>
                  )}
                </span>
              ) : (
                <StatusChip tone="slate">{t('clinic.pending')}</StatusChip>
              )}
            </div>
            {item.referenceRange && (
              <p className="mt-0.5 font-caption text-[11px] text-on-surface-variant">
                {t('clinic.referenceShort')}{' '}
                <span className="ltr-value inline-block" dir="ltr">
                  {item.referenceRange}
                </span>
              </p>
            )}
            {item.result?.comment && (
              <p className="mt-1 font-caption text-[11px] text-on-surface-variant" dir="auto">
                {item.result.comment}
              </p>
            )}
          </div>
        ))}
      </div>
      <p className="mt-2 font-caption text-[11px] text-on-surface-variant">
        {t('clinic.progressOf', { done, total: order.items.length })}
      </p>
    </div>
  );
}

export { Detail };

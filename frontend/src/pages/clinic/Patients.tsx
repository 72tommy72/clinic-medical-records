import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { useFormatters, useI18n } from '../../lib/i18n';
import { useClinical } from '../../lib/clinical-i18n';
import { ClinicShell } from './ClinicShell';
import {
  EmptyState,
  ErrorState,
  GhostButton,
  PageHeader,
  PersonCell,
  SearchField,
  SectionCard,
  SkeletonRows,
  TableWrap,
  TD,
  THead,
  TRow,
} from '../../components/console';
import type { Paginated, Patient } from '../../lib/types';
import { errorText } from '../../lib/errors';

type PatientRow = Patient & {
  lastVisitAt: string | null;
  nextAppointmentAt: string | null;
};

/**
 * المرضى: every patient the doctor treats (the API scopes the list to the caller's
 * own care relations), searchable by name, phone or record number.
 */
export default function ClinicPatients() {
  const { t } = useI18n();
  const { tr } = useClinical();
  const f = useFormatters();
  const [rows, setRows] = useState<PatientRow[] | null>(null);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (needle: string) => {
      setError(null);
      setRows(null);
      try {
        const page = await api.get<Paginated<PatientRow>>('/patients', {
          search: needle.trim() || undefined,
          limit: 50,
        });
        setRows(page.data);
        setTotal(page.meta.total);
      } catch (err) {
        setError(errorText(t, err, t('adm.loadError')));
        setRows([]);
      }
    },
    [t],
  );

  useEffect(() => {
    const handle = setTimeout(() => void load(search), 250);
    return () => clearTimeout(handle);
  }, [load, search]);

  return (
    <ClinicShell>
      <PageHeader
        actions={
          <GhostButton icon="refresh" onClick={() => void load(search)}>
            {t('adm.refresh')}
          </GhostButton>
        }
        count={rows ? total : undefined}
        overline={t('clinic.overline.patients')}
        subtitle={t('clinic.patientsSubtitle')}
        title={t('clinic.patients')}
      />

      <div className="space-y-4 px-4 py-4 lg:px-8 lg:py-6">
        <SectionCard icon="groups" title={t('clinic.patients')} subtitle={t('clinic.patientsHint')}>
          <div className="flex flex-wrap items-center gap-2 border-b border-outline-variant/50 px-4 py-3">
            <SearchField
              className="min-w-[220px] flex-1"
              onChange={setSearch}
              placeholder={t('clinic.searchPatients')}
              value={search}
            />
          </div>

          {!rows && !error && <SkeletonRows columns={4} />}
          {error && <ErrorState message={error} retry={() => void load(search)} retryLabel={t('adm.retry')} />}
          {rows && rows.length === 0 && !error && (
            <EmptyState body={t('clinic.emptyPatientsBody')} icon="person_search" title={t('clinic.emptyPatientsTitle')} />
          )}

          {rows && rows.length > 0 && (
            <div className="hidden md:block">
              <TableWrap minWidth={820}>
                <THead
                  columns={[
                    { key: 'patient', label: t('adm.colPatient') },
                    { key: 'last', label: t('clinic.colLastVisit') },
                    { key: 'next', label: t('clinic.colNext') },
                    { key: 'open', label: '', align: 'end' },
                  ]}
                />
                <tbody>
                  {rows.map((row) => (
                    <TRow key={row.id}>
                      <TD>
                        <PersonCell
                          meta={
                            <span className="inline-flex items-center gap-1.5" dir="ltr">
                              {row.medicalRecordNumber && <span>{row.medicalRecordNumber}</span>}
                              {row.medicalRecordNumber && row.phone ? <span>·</span> : null}
                              <span>{row.phone ?? ''}</span>
                            </span>
                          }
                          name={tr(row.name)}
                          person={{ id: row.id, name: row.name }}
                        />
                      </TD>
                      <TD>
                        <span className="font-caption text-caption tabular-nums text-on-surface-variant">
                          {row.lastVisitAt ? f.date(row.lastVisitAt, { day: '2-digit', month: 'short', year: 'numeric' }) : t('clinic.never')}
                        </span>
                      </TD>
                      <TD>
                        <span className="font-caption text-caption tabular-nums text-on-surface-variant">
                          {row.nextAppointmentAt ? f.date(row.nextAppointmentAt, { day: '2-digit', month: 'short', year: 'numeric' }) : t('clinic.none')}
                        </span>
                      </TD>
                      <TD align="end">
                        <Link
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-primary-container px-2.5 font-caption-bold text-[11px] text-on-primary transition-colors hover:brightness-95"
                          to={`/clinic/patient/${row.id}`}
                        >
                          <span className="material-symbols-outlined text-[16px]">folder_open</span>
                          {t('clinic.openRecord')}
                        </Link>
                      </TD>
                    </TRow>
                  ))}
                </tbody>
              </TableWrap>
            </div>
          )}

          {rows && rows.length > 0 && (
            <div className="divide-y divide-outline-variant/40 md:hidden">
              {rows.map((row) => (
                <div className="px-4 py-3" key={row.id}>
                  <PersonCell
                    meta={
                      <span className="inline-flex items-center gap-1.5">
                        {row.medicalRecordNumber && <span className="ltr-value">{row.medicalRecordNumber}</span>}
                        <span>{row.phone ?? ''}</span>
                      </span>
                    }
                    name={tr(row.name)}
                    person={{ id: row.id, name: row.name }}
                    size={32}
                  />
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="font-caption text-[11px] text-on-surface-variant">
                      {row.lastVisitAt ? f.date(row.lastVisitAt, { day: '2-digit', month: 'short', year: 'numeric' }) : t('clinic.never')}
                    </span>
                    <Link
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-primary-container px-2.5 font-caption-bold text-[11px] text-on-primary"
                      to={`/clinic/patient/${row.id}`}
                    >
                      <span className="material-symbols-outlined text-[16px]">folder_open</span>
                      {t('clinic.openRecord')}
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      </div>
    </ClinicShell>
  );
}

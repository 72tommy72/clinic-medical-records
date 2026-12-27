import { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { useFormatters, useI18n } from '../../lib/i18n';
import { useClinical } from '../../lib/clinical-i18n';
import { AdminShell } from './AdminShell';
import { DoctorCreateDrawer } from './DoctorCreate';
import { dayMonthYear } from './dates';
import {
  EmptyState,
  ErrorState,
  GhostButton,
  PageHeader,
  PrimaryButton,
  PersonCell,
  SearchField,
  SectionCard,
  Select,
  SkeletonRows,
  StatStrip,
  StatusChip,
  TableWrap,
  Tag,
  TD,
  THead,
  TRow,
} from '../../components/console';
import type { Paginated } from '../../lib/types';
import { errorText } from '../../lib/errors';

type AdminDoctor = {
  id: string;
  name: string;
  specialization: string;
  email: string;
  /** Licence / medical registration number (MRN-EG-88219); null when the clinic has not recorded one. */
  licenseNumber: string | null;
  /** Medical Syndicate registration (EG-449102); printed on prescriptions. */
  syndicateNumber: string | null;
  phone: string | null;
  isBlocked: boolean;
  lastLoginAt: string | null;
  twoFactorEnabled: boolean;
};

type RescheduleSettings = {
  clinicDefault: string;
  doctors: { id: string; mode: string; effective: string }[];
};

/** The doctor directory: who is on, their contact, and the reschedule policy that applies. */
export default function Doctors() {
  const { t } = useI18n();
  const f = useFormatters();
  const { tr, doctor: doctorName } = useClinical();
  const [rows, setRows] = useState<AdminDoctor[] | null>(null);
  const [policies, setPolicies] = useState<Record<string, { mode: string; effective: string }>>({});
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [speciality, setSpeciality] = useState('');
  const [blocked, setBlocked] = useState<'all' | 'active' | 'blocked'>('all');
  const [branches, setBranches] = useState<{ id: string; name: string; address: string; active: boolean }[]>([]);
  const [creating, setCreating] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);

  const load = () => {
    setRows(null);
    setError(null);
    api
      .get<Paginated<AdminDoctor>>('/admin/doctors', { page: 1, limit: 100 })
      .then((res) => setRows(res.data))
      .catch((err) => {
        setError(errorText(t, err, t('adm.loadError')));
        setRows([]);
      });
    api
      .get<{ id: string; name: string; address: string; active: boolean }[]>('/branches')
      .then((res) => setBranches(res.filter((branch) => branch.active)))
      .catch(() => setBranches([]));
    api
      .get<RescheduleSettings>('/admin/reschedule-settings')
      .then((res) => {
        const map: Record<string, { mode: string; effective: string }> = {};
        for (const doctor of res.doctors) map[doctor.id] = { mode: doctor.mode, effective: doctor.effective };
        setPolicies(map);
      })
      .catch(() => setPolicies({}));
  };

  useEffect(load, [t]);

  const specialities = useMemo(() => {
    const set = new Set((rows ?? []).map((row) => row.specialization));
    return [...set].sort();
  }, [rows]);

  const visible = useMemo(() => {
    if (!rows) return null;
    const needle = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (speciality && row.specialization !== speciality) return false;
      if (blocked === 'active' && row.isBlocked) return false;
      if (blocked === 'blocked' && !row.isBlocked) return false;
      if (!needle) return true;
      return [row.name, row.specialization, row.email, row.phone ?? ''].join(' ').toLowerCase().includes(needle);
    });
  }, [rows, search, speciality, blocked]);

  const activeCount = rows ? rows.filter((row) => !row.isBlocked).length : '—';
  const blockedCount = rows ? rows.filter((row) => row.isBlocked).length : '—';
  const twoFactor = rows ? rows.filter((row) => row.twoFactorEnabled).length : '—';
  const filtersActive = Boolean(search || speciality || blocked !== 'all');

  return (
    <AdminShell>
      <PageHeader
        actions={
          <>
            <GhostButton href="/admin/settings/reschedule" icon="tune">
              {t('adm.doctorsPolicy')}
            </GhostButton>
            <PrimaryButton icon="person_add" onClick={() => setCreating(true)}>
              {t('adm.docNew.add')}
            </PrimaryButton>
          </>
        }
        count={rows ? t('adm.doctorCountLabel', { count: rows.length }) : undefined}
        overline={t('adm.overline.doctors')}
        subtitle={t('adm.doctorsSubtitle')}
        title={t('adm.doctorsTitle')}
      />

      <div className="space-y-4 px-4 py-4 lg:px-8 lg:py-6">
        {flash && (
          <div className="flex items-center gap-2 rounded-xl bg-primary-container/15 px-3 py-2">
            <span className="material-symbols-outlined text-[16px] text-primary">check_circle</span>
            <p className="font-caption text-caption text-on-surface">{flash}</p>
          </div>
        )}
        <StatStrip
          items={[
            { icon: 'stethoscope', label: t('adm.doctorsActive'), value: activeCount, hint: t('adm.doctorsPolicy') },
            { icon: 'block', label: t('adm.doctorsBlocked'), value: blockedCount, tone: 'red', hint: t('adm.blocked') },
            { icon: 'verified_user', label: t('adm.doctors2fa'), value: twoFactor, tone: 'blue', hint: t('adm.colTwoFactor') },
            { icon: 'category', label: t('adm.colSpecialty'), value: specialities.length, tone: 'violet', hint: specialities.map((item) => tr(item)).join(' · ') },
          ]}
        />

        <SectionCard
          flush
          icon="filter_list"
          subtitle={t('adm.filtersNote')}
          title={t('adm.filters')}
          trailing={
            filtersActive ? (
              <button
                className="inline-flex h-8 items-center gap-1 rounded-lg px-2 font-caption-bold text-[11px] text-primary hover:bg-surface-container-high"
                onClick={() => {
                  setSearch('');
                  setSpeciality('');
                  setBlocked('all');
                }}
                type="button"
              >
                <span className="material-symbols-outlined text-[15px]">filter_alt_off</span>
                {t('adm.clearFilters')}
              </button>
            ) : undefined
          }
        >
          <div className="flex flex-wrap items-center gap-2 border-b border-outline-variant/50 px-4 py-3">
            <SearchField className="min-w-[220px] flex-1" onChange={setSearch} placeholder={t('adm.searchDoctors')} value={search} />
            <Select ariaLabel={t('adm.colSpecialty')} onChange={setSpeciality} value={speciality}>
              <option value="">{t('adm.colSpecialty')}</option>
              {specialities.map((item) => (
                <option key={item} value={item}>
                  {tr(item)}
                </option>
              ))}
            </Select>
            <Select ariaLabel={t('adm.colStatus')} onChange={(value) => setBlocked(value as 'all' | 'active' | 'blocked')} value={blocked}>
              <option value="all">{t('adm.statusAll')}</option>
              <option value="active">{t('adm.active')}</option>
              <option value="blocked">{t('adm.blocked')}</option>
            </Select>
          </div>

          {!visible && !error && <SkeletonRows columns={5} />}
          {error && <ErrorState message={error} retry={load} retryLabel={t('adm.retry')} />}
          {visible && visible.length === 0 && !error && (
            <EmptyState body={t('adm.docEmptyBody')} icon="stethoscope" title={t('adm.docEmptyTitle')} />
          )}

          {visible && visible.length > 0 && (
            <div className="hidden md:block">
              <TableWrap minWidth={940}>
                <THead
                  columns={[
                    { key: 'practitioner', label: t('adm.colPractitioner') },
                    { key: 'specialty', label: t('adm.colSpecialty') },
                    { key: 'contact', label: t('adm.colContact') },
                    { key: 'status', label: t('adm.colStatus') },
                    { key: 'twofa', label: t('adm.colTwoFactor') },
                    { key: 'lastin', label: t('adm.colLastIn') },
                    { key: 'policy', label: t('adm.colPolicy') },
                  ]}
                />
                <tbody>
                  {visible.map((row) => (
                    <TRow key={row.id}>
                      <TD>
                        <PersonCell
                          meta={
                            row.licenseNumber || row.syndicateNumber ? (
                              <span className="block space-y-0.5">
                                {row.licenseNumber && (
                                  <span className="block ltr-value" dir="ltr">{row.licenseNumber}</span>
                                )}
                                {row.syndicateNumber && (
                                  <span className="block ltr-value" dir="ltr">
                                    {t('adm.docSyndicate')}: {row.syndicateNumber}
                                  </span>
                                )}
                              </span>
                            ) : undefined
                          }
                          name={doctorName(row.name)}
                          person={{ id: row.id, name: row.name }}
                        />
                      </TD>
                      <TD>
                        <Tag tone="teal">{tr(row.specialization)}</Tag>
                      </TD>
                      <TD>
                        <div className="space-y-0.5">
                          <p className="font-caption text-caption text-on-surface-variant" dir="ltr">
                            {row.email}
                          </p>
                          <p className="font-caption text-[11px] tabular-nums text-on-surface-variant" dir="ltr">
                            {row.phone ?? '—'}
                          </p>
                        </div>
                      </TD>
                      <TD>
                        <StatusChip tone={row.isBlocked ? 'red' : 'green'}>{row.isBlocked ? t('adm.blocked') : t('adm.active')}</StatusChip>
                      </TD>
                      <TD>
                        <span className={`inline-flex items-center gap-1 font-caption text-[11px] ${row.twoFactorEnabled ? 'text-primary-container' : 'text-on-surface-variant'}`}>
                          <span className="material-symbols-outlined text-[15px]">{row.twoFactorEnabled ? 'verified_user' : 'shield'}</span>
                          {row.twoFactorEnabled ? t('adm.on') : t('adm.off')}
                        </span>
                      </TD>
                      <TD>
                        <span className="font-caption text-[11px] tabular-nums text-on-surface-variant">
                          {row.lastLoginAt ? dayMonthYear(f, row.lastLoginAt) : t('adm.never')}
                        </span>
                      </TD>
                      <TD>
                        {policies[row.id] ? (
                          <Tag tone={policies[row.id].mode === 'inherit' ? 'slate' : 'violet'}>{t(`adm.mode.${policies[row.id].effective}.name` as never)}</Tag>
                        ) : (
                          <span className="text-on-surface-variant">—</span>
                        )}
                      </TD>
                    </TRow>
                  ))}
                </tbody>
              </TableWrap>
            </div>
          )}

          {visible && visible.length > 0 && (
            <div className="divide-y divide-outline-variant/40 md:hidden">
              {visible.map((row) => (
                <div className="px-4 py-3" key={row.id}>
                  <div className="flex items-start justify-between gap-2">
                    <PersonCell
                      meta={
                        row.licenseNumber || row.syndicateNumber ? (
                          <span className="ltr-value" dir="ltr">
                            {[row.licenseNumber, row.syndicateNumber].filter(Boolean).join(' · ')}
                          </span>
                        ) : (
                          <span className="ltr-value">{row.email}</span>
                        )
                      }
                      name={doctorName(row.name)}
                      person={{ id: row.id, name: row.name }}
                      size={32}
                    />
                    <StatusChip tone={row.isBlocked ? 'red' : 'green'}>{row.isBlocked ? t('adm.blocked') : t('adm.active')}</StatusChip>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <Tag tone="teal">{tr(row.specialization)}</Tag>
                    {row.phone && <Tag>{<span className="ltr-value">{row.phone}</span>}</Tag>}
                    {policies[row.id] && <Tag tone="violet">{t(`adm.mode.${policies[row.id].effective}.name` as never)}</Tag>}
                  </div>
                  <p className="mt-2 font-caption text-[11px] text-on-surface-variant">
                    {t('adm.colLastIn')}: {row.lastLoginAt ? dayMonthYear(f, row.lastLoginAt) : t('adm.never')}
                  </p>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      </div>

      {creating && (
        <DoctorCreateDrawer
          branches={branches}
          canStoreLicence={Boolean(rows?.some((row) => 'licenseNumber' in row && row.licenseNumber !== undefined))}
          canStoreSyndicate={Boolean(rows?.some((row) => 'syndicateNumber' in row && row.syndicateNumber !== undefined))}
          onClose={() => setCreating(false)}
          onCreated={(message) => {
            setCreating(false);
            setFlash(message);
            load();
          }}
          specialities={specialities}
        />
      )}
    </AdminShell>
  );
}

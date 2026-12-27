import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { useFormatters, useI18n } from '../../lib/i18n';
import { useClinical } from '../../lib/clinical-i18n';
import { AdminShell } from './AdminShell';
import { StaffInviteDrawer } from './StaffInvite';
import { dayMonthYear } from './dates';
import {
  EmptyState,
  ErrorState,
  PageHeader,
  PersonCell,
  PrimaryButton,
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

type StaffRole = 'receptionist' | 'lab' | 'admin' | 'doctor';
const ROLES: StaffRole[] = ['receptionist', 'lab', 'admin', 'doctor'];

type StaffMember = {
  id: string;
  name: string;
  email: string | null;
  role: string;
  phone: string | null;
  isBlocked: boolean;
  isConfirmed: boolean;
  twoFactorEnabled: boolean;
  lastLoginAt: string | null;
  branchId: string | null;
};

type Branch = { id: string; name: string };

/** Staff directory: every non-patient account, its role and the branch it works at. */
export default function Staff() {
  const { t } = useI18n();
  const f = useFormatters();
  const { tr } = useClinical();
  const [rows, setRows] = useState<StaffMember[] | null>(null);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [role, setRole] = useState<StaffRole | 'all'>('all');
  const [blocked, setBlocked] = useState<'all' | 'active' | 'blocked'>('all');
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [inviting, setInviting] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);

  useEffect(() => {
    api.get<Branch[]>('/branches').then((res) => setBranches(Array.isArray(res) ? res : [])).catch(() => setBranches([]));
  }, []);

  const load = useCallback(async () => {
    setError(null);
    setRows(null);
    try {
      const query: Record<string, string | number | boolean> = { page: 1, limit: 100 };
      if (role !== 'all') query.role = role;
      if (blocked !== 'all') query.blocked = blocked === 'blocked';
      if (search.trim()) query.search = search.trim();
      const res = await api.get<Paginated<StaffMember>>('/admin/users', query);
      // The users endpoint holds every account, patients included; this screen is staff only.
      const staff = res.data.filter((row) => row.role !== 'patient');
      setRows(staff);
      setTotal(staff.length);
    } catch (err) {
      setError(errorText(t, err, t('adm.loadError')));
      setRows([]);
    }
  }, [role, blocked, search, t]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    (async () => {
      try {
        const results = await Promise.all(
          ROLES.map((item) => api.get<Paginated<StaffMember>>('/admin/users', { role: item, limit: 1 })),
        );
        const next: Record<string, number> = {};
        ROLES.forEach((item, index) => {
          next[item] = results[index].meta.total;
        });
        setCounts(next);
      } catch {
        setCounts({});
      }
    })();
  }, []);

  const ROLE_LABEL: Record<string, string> = {
    receptionist: t('adm.role.receptionist'),
    lab: t('adm.role.lab'),
    admin: t('adm.role.admin'),
    doctor: t('adm.role.doctor'),
  };
  // Never let a raw key reach the screen: an unknown role shows a readable fallback.
  const roleLabel = (value: string) => ROLE_LABEL[value] ?? value.replace(/_/g, ' ');

  const branchName = (id: string | null) =>
    id ? tr(branches.find((branch) => branch.id === id)?.name) : t('adm.allBranchesShort');

  const filtersActive = Boolean(search || role !== 'all' || blocked !== 'all');

  const roleStats = useMemo(
    () =>
      ROLES.map((item, index) => ({
        icon: ['support_agent', 'biotech', 'shield_person', 'stethoscope'][index],
        label: roleLabel(item),
        value: counts[item] ?? '—',
        tone: (['blue', 'violet', 'teal', 'green'] as const)[index],
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [counts, t],
  );

  return (
    <AdminShell>
      <PageHeader
        actions={
          <PrimaryButton icon="person_add" onClick={() => setInviting(true)}>
            {t('adm.staffInvite.add')}
          </PrimaryButton>
        }
        count={t('adm.staffCountLabel', { count: total })}
        overline={t('adm.overline.staff')}
        subtitle={t('adm.staffSubtitle')}
        title={t('adm.staffTitle')}
      />

      <div className="space-y-4 px-4 py-4 lg:px-8 lg:py-6">
        {flash && (
          <div className="flex items-center gap-2 rounded-xl bg-primary-container/15 px-3 py-2">
            <span className="material-symbols-outlined text-[16px] text-primary">check_circle</span>
            <p className="font-caption text-caption text-on-surface">{flash}</p>
          </div>
        )}
        <StatStrip items={roleStats} />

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
                  setRole('all');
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
            <SearchField className="min-w-[220px] flex-1" onChange={setSearch} placeholder={t('adm.staffSearch')} value={search} />
            <Select ariaLabel={t('adm.colRole')} onChange={(value) => setRole(value as StaffRole | 'all')} value={role}>
              <option value="all">{t('adm.allRoles')}</option>
              {ROLES.map((item) => (
                <option key={item} value={item}>
                  {roleLabel(item)}
                </option>
              ))}
            </Select>
            <Select ariaLabel={t('adm.colStatus')} onChange={(value) => setBlocked(value as 'all' | 'active' | 'blocked')} value={blocked}>
              <option value="all">{t('adm.statusAll')}</option>
              <option value="active">{t('adm.active')}</option>
              <option value="blocked">{t('adm.blocked')}</option>
            </Select>
          </div>

          {!rows && !error && <SkeletonRows columns={5} />}
          {error && <ErrorState message={error} retry={() => void load()} retryLabel={t('adm.retry')} />}
          {rows && rows.length === 0 && !error && <EmptyState body={t('adm.staffEmptyBody')} icon="badge" title={t('adm.staffEmptyTitle')} />}

          {rows && rows.length > 0 && (
            <div className="hidden md:block">
              <TableWrap minWidth={940}>
                <THead
                  columns={[
                    { key: 'member', label: t('adm.colMember') },
                    { key: 'role', label: t('adm.colRole') },
                    { key: 'contact', label: t('adm.colContact') },
                    { key: 'branch', label: t('adm.colBranch') },
                    { key: 'status', label: t('adm.colStatus') },
                    { key: 'twofa', label: t('adm.colTwoFactor') },
                    { key: 'lastin', label: t('adm.colLastIn') },
                  ]}
                />
                <tbody>
                  {rows.map((row) => (
                    <TRow key={row.id}>
                      <TD>
                        <PersonCell
                          meta={row.email ? <span className="ltr-value">{row.email}</span> : t('adm.noPhone')}
                          name={tr(row.name)}
                          person={{ id: row.id, name: row.name }}
                        />
                      </TD>
                      <TD>
                        <Tag tone={row.role === 'admin' ? 'violet' : row.role === 'doctor' ? 'green' : row.role === 'lab' ? 'blue' : 'slate'}>
                          {roleLabel(row.role)}
                        </Tag>
                      </TD>
                      <TD>
                        <span className="font-caption text-caption text-on-surface-variant ltr-value">{row.phone ?? '—'}</span>
                      </TD>
                      <TD>
                        <span className="font-caption text-caption text-on-surface-variant">{branchName(row.branchId)}</span>
                      </TD>
                      <TD>
                        <StatusChip tone={row.isBlocked ? 'red' : row.isConfirmed ? 'green' : 'amber'}>
                          {row.isBlocked ? t('adm.blocked') : row.isConfirmed ? t('adm.active') : t('adm.pending')}
                        </StatusChip>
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
                  <div className="flex items-start justify-between gap-2">
                    <PersonCell name={tr(row.name)} person={{ id: row.id, name: row.name }} size={32} />
                    <StatusChip tone={row.isBlocked ? 'red' : row.isConfirmed ? 'green' : 'amber'}>
                      {row.isBlocked ? t('adm.blocked') : row.isConfirmed ? t('adm.active') : t('adm.pending')}
                    </StatusChip>
                  </div>
                  <p className="mt-1.5 font-caption text-[11px] text-on-surface ltr-value">
                    {row.email ?? '—'}
                    {row.phone ? <span className="text-on-surface-variant">{` · ${row.phone}`}</span> : null}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <Tag tone={row.role === 'admin' ? 'violet' : row.role === 'doctor' ? 'green' : row.role === 'lab' ? 'blue' : 'slate'}>
                      {roleLabel(row.role)}
                    </Tag>
                    <Tag>{branchName(row.branchId)}</Tag>
                    <Tag tone={row.twoFactorEnabled ? 'teal' : 'slate'}>
                      {row.twoFactorEnabled ? t('adm.on') : t('adm.off')} · {t('adm.colTwoFactor')}
                    </Tag>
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

      {inviting && (
        <StaffInviteDrawer
          branches={branches}
          onClose={() => setInviting(false)}
          onCreated={(message) => {
            setInviting(false);
            setFlash(message);
            void load();
          }}
        />
      )}
    </AdminShell>
  );
}

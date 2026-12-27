import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import type { Appointment, Paginated } from '../../lib/types';
import { useI18n } from '../../lib/i18n';
import { useClinical } from '../../lib/clinical-i18n';
import { AdminShell } from './AdminShell';
import { BranchEditDrawer, BranchStatusDialog } from './BranchActions';
import { EmptyState, ErrorState, GhostButton, PageHeader, PrimaryButton, SectionCard, SkeletonRows, StatStrip, StatusChip } from '../../components/console';
import { errorText } from '../../lib/errors';

type Branch = { id: string; name: string; address: string; phone: string | null; mapUrl: string | null; active: boolean };

/** The clinic's branches: where they are, how to reach them, and whether they take bookings. */
export default function Branches() {
  const { t } = useI18n();
  const { tr } = useClinical();
  const [rows, setRows] = useState<Branch[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Today's booking volume per branch, so a branch card says something about the work.
  const [today, setToday] = useState<Record<string, number>>({});
  const [week, setWeek] = useState<Record<string, number>>({});
  const [staff, setStaff] = useState<Record<string, number>>({});
  const [editing, setEditing] = useState<Branch | null>(null);
  const [statusFor, setStatusFor] = useState<Branch | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  const load = () => {
    setRows(null);
    setError(null);
    api
      .get<Branch[]>('/branches/all')
      .then((res) => {
        const list = Array.isArray(res) ? res : [];
        setRows(list);
        const start = new Date(`${new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date())}T00:00:00+02:00`);
        const end = new Date(start.getTime() + 86_400_000);
        const weekStart = new Date(start.getTime() - 6 * 86_400_000);
        void Promise.all(
          list.map((branch) =>
            api
              .get<Paginated<Appointment>>('/appointments', { from: start.toISOString(), to: end.toISOString(), branchId: branch.id, limit: 1 })
              .then((page) => [branch.id, page.meta.total] as const)
              .catch(() => [branch.id, 0] as const),
          ),
        ).then((pairs) => setToday(Object.fromEntries(pairs)));
        void Promise.all(
          list.map((branch) =>
            api
              .get<Paginated<Appointment>>('/appointments', { from: weekStart.toISOString(), to: end.toISOString(), branchId: branch.id, limit: 1 })
              .then((page) => [branch.id, page.meta.total] as const)
              .catch(() => [branch.id, 0] as const),
          ),
        ).then((pairs) => setWeek(Object.fromEntries(pairs)));
        void api
          .get<Paginated<{ role: string; branchId: string | null }>>('/admin/users', { limit: 100 })
          .then((res) => {
            const counts: Record<string, number> = {};
            for (const row of res.data) {
              if (row.role === 'patient' || !row.branchId) continue;
              counts[row.branchId] = (counts[row.branchId] ?? 0) + 1;
            }
            setStaff(counts);
          })
          .catch(() => setStaff({}));
      })
      .catch((err) => {
        setError(errorText(t, err, t('adm.loadError')));
        setRows([]);
      });
  };

  useEffect(load, [t]);

  const active = rows ? rows.filter((row) => row.active).length : '—';
  const inactive = rows ? rows.filter((row) => !row.active).length : '—';

  return (
    <AdminShell>
      <PageHeader
        count={rows ? t('adm.branchCountLabel', { count: rows.length }) : undefined}
        overline={t('adm.overline.branches')}
        subtitle={t('adm.branchesSubtitle')}
        title={t('adm.branchesTitle')}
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
            { icon: 'apartment', label: t('adm.branchesTotal'), value: rows ? rows.length : '—', hint: t('adm.overline.branches') },
            { icon: 'check_circle', label: t('adm.branchesActive'), value: active, tone: 'green', hint: t('adm.active') },
            { icon: 'pause_circle', label: t('adm.branchesInactive'), value: inactive, tone: 'slate', hint: t('adm.inactive') },
            { icon: 'place', label: t('adm.stat.rooms'), value: rows ? rows.filter((row) => row.address).length : '—', tone: 'blue' },
          ]}
        />

        {!rows && !error && (
          <SectionCard flush>
            <SkeletonRows columns={3} rows={4} />
          </SectionCard>
        )}
        {error && (
          <SectionCard flush>
            <ErrorState message={error} retry={load} retryLabel={t('adm.retry')} />
          </SectionCard>
        )}
        {rows && rows.length === 0 && !error && (
          <SectionCard flush>
            <EmptyState body={t('adm.branchEmptyBody')} icon="apartment" title={t('adm.branchEmptyTitle')} />
          </SectionCard>
        )}

        {rows && rows.length > 0 && (
          <div className={`grid grid-cols-1 gap-4 md:grid-cols-2 ${rows.length > 2 ? 'xl:grid-cols-3' : ''}`}>
            {rows.map((branch) => (
              <section
                className={`flex flex-col overflow-hidden rounded-2xl border shadow-[0_1px_2px_rgba(19,27,46,0.05)] ${
                  branch.active ? 'border-outline-variant/50 bg-surface-container-lowest' : 'border-dashed border-outline-variant/70 bg-surface-container-low/60'
                }`}
                key={branch.id}
              >
                <div className="flex items-start justify-between gap-2 border-b border-outline-variant/50 px-4 py-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-secondary-container/60 text-primary-container">
                      <span className="material-symbols-outlined text-[20px]">apartment</span>
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-title-md text-[15px] leading-5 font-semibold text-on-surface">{tr(branch.name)}</p>
                      <p className="truncate font-caption text-[11px] text-on-surface-variant">
                        {branch.active ? t('adm.active') : t('adm.inactive')}
                      </p>
                    </div>
                  </div>
                  <StatusChip tone={branch.active ? 'green' : 'slate'}>{branch.active ? t('adm.active') : t('adm.inactive')}</StatusChip>
                </div>
                <div className="flex flex-1 flex-col gap-2.5 px-4 py-3">
                  <p className="flex items-start gap-2 font-caption text-caption text-on-surface">
                    <span className="material-symbols-outlined mt-0.5 text-[16px] text-on-surface-variant">place</span>
                    <span>{tr(branch.address) || '—'}</span>
                  </p>
                  <p className="flex items-center gap-2 font-caption text-caption text-on-surface">
                    <span className="material-symbols-outlined text-[16px] text-on-surface-variant">call</span>
                    {branch.phone ? <span className="ltr-value">{branch.phone}</span> : <span className="text-on-surface-variant">—</span>}
                  </p>
                  <div className="mt-1 grid grid-cols-3 gap-2 rounded-xl bg-surface-container-low px-2.5 py-2">
                    <div>
                      <p className="font-caption-bold text-[10px] uppercase tracking-[0.08em] text-on-surface-variant">{t('adm.stat.todayShort')}</p>
                      <p className="font-title-md text-[15px] font-semibold tabular-nums text-on-surface">{today[branch.id] ?? '—'}</p>
                    </div>
                    <div>
                      <p className="font-caption-bold text-[10px] uppercase tracking-[0.08em] text-on-surface-variant">{t('adm.stat.weekShort')}</p>
                      <p className="font-title-md text-[15px] font-semibold tabular-nums text-on-surface">{week[branch.id] ?? '—'}</p>
                    </div>
                    <div>
                      <p className="font-caption-bold text-[10px] uppercase tracking-[0.08em] text-on-surface-variant">{t('adm.stat.staff')}</p>
                      <p className="font-title-md text-[15px] font-semibold tabular-nums text-on-surface">{staff[branch.id] ?? 0}</p>
                    </div>
                  </div>
                  <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-1">
                    {branch.mapUrl ? (
                      <a
                        className="inline-flex items-center gap-1 font-caption-bold text-[11px] text-primary hover:underline"
                        href={branch.mapUrl}
                        rel="noreferrer noopener"
                        target="_blank"
                      >
                        <span className="material-symbols-outlined text-[15px]">map</span>
                        {t('adm.openMap')}
                      </a>
                    ) : (
                      <span />
                    )}
                    <div className="flex items-center gap-1.5">
                      <GhostButton icon="edit" onClick={() => setEditing(branch)}>
                        {t('adm.branchAct.edit')}
                      </GhostButton>
                      {branch.active ? (
                        <GhostButton icon="lock" onClick={() => setStatusFor(branch)}>
                          {t('adm.branchAct.close')}
                        </GhostButton>
                      ) : (
                        <PrimaryButton icon="lock_open" onClick={() => setStatusFor(branch)}>
                          {t('adm.branchAct.reopen')}
                        </PrimaryButton>
                      )}
                    </div>
                  </div>
                </div>
              </section>
            ))}
          </div>
        )}
      </div>

      {editing && (
        <BranchEditDrawer
          branch={editing}
          onClose={() => setEditing(null)}
          onSaved={(message) => {
            setEditing(null);
            setFlash(message);
            load();
          }}
        />
      )}
      {statusFor && (
        <BranchStatusDialog
          branch={statusFor}
          onClose={() => setStatusFor(null)}
          onDone={(message) => {
            setStatusFor(null);
            setFlash(message);
            load();
          }}
        />
      )}
    </AdminShell>
  );
}

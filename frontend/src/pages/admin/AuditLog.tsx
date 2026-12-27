import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { useFormatters, useI18n } from '../../lib/i18n';
import { useClinical } from '../../lib/clinical-i18n';
import { AdminShell } from './AdminShell';
import { AuditEntryPanel, type AuditEntryRow } from './AuditEntry';
import { entityLabel, entityPluralLabel } from './labels';
import { dayMonthYearTime } from './dates';
import {
  EmptyState,
  ErrorState,
  FilterChips,
  GhostButton,
  PageHeader,
  Pagination,
  PersonCell,
  SearchField,
  SectionCard,
  SkeletonRows,
  StatStrip,
  StatusChip,
  TableWrap,
  TD,
  THead,
  TRow,
  type Tone,
} from '../../components/console';
import type { Paginated } from '../../lib/types';
import { errorText } from '../../lib/errors';

type AuditRow = AuditEntryRow;

const ENTITIES = ['appointment', 'invoice', 'patient', 'user', 'medical_visit', 'prescription', 'result'];

const ACTION_TONE: Record<string, Tone> = {
  create: 'green',
  update: 'blue',
  read: 'slate',
  list: 'slate',
  delete: 'red',
  restore: 'violet',
  purge: 'red',
  download: 'slate',
  print: 'slate',
  cancel: 'amber',
  complete: 'green',
  no_show: 'amber',
  block: 'red',
  unblock: 'teal',
  check_in: 'teal',
  export: 'slate',
  payment: 'green',
  refund: 'violet',
  void: 'red',
  claim: 'violet',
  checkout: 'teal',
  result: 'blue',
};

/** Who did what, to which record, and when. */
export default function AuditLog() {
  const { t } = useI18n();
  const f = useFormatters();
  const { tr } = useClinical();
  const [rows, setRows] = useState<AuditRow[] | null>(null);
  const [meta, setMeta] = useState<{ total: number; totalPages: number } | null>(null);
  const [entity, setEntity] = useState('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<AuditRow | null>(null);

  const load = useCallback(async () => {
    setError(null);
    setRows(null);
    try {
      const query: Record<string, string | number> = { page, limit: 10 };
      if (entity !== 'all') query.entity = entity;
      const res = await api.get<Paginated<AuditRow>>('/admin/audit-logs', query);
      setRows(res.data);
      setMeta({ total: res.meta.total, totalPages: res.meta.totalPages });
    } catch (err) {
      setError(errorText(t, err, t('adm.loadError')));
      setRows([]);
    }
  }, [entity, page, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const ACTION_LABEL: Record<string, string> = {
    read: t('adm.act.read'), list: t('adm.act.list'), create: t('adm.act.create'),
    update: t('adm.act.update'), delete: t('adm.act.delete'), restore: t('adm.act.restore'),
    purge: t('adm.act.purge'), download: t('adm.act.download'), print: t('adm.act.print'),
    cancel: t('adm.act.cancel'), complete: t('adm.act.complete'), no_show: t('adm.act.no_show'),
    block: t('adm.act.block'), unblock: t('adm.act.unblock'), check_in: t('adm.act.check_in'),
    export: t('adm.act.export'), payment: t('adm.act.payment'), refund: t('adm.act.refund'),
    void: t('adm.act.void'), claim: t('adm.act.claim'), checkout: t('adm.act.checkout'),
    result: t('adm.act.result'),
  };
  // An action this build does not know still reads as words, never as a code.
  const actionLabel = (value: string) => ACTION_LABEL[value] ?? value.replace(/_/g, ' ');

  const ROLE_LABEL: Record<string, string> = {
    patient: t('adm.role.patient'),
    doctor: t('adm.role.doctor'),
    receptionist: t('adm.role.receptionist'),
    lab: t('adm.role.lab'),
    admin: t('adm.role.admin'),
  };
  const roleLabel = (value: string) => ROLE_LABEL[value] ?? value.replace(/_/g, ' ');

  const visible = useMemo(() => {
    if (!rows) return null;
    const needle = search.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter((row) =>
      [row.actorName ?? '', row.action, row.entity, row.patientName ?? '', row.ip ?? ''].join(' ').toLowerCase().includes(needle),
    );
  }, [rows, search]);

  const writes = rows ? rows.filter((row) => !['read', 'list'].includes(row.action)).length : '—';

  return (
    <AdminShell>
      <PageHeader
        actions={
          <GhostButton icon="download" href="/api/v1/admin/audit-logs/export.csv">
            {t('adm.exportCsv')}
          </GhostButton>
        }
        count={meta ? t('adm.eventCountLabel', { count: meta.total }) : undefined}
        overline={t('adm.overline.audit')}
        subtitle={t('adm.auditSubtitle')}
        title={t('adm.auditTitle')}
      />

      <div className="space-y-4 px-4 py-4 lg:px-8 lg:py-6">
        <StatStrip
          items={[
            { icon: 'history_edu', label: t('adm.stat.events'), value: meta?.total ?? '—', hint: t('adm.auditTitle') },
            { icon: 'edit_note', label: t('adm.stat.writes'), value: writes, tone: 'blue', hint: t('adm.stat.onThisPage') },
            { icon: 'person', label: t('adm.stat.actors'), value: rows ? new Set(rows.map((row) => row.actorName)).size : '—', tone: 'violet', hint: t('adm.stat.onThisPage') },
            { icon: 'category', label: t('adm.stat.entities'), value: rows ? new Set(rows.map((row) => row.entity)).size : '—', tone: 'slate', hint: t('adm.stat.onThisPage') },
          ]}
        />

        <SectionCard flush icon="filter_list" subtitle={t('adm.filtersNote')} title={t('adm.filters')}>
          <div className="flex flex-wrap items-center gap-2 border-b border-outline-variant/50 px-4 py-3">
            <SearchField className="min-w-[220px] flex-1" onChange={setSearch} placeholder={t('adm.colActor')} value={search} />
          </div>
          <div className="border-b border-outline-variant/50 px-4 py-2.5">
            <FilterChips
              onChange={(value) => {
                setEntity(value);
                setPage(1);
              }}
              options={[
                { value: 'all', label: t('adm.statusAll') },
                ...ENTITIES.map((item) => ({ value: item, label: entityLabel(t, item) })),
              ]}
              value={entity}
            />
          </div>

          {!visible && !error && <SkeletonRows columns={5} />}
          {error && <ErrorState message={error} retry={() => void load()} retryLabel={t('adm.retry')} />}
          {visible && visible.length === 0 && !error && <EmptyState body={t('adm.auditEmptyBody')} icon="history_edu" title={t('adm.auditEmptyTitle')} />}

          {visible && visible.length > 0 && (
            <div className="hidden md:block">
              <TableWrap minWidth={1000}>
                <THead
                  columns={[
                    { key: 'when', label: t('adm.colWhen') },
                    { key: 'actor', label: t('adm.colActor') },
                    { key: 'action', label: t('adm.colAction') },
                    { key: 'entity', label: t('adm.colEntity') },
                    { key: 'patient', label: t('adm.colPatient') },
                    { key: 'ip', label: t('adm.colIp'), align: 'end' },
                  ]}
                />
                <tbody>
                  {visible.map((row) => (
                    <TRow key={row.id} onClick={() => setSelected(row)}>
                      <TD>
                        <p className="whitespace-nowrap font-caption text-[11px] tabular-nums text-on-surface-variant">{dayMonthYearTime(f, row.at)}</p>
                      </TD>
                      <TD>
                        <PersonCell
                          meta={<span className="font-caption text-[11px]">{roleLabel(row.actorRole)}</span>}
                          name={tr(row.actorName) ?? '—'}
                          person={{ name: row.actorName ?? '—' }}
                          size={30}
                        />
                      </TD>
                      <TD>
                        <StatusChip tone={ACTION_TONE[row.action] ?? 'slate'}>{actionLabel(row.action)}</StatusChip>
                      </TD>
                      <TD>
                        <span className="font-caption text-caption text-on-surface">
                          {row.entityId ? entityLabel(t, row.entity) : entityPluralLabel(t, row.entity)}
                        </span>
                      </TD>
                      <TD>
                        <span className="font-caption text-caption text-on-surface">{row.patientName ? tr(row.patientName) : '—'}</span>
                      </TD>
                      <TD align="end">
                        <span className="font-caption text-[11px] tabular-nums text-on-surface-variant ltr-value">{row.ip ?? '—'}</span>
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
                <button className="block w-full px-4 py-3 text-start" key={row.id} onClick={() => setSelected(row)} type="button">
                  <div className="flex items-start justify-between gap-2">
                    <PersonCell
                      meta={<span className="font-caption text-[11px]">{roleLabel(row.actorRole)}</span>}
                      name={tr(row.actorName) ?? '—'}
                      person={{ name: row.actorName ?? '—' }}
                      size={28}
                    />
                    <StatusChip tone={ACTION_TONE[row.action] ?? 'slate'}>{actionLabel(row.action)}</StatusChip>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 font-caption text-[11px] text-on-surface-variant">
                    <span className="tabular-nums">{dayMonthYearTime(f, row.at)}</span>
                    <span>{row.entityId ? entityLabel(t, row.entity) : entityPluralLabel(t, row.entity)}</span>
                    {row.patientName && <span className="text-on-surface">{tr(row.patientName)}</span>}
                  </div>
                </button>
              ))}
            </div>
          )}

          {meta && meta.total > 0 && (
            <Pagination
              onPage={setPage}
              page={page}
              summary={t('adm.showing', { from: (page - 1) * 10 + 1, to: Math.min(page * 10, meta.total), total: meta.total })}
              totalPages={Math.max(1, meta.totalPages)}
            />
          )}
        </SectionCard>
      </div>

      {selected && (
        <AuditEntryPanel
          actionLabel={actionLabel}
          entry={selected}
          onClose={() => setSelected(null)}
          roleLabel={roleLabel}
        />
      )}
    </AdminShell>
  );
}

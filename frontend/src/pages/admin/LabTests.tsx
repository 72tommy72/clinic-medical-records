import { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { AdminShell } from './AdminShell';
import { LabTestCreateDrawer } from './LabTestCreate';
import {
  EmptyState,
  ErrorState,
  FilterChips,
  PageHeader,
  PrimaryButton,
  SearchField,
  SectionCard,
  SkeletonRows,
  StatStrip,
  StatusChip,
  TableWrap,
  Tag,
  TD,
  THead,
  TRow,
} from '../../components/console';
import { errorText } from '../../lib/errors';

type LabTest = {
  id: string;
  name: string;
  code: string | null;
  type: string;
  unit: string | null;
  referenceLow: number | null;
  referenceHigh: number | null;
  referenceText: string | null;
  criticalLow: number | null;
  criticalHigh: number | null;
  active: boolean;
};

/** The test catalogue doctors order from. */
export default function LabTests() {
  const { t } = useI18n();
  const [rows, setRows] = useState<LabTest[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [type, setType] = useState<string>('all');
  const [creating, setCreating] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [priceItems, setPriceItems] = useState<{ id: string; name: string; price: number }[]>([]);

  const load = () => {
    setRows(null);
    setError(null);
    api
      .get<LabTest[]>('/diagnostics/tests')
      .then((res) => setRows(Array.isArray(res) ? res : []))
      .catch((err) => {
        setError(errorText(t, err, t('adm.loadError')));
        setRows([]);
      });
  };

  useEffect(load, [t]);

  useEffect(() => {
    api
      .get<{ id: string; name: string; price: number }[] | { data: { id: string; name: string; price: number }[] }>('/billing/services')
      .then((res) => setPriceItems(Array.isArray(res) ? res : (res.data ?? [])))
      .catch(() => setPriceItems([]));
  }, []);

  const types = useMemo(() => [...new Set((rows ?? []).map((row) => row.type))], [rows]);

  const filtered = useMemo(() => {
    if (!rows) return null;
    const needle = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (type !== 'all' && row.type !== type) return false;
      if (!needle) return true;
      return row.name.toLowerCase().includes(needle) || (row.code ?? '').toLowerCase().includes(needle);
    });
  }, [rows, search, type]);

  const range = (row: LabTest) => {
    if (row.referenceText) return row.referenceText;
    if (row.referenceLow !== null && row.referenceHigh !== null) return `${row.referenceLow} – ${row.referenceHigh}`;
    if (row.referenceLow !== null) return `≥ ${row.referenceLow}`;
    if (row.referenceHigh !== null) return `≤ ${row.referenceHigh}`;
    return '—';
  };

  const critical = rows ? rows.filter((row) => row.criticalLow !== null || row.criticalHigh !== null).length : '—';
  const activeCount = rows ? rows.filter((row) => row.active).length : '—';

  return (
    <AdminShell>
      <PageHeader
        actions={
          <PrimaryButton icon="add" onClick={() => setCreating(true)}>
            {t('adm.testNew.add')}
          </PrimaryButton>
        }
        count={rows ? t('adm.testCountLabel', { count: rows.length }) : undefined}
        overline={t('adm.overline.labTests')}
        subtitle={t('adm.labSubtitle')}
        title={t('adm.labTitle')}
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
            { icon: 'biotech', label: t('adm.stat.tests'), value: rows ? rows.length : '—', hint: t('adm.labAll') },
            { icon: 'check_circle', label: t('adm.labActive'), value: activeCount, tone: 'green' },
            { icon: 'rule', label: t('adm.stat.critical'), value: critical, tone: 'amber', hint: t('adm.testNew.colCritical') },
            { icon: 'category', label: t('adm.stat.categories'), value: types.length, tone: 'violet', hint: types.map((item) => t(`adm.testType.${item}` as never)).join(' · ') },
          ]}
        />

        <SectionCard
          flush
          icon="filter_list"
          subtitle={t('adm.filtersNote')}
          title={t('adm.filters')}
        >
          <div className="flex flex-wrap items-center gap-2 border-b border-outline-variant/50 px-4 py-3">
            <SearchField className="min-w-[240px] flex-1" onChange={setSearch} placeholder={t('adm.labSearch')} value={search} />
          </div>
          <div className="flex flex-wrap items-center gap-2 border-b border-outline-variant/50 px-4 py-2.5">
            <FilterChips
              onChange={setType}
              options={[
                { value: 'all', label: t('adm.labAll'), count: rows?.length },
                ...types.map((item) => ({ value: item, label: t(`adm.testType.${item}` as never), count: rows?.filter((row) => row.type === item).length })),
              ]}
              value={type}
            />
          </div>

          {!filtered && !error && <SkeletonRows columns={5} />}
          {error && <ErrorState message={error} retry={load} retryLabel={t('adm.retry')} />}
          {filtered && filtered.length === 0 && !error && <EmptyState body={t('adm.labEmptyBody')} icon="biotech" title={t('adm.labEmptyTitle')} />}

          {filtered && filtered.length > 0 && (
            <div className="hidden md:block">
              <TableWrap minWidth={820}>
                <THead
                  columns={[
                    { key: 'test', label: t('adm.colTest') },
                    { key: 'code', label: t('adm.colCode') },
                    { key: 'type', label: t('adm.colType') },
                    { key: 'unit', label: t('adm.colUnit') },
                    { key: 'range', label: t('adm.colRange') },
                    { key: 'critical', label: t('adm.testNew.colCritical') },
                    { key: 'status', label: t('adm.colStatus') },
                  ]}
                />
                <tbody>
                  {filtered.map((row) => (
                    <TRow key={row.id}>
                      <TD>
                        <p className="font-body-md text-body-md font-semibold text-on-surface"><span className="ltr-value">{row.name}</span></p>
                      </TD>
                      <TD>
                        <span className="font-caption text-[11px] tabular-nums text-on-surface-variant ltr-value">{row.code ?? '—'}</span>
                      </TD>
                      <TD>
                        <Tag tone={row.type === 'lab' ? 'teal' : 'violet'}>{t(`adm.testType.${row.type}` as never)}</Tag>
                      </TD>
                      <TD>
                        <span className="font-caption text-caption text-on-surface-variant ltr-value">{row.unit ?? '—'}</span>
                      </TD>
                      <TD>
                        <span className="font-caption text-caption tabular-nums text-on-surface ltr-value">{range(row)}</span>
                      </TD>
                      <TD>
                        {row.criticalLow !== null || row.criticalHigh !== null ? (
                          <span className="inline-flex items-center gap-1 font-caption text-[11px] tabular-nums text-error ltr-value">
                            <span className="material-symbols-outlined text-[14px]">priority_high</span>
                            {row.criticalLow !== null && row.criticalHigh !== null
                              ? `${row.criticalLow} \u2013 ${row.criticalHigh}`
                              : row.criticalHigh !== null
                                ? `< ${row.criticalHigh}`
                                : `> ${row.criticalLow}`}
                          </span>
                        ) : (
                          <span className="text-on-surface-variant">—</span>
                        )}
                      </TD>
                      <TD>
                        <StatusChip tone={row.active ? 'green' : 'slate'}>{row.active ? t('adm.active') : t('adm.inactive')}</StatusChip>
                      </TD>
                    </TRow>
                  ))}
                </tbody>
              </TableWrap>
            </div>
          )}

          {filtered && filtered.length > 0 && (
            <div className="divide-y divide-outline-variant/40 md:hidden">
              {filtered.map((row) => (
                <div className="px-4 py-3" key={row.id}>
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-body-md text-body-md font-semibold text-on-surface"><span className="ltr-value">{row.name}</span></p>
                    <StatusChip tone={row.active ? 'green' : 'slate'}>{row.active ? t('adm.active') : t('adm.inactive')}</StatusChip>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <Tag tone={row.type === 'lab' ? 'teal' : 'violet'}>{t(`adm.testType.${row.type}` as never)}</Tag>
                    {row.code && <Tag>{<span className="ltr-value">{row.code}</span>}</Tag>}
                  </div>
                  <p className="mt-2 font-caption text-[11px] text-on-surface-variant">
                    {t('adm.colRange')}: <span className="text-on-surface ltr-value">{range(row)}</span>
                    {row.unit ? <span className="ltr-value">{` ${row.unit}`}</span> : null}
                  </p>
                  {(row.criticalLow !== null || row.criticalHigh !== null) && (
                    <p className="mt-1 font-caption text-[11px] text-error">
                      {t('adm.testNew.colCritical')}:{' '}
                      <span className="tabular-nums ltr-value">
                        {row.criticalLow !== null && row.criticalHigh !== null
                          ? `${row.criticalLow} \u2013 ${row.criticalHigh}`
                          : row.criticalHigh !== null
                            ? `< ${row.criticalHigh}`
                            : `> ${row.criticalLow}`}
                      </span>
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      </div>

      {creating && (
        <LabTestCreateDrawer
          onClose={() => setCreating(false)}
          onCreated={(message) => {
            setCreating(false);
            setFlash(message);
            load();
          }}
          priceItems={priceItems}
        />
      )}
    </AdminShell>
  );
}

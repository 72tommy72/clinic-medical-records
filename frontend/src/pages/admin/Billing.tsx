import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, downloadFile, openPrintPage } from '../../lib/api';
import { useFormatters, useI18n } from '../../lib/i18n';
import { useClinical } from '../../lib/clinical-i18n';
import { AdminShell } from './AdminShell';
import { dayMonthYear } from './dates';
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

type Invoice = {
  id: string;
  number: string;
  patient: { id: string; name: string };
  doctor: { id: string; name: string } | null;
  status: string;
  issuedAt: string;
  total: number;
  patientShare: number;
  insurerShare: number;
  currency?: string;
};

const STATUSES = ['unpaid', 'partially_paid', 'awaiting_insurer', 'paid', 'refunded', 'void'];

const STATUS_TONE: Record<string, Tone> = {
  unpaid: 'amber',
  partially_paid: 'blue',
  awaiting_insurer: 'violet',
  paid: 'green',
  refunded: 'slate',
  void: 'red',
};

/** Invoices: what the clinic billed, what was collected, and what is still open. */
export default function Billing() {
  const { t } = useI18n();
  const f = useFormatters();
  const { tr, doctor: doctorName } = useClinical();
  const [rows, setRows] = useState<Invoice[] | null>(null);
  const [meta, setMeta] = useState<{ total: number; totalPages: number } | null>(null);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(false);
  const [printing, setPrinting] = useState<string | null>(null);
  const [printNote, setPrintNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    setRows(null);
    try {
      const query: Record<string, string | number> = { page, limit: 10 };
      if (status !== 'all') query.status = status;
      const res = await api.get<Paginated<Invoice>>('/billing/invoices', query);
      setRows(res.data);
      setMeta({ total: res.meta.total, totalPages: res.meta.totalPages });
    } catch (err) {
      setError(errorText(t, err, t('adm.loadError')));
      setRows([]);
    }
  }, [page, status, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const INVOICE_STATUS: Record<string, string> = {
    unpaid: t('adm.inv.unpaid'),
    partially_paid: t('adm.inv.partially_paid'),
    awaiting_insurer: t('adm.inv.awaiting_insurer'),
    paid: t('adm.inv.paid'),
    refunded: t('adm.inv.refunded'),
    void: t('adm.inv.void'),
  };
  // A status the build does not know still reads as words, never as a raw value.
  const label = (value: string) => INVOICE_STATUS[value] ?? value.replace(/_/g, ' ');

  const visible = useMemo(() => {
    if (!rows) return null;
    const needle = search.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter((row) => [row.number, row.patient.name, row.doctor?.name ?? ''].join(' ').toLowerCase().includes(needle));
  }, [rows, search]);

  const billed = rows ? rows.reduce((sum, row) => sum + row.total, 0) : 0;
  const outstanding = rows ? rows.reduce((sum, row) => sum + Math.max(0, row.patientShare), 0) : 0;
  const paid = rows ? rows.reduce((sum, row) => sum + Math.max(0, row.total - row.patientShare), 0) : 0;
  const refunded = rows ? rows.filter((row) => row.status === 'refunded').length : 0;

  // The export route needs the session token, so the file is fetched and saved as a blob.
  const exportCsv = async () => {
    setExporting(true);
    setExportError(false);
    try {
      const query: Record<string, string> = {};
      if (status !== 'all') query.status = status;
      await downloadFile('/billing/invoices/export.csv', query, 'invoices.csv');
    } catch {
      setExportError(true);
    } finally {
      setExporting(false);
    }
  };

  /** The printable invoice/receipt, rendered by the API and opened in its own tab. */
  const printInvoice = async (row: Invoice) => {
    setPrinting(row.id);
    setPrintNote(null);
    try {
      if (!(await openPrintPage(`/billing/invoices/${row.id}/print`))) setPrintNote(t('adm.printBlocked'));
    } catch {
      setPrintNote(t('adm.printFailed'));
    } finally {
      setPrinting(null);
    }
  };

  return (
    <AdminShell>
      <PageHeader
        actions={
          <GhostButton icon="download" onClick={() => void exportCsv()}>
            {exporting ? t('adm.dash.exporting') : t('adm.exportCsv')}
          </GhostButton>
        }
        count={meta ? t('adm.invoiceCountLabel', { count: meta.total }) : undefined}
        overline={t('adm.overline.billing')}
        subtitle={t('adm.billingSubtitle')}
        title={t('adm.billingTitle')}
      >
        {exportError && <p className="mt-2 font-caption text-[11px] text-error">{t('adm.dash.exportError')}</p>}
      </PageHeader>

      <div className="space-y-4 px-4 py-4 lg:px-8 lg:py-6">
        <StatStrip
          items={[
            { icon: 'receipt_long', label: t('adm.stat.invoices'), value: meta?.total ?? '—', hint: t('adm.invoicesShown') },
            { icon: 'payments', label: t('adm.stat.collected'), value: f.money(paid, 'EGP'), tone: 'green', hint: t('adm.patientSharePage') },
            { icon: 'pending_actions', label: t('adm.stat.outstanding'), value: f.money(outstanding, 'EGP'), tone: 'amber', hint: f.money(billed, 'EGP') },
            { icon: 'undo', label: t('adm.stat.refunded'), value: refunded, tone: 'slate' },
          ]}
        />

        <SectionCard flush icon="filter_list" subtitle={t('adm.billingNoteBody')} title={t('adm.billingNote')}>
          <div className="flex flex-wrap items-center gap-2 border-b border-outline-variant/50 px-4 py-3">
            <SearchField className="min-w-[220px] flex-1" onChange={setSearch} placeholder={t('adm.colInvoice')} value={search} />
          </div>
          <div className="border-b border-outline-variant/50 px-4 py-2.5">
            <FilterChips
              onChange={(value) => {
                setStatus(value);
                setPage(1);
              }}
              options={[
                { value: 'all', label: t('adm.statusAll') },
                ...STATUSES.map((item) => ({ value: item, label: label(item) })),
              ]}
              value={status}
            />
          </div>

          {printNote && <p className="px-4 pt-3 font-caption text-[11px] text-error">{printNote}</p>}
          {!visible && !error && <SkeletonRows columns={5} />}
          {error && <ErrorState message={error} retry={() => void load()} retryLabel={t('adm.retry')} />}
          {visible && visible.length === 0 && !error && <EmptyState body={t('adm.billEmptyBody')} icon="receipt_long" title={t('adm.billEmptyTitle')} />}

          {visible && visible.length > 0 && (
            <div className="hidden md:block">
              <TableWrap minWidth={940}>
                <THead
                  columns={[
                    { key: 'invoice', label: t('adm.colInvoice') },
                    { key: 'patient', label: t('adm.colPatient') },
                    { key: 'doctor', label: t('adm.colDoctor') },
                    { key: 'issued', label: t('adm.colIssued') },
                    { key: 'total', label: t('adm.colTotal'), align: 'end' },
                    { key: 'share', label: t('adm.colShare'), align: 'end' },
                    { key: 'status', label: t('adm.colStatus') },
                  ]}
                />
                <tbody>
                  {visible.map((row) => (
                    <TRow key={row.id}>
                      <TD>
                        <div className="flex items-center gap-1.5">
                          <p className="font-body-md text-body-md font-semibold tabular-nums text-on-surface">
                            <span className="ltr-value">{row.number}</span>
                          </p>
                          <button
                            aria-label={t('adm.printInvoice')}
                            className="size-7 shrink-0 rounded-lg text-on-surface-variant hover:bg-surface-container flex items-center justify-center disabled:opacity-50"
                            disabled={printing === row.id}
                            onClick={() => void printInvoice(row)}
                            title={t('adm.printInvoice')}
                            type="button"
                          >
                            <span className="material-symbols-outlined text-[17px]">print</span>
                          </button>
                        </div>
                      </TD>
                      <TD>
                        <PersonCell name={tr(row.patient.name)} person={{ id: row.patient.id, name: row.patient.name }} />
                      </TD>
                      <TD>
                        <span className="font-caption text-caption text-on-surface-variant">{row.doctor ? doctorName(row.doctor.name) : '—'}</span>
                      </TD>
                      <TD>
                        <span className="font-caption text-[11px] tabular-nums text-on-surface-variant">{dayMonthYear(f, row.issuedAt)}</span>
                      </TD>
                      <TD align="end">
                        <span className="font-body-md text-body-md font-semibold tabular-nums text-on-surface ltr-value">{f.money(row.total, 'EGP')}</span>
                      </TD>
                      <TD align="end">
                        <span className="font-caption text-caption tabular-nums text-on-surface-variant ltr-value">{f.money(row.patientShare, 'EGP')}</span>
                      </TD>
                      <TD>
                        <StatusChip tone={STATUS_TONE[row.status] ?? 'slate'}>{label(row.status)}</StatusChip>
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
                    <div className="min-w-0">
                      <p className="flex items-center gap-1.5 font-body-md text-body-md font-semibold tabular-nums text-on-surface">
                        <span className="ltr-value">{row.number}</span>
                        <button
                          aria-label={t('adm.printInvoice')}
                          className="size-7 shrink-0 rounded-lg text-on-surface-variant hover:bg-surface-container flex items-center justify-center"
                          disabled={printing === row.id}
                          onClick={() => void printInvoice(row)}
                          type="button"
                        >
                          <span className="material-symbols-outlined text-[17px]">print</span>
                        </button>
                      </p>
                      <p className="font-caption text-[11px] text-on-surface-variant">{dayMonthYear(f, row.issuedAt)}</p>
                    </div>
                    <StatusChip tone={STATUS_TONE[row.status] ?? 'slate'}>{label(row.status)}</StatusChip>
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <PersonCell name={tr(row.patient.name)} person={{ id: row.patient.id, name: row.patient.name }} size={28} />
                    <div className="text-end">
                      <p className="font-body-md text-body-md font-semibold tabular-nums text-on-surface"><span className="ltr-value">{f.money(row.total, 'EGP')}</span></p>
                      <p className="font-caption text-[11px] text-on-surface-variant"><span className="ltr-value">{f.money(row.patientShare, 'EGP')}</span></p>
                    </div>
                  </div>
                  <p className="mt-1.5 font-caption text-[11px] text-on-surface-variant">{row.doctor ? doctorName(row.doctor.name) : '—'}</p>
                </div>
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
    </AdminShell>
  );
}

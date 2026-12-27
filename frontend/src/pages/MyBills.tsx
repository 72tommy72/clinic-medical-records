import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BottomNav } from '../components/BottomNav';
import { ErrorNote, AppShell, Spinner } from '../components/ui';
import { api, openPrintPage } from '../lib/api';
import { useClinical } from '../lib/clinical-i18n';
import { useFormatters, useI18n } from '../lib/i18n';
import { useSession } from '../lib/session';
import type { Invoice, Paginated } from '../lib/types';

type BillKey =
  | 'bills.status.paid'
  | 'bills.status.partially_paid'
  | 'bills.status.void'
  | 'bills.status.refunded'
  | 'bills.status.unpaid'
  | 'bills.status.awaiting_insurer';

/** One attempt to pay an invoice on the gateway, as the API reports it. */
type PaymentAttempt = {
  id: string;
  invoiceId: string;
  amount: number;
  currency: string;
  status: 'pending' | 'succeeded' | 'failed' | 'needs_review' | 'expired' | 'resolved';
  createdAt: string;
};

function attemptLabel(status: PaymentAttempt['status']) {
  switch (status) {
    case 'succeeded':
      return 'bills.attempt.succeeded' as const;
    case 'failed':
      return 'bills.attempt.failed' as const;
    case 'needs_review':
      return 'bills.attempt.needs_review' as const;
    case 'expired':
      return 'bills.attempt.expired' as const;
    case 'resolved':
      return 'bills.attempt.resolved' as const;
    default:
      return 'bills.attempt.pending' as const;
  }
}

/** How a payment was made, in the page's language (the API sends the stored value). */
const METHOD_KEY: Record<string, 'bills.method.cash' | 'bills.method.card' | 'bills.method.wallet' | 'bills.method.bank_transfer' | 'bills.method.online'> = {
  cash: 'bills.method.cash',
  card: 'bills.method.card',
  wallet: 'bills.method.wallet',
  bank_transfer: 'bills.method.bank_transfer',
  online: 'bills.method.online',
};

function statusPill(invoice: Invoice, t: (key: BillKey) => string) {
  switch (invoice.status) {
    case 'paid':
      return { label: t('bills.status.paid'), icon: 'check_circle', tone: 'bg-secondary-container/40 text-primary-container' };
    case 'partially_paid':
      return { label: t('bills.status.partially_paid'), icon: 'hourglass_top', tone: 'bg-tertiary-fixed text-on-tertiary-fixed' };
    case 'void':
      return { label: t('bills.status.void'), icon: 'block', tone: 'bg-surface-container-high text-on-surface-variant' };
    case 'refunded':
      return { label: t('bills.status.refunded'), icon: 'replay', tone: 'bg-surface-container-high text-on-surface-variant' };
    case 'awaiting_insurer':
      return { label: t('bills.status.awaiting_insurer'), icon: 'shield', tone: 'bg-tertiary-fixed text-on-tertiary-fixed' };
    default:
      return { label: t('bills.status.unpaid'), icon: 'schedule', tone: 'bg-error-container text-on-error-container' };
  }
}

export default function MyBills() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const fmt = useFormatters();
  const { tr, doctor } = useClinical();
  const { clinic } = useSession();
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  // The invoice being prepared for printing, and what to say when it cannot be.
  const [printing, setPrinting] = useState<string | null>(null);
  const [printNote, setPrintNote] = useState<string | null>(null);
  // The gateway attempts of each invoice the patient opened, by invoice id.
  const [attempts, setAttempts] = useState<Record<string, PaymentAttempt[]>>({});
  // Payment now happens on its own screen, so the list only links to it.
  const paying: string | null = null;
  const payError: string | null = null;

  useEffect(() => {
    let cancelled = false;
    api
      .get<Paginated<Invoice>>('/billing/invoices', { limit: 100 })
      .then((res) => !cancelled && setInvoices(res.data))
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : t('bills.loadFailed')))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, []);

  // Every online payment attempt on the invoice being opened: each one opens the
  // payment result screen, which is where a patient sees the outcome (and retries).
  useEffect(() => {
    if (!openId || attempts[openId]) return;
    let cancelled = false;
    api
      .get<PaymentAttempt[]>(`/billing/invoices/${openId}/online-payments`)
      .then((rows) => !cancelled && setAttempts((prev) => ({ ...prev, [openId]: rows })))
      .catch(() => {
        // Nothing to add: the breakdown still lists the payments on the invoice.
      });
    return () => {
      cancelled = true;
    };
  }, [openId, attempts]);

  const outstanding = useMemo(
    () => invoices.filter((invoice) => invoice.balance > 0).reduce((sum, invoice) => sum + invoice.balance, 0),
    [invoices],
  );
  const outstandingCount = invoices.filter((invoice) => invoice.balance > 0).length;
  // What the patient still owes is the balance on the rows; an invoice waiting on the
  // insurer owes the patient nothing yet, but it is not settled either, so the banner
  // names it instead of telling them everything is paid.
  const awaitingInsurer = invoices.filter((invoice) => invoice.status === 'awaiting_insurer').length;
  const currency = invoices[0]?.currency ?? clinic?.currency ?? 'EGP';
  // Amounts read in the page's own language: a currency code in the middle of Arabic is not Arabic.
  const amount = (minorUnits: number, cur: string) => fmt.number(minorUnits / 100, { style: 'currency', currency: cur });

  function payOnline(invoice: Invoice) {
    navigate(`/bills/${invoice.id}/pay`);
  }

  /** The printable invoice/receipt the API renders, opened in its own tab. */
  async function printInvoice(invoice: Invoice) {
    setPrinting(invoice.id);
    setPrintNote(null);
    try {
      if (!(await openPrintPage(`/billing/invoices/${invoice.id}/print`))) {
        setPrintNote(t('bills.printBlocked'));
      }
    } catch {
      setPrintNote(t('bills.printFailed'));
    } finally {
      setPrinting(null);
    }
  }

  return (
    <AppShell>
      <header className="sticky top-0 z-50 pt-safe bg-surface/80 backdrop-blur-xl shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
        <div className="h-16 px-margin flex items-center justify-between lg:h-20 lg:px-8 xl:px-10">
          <div className="flex items-center gap-space-sm">
            <div className="w-9 h-9 rounded-lg overflow-hidden bg-secondary-fixed flex items-center justify-center">
              <img alt="MedRecords logo" className="w-full h-full object-cover" src="/images/medrecords-logo.svg" />
            </div>
            <h1 className="font-title-md text-title-md text-on-surface tracking-tight truncate">{t('bills.title')}</h1>
          </div>
          <div className="flex items-center gap-space-xs">
            <Link
              aria-label="Notifications"
              className="w-11 h-11 flex items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-container transition-colors"
              to="/account/notifications"
            >
              <span className="material-symbols-outlined text-[22px]">notifications</span>
            </Link>
            <Link className="w-8 h-8 rounded-full bg-primary flex items-center justify-center" to="/account">
              <span className="material-symbols-outlined text-on-primary text-[18px]">person</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="flex flex-col relative w-full pb-28 bg-surface min-h-screen px-margin lg:grid lg:grid-cols-12 lg:content-start lg:items-start lg:gap-6 lg:px-8 lg:pb-12 xl:px-10">
        <div className="pt-space-sm lg:col-span-12">
          <p className="font-caption text-caption text-on-surface-variant">{t('bills.subtitle')}</p>
        </div>

        {error && (
          <div className="pt-space-md lg:col-span-12">
            <ErrorNote message={error} />
          </div>
        )}
        {loading && (
          <div className="lg:col-span-12">
            <Spinner label={t('bills.loading')} />
          </div>
        )}

        {!loading && (
          <>
            <section className="pt-space-md lg:col-span-12">
              {outstanding > 0 ? (
                <div className="rounded-xl p-space-md bg-tertiary-fixed/60 text-on-tertiary-fixed">
                  <div className="flex items-start gap-3">
                    <span className="material-symbols-outlined text-[22px] mt-0.5">warning</span>
                    <div className="flex-1">
                      <p className="font-caption-bold text-caption-bold">{t('bills.outstanding')}</p>
                      <p className="font-title-md text-title-md font-semibold">{amount(outstanding, currency)}</p>
                      <p className="font-caption text-caption">
                        {outstandingCount === 1
                          ? t('bills.awaitingShareOne')
                          : t('bills.awaitingShare', { count: outstandingCount })}
                      </p>
                    </div>
                  </div>
                  {clinic?.onlinePayments ? (
                    <button
                      className="mt-space-sm w-full h-10 rounded-lg bg-primary-container text-on-primary font-label-md text-label-md flex items-center justify-center gap-2"
                      onClick={() => {
                        const first = invoices.find((invoice) => invoice.balance > 0);
                        if (first) payOnline(first);
                      }}
                      type="button"
                    >
                      <span className="material-symbols-outlined text-[18px]">account_balance_wallet</span>
                      {t('bills.payOnlineAmount', { amount: amount(outstanding, currency) })}
                    </button>
                  ) : (
                    <p className="mt-space-sm font-caption text-caption">
                      {t('bills.onlineDisabled')}
                    </p>
                  )}
                </div>
              ) : awaitingInsurer > 0 ? (
                <div className="rounded-xl p-space-md bg-tertiary-fixed/50 text-on-tertiary-fixed flex items-center gap-3">
                  <span className="material-symbols-outlined text-[22px]">shield</span>
                  <div>
                    <p className="font-caption-bold text-caption-bold">{t('bills.nothingOutstanding')}</p>
                    <p className="font-caption text-caption">
                      {awaitingInsurer === 1
                        ? t('bills.awaitingInsurerOne')
                        : t('bills.awaitingInsurer', { count: awaitingInsurer })}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl p-space-md bg-secondary-container/30 text-primary-container flex items-center gap-3">
                  <span className="material-symbols-outlined text-[22px]">verified</span>
                  <div>
                    <p className="font-caption-bold text-caption-bold">{t('bills.nothingOutstanding')}</p>
                    <p className="font-caption text-caption">{t('bills.allSettled')}</p>
                  </div>
                </div>
              )}
            </section>

            <div className="flex items-center justify-between pt-space-md pb-space-sm lg:col-span-12 lg:pt-0">
              <h2 className="font-body-lg text-body-lg font-semibold text-on-surface">{t('bills.recent')}</h2>
              <span className="px-2 py-0.5 rounded-full bg-surface-container-high text-on-surface-variant font-caption-bold text-[11px]">
                {t('bills.total', { count: invoices.length })}
              </span>
            </div>

            {invoices.length === 0 && (
              <div className="rounded-xl bg-surface-container-lowest p-space-md text-center lg:col-span-12">
                <p className="font-caption text-caption text-on-surface-variant">{t('bills.empty')}</p>
              </div>
            )}

            <div className="flex flex-col space-y-space-sm lg:col-span-12 lg:grid lg:grid-cols-2 lg:items-start lg:gap-4 lg:space-y-0 2xl:grid-cols-3">
              {invoices.map((invoice) => {
                const pill = statusPill(invoice, t);
                const open = openId === invoice.id;
                // The percentage is derived from the amounts, so a row can never show a
                // rate that disagrees with the money beside it.
                const insurerAmount = invoice.total - invoice.patientShare;
                const insurerPercent =
                  invoice.total > 0 ? Math.round((insurerAmount / invoice.total) * 100) : null;
                const patientDue = Math.max(0, invoice.patientShare - invoice.amountPaid);
                return (
                  <div
                    className="rounded-xl bg-surface-container-lowest shadow-[0_1px_6px_rgba(15,23,42,0.03)] p-space-md"
                    key={invoice.id}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-body-md text-body-md font-semibold text-on-surface">{invoice.number}</p>
                        <p className="font-caption text-caption text-on-surface-variant">
                          {/* Date and time as separate pieces in DOM order: a localized
                              date inside one left-to-right run moves its day digit. */}
                          <span>
                            <span>{fmt.date(invoice.issuedAt, { day: '2-digit', month: 'short', year: 'numeric' })}</span>
                            <span aria-hidden>{' · '}</span>
                            <span className="ltr-value">{fmt.time(invoice.issuedAt)}</span>
                          </span>
                        </p>
                      </div>
                      <span className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-caption-bold text-[11px] ${pill.tone}`}>
                        <span className="material-symbols-outlined text-[13px]">{pill.icon}</span>
                        {pill.label}
                      </span>
                    </div>

                    {invoice.doctor && (
                      <div className="flex items-center gap-1.5 mt-1 text-on-surface-variant">
                        <span className="material-symbols-outlined text-[15px]">stethoscope</span>
                        <span className="font-caption text-caption truncate">
                          {doctor(invoice.doctor.name)} · {tr(invoice.doctor.specialization)}
                        </span>
                      </div>
                    )}

                    <div className="mt-space-sm rounded-lg bg-surface-container-low/70 divide-y divide-outline-variant/40">
                      <div className="flex items-center justify-between px-3 py-2">
                        <span className="font-caption text-caption text-on-surface-variant">{t('bills.visitTotal')}</span>
                        <span className="font-body-md text-body-md text-on-surface">{amount(invoice.total, invoice.currency)}</span>
                      </div>
                      {invoice.coverage && (
                        <div className="flex items-center justify-between px-3 py-2">
                          <span className="flex items-center gap-1 font-caption text-caption text-on-surface-variant">
                            <span className="material-symbols-outlined text-[14px]">security</span>
                            {tr(invoice.coverage.insurerName)}
                            {insurerPercent !== null ? ` (${insurerPercent}%)` : ''}
                          </span>
                          <span className="font-body-md text-body-md text-primary-container">
                            −{amount(invoice.total - invoice.patientShare, invoice.currency)}
                          </span>
                        </div>
                      )}
                      {invoice.tax > 0 && (
                        <div className="flex items-center justify-between px-3 py-2">
                          <span className="font-caption text-caption text-on-surface-variant">
                            VAT {invoice.taxRate}%
                          </span>
                          <span className="font-body-md text-body-md text-on-surface">{amount(invoice.tax, invoice.currency)}</span>
                        </div>
                      )}
                      <div className="flex items-center justify-between px-3 py-2">
                        <span className="font-caption text-caption text-on-surface-variant">{t('bills.patientShare')}</span>
                        <span className="font-body-md text-body-md text-on-surface">
                          {amount(invoice.patientShare, invoice.currency)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between px-3 py-2">
                        <span className="font-caption-bold text-caption-bold text-on-surface">
                          {patientDue > 0 ? t('bills.balanceDue') : t('bills.paidAmount')}
                        </span>
                        <span
                          className={`font-body-md text-body-md font-semibold ${
                            patientDue > 0 ? 'text-error' : 'text-primary-container'
                          }`}
                        >
                          {amount(patientDue > 0 ? patientDue : invoice.amountPaid, invoice.currency)}
                        </span>
                      </div>
                    </div>

                    {invoice.balance > 0 && clinic?.onlinePayments && (
                      <button
                        className="mt-space-sm w-full h-10 rounded-lg bg-primary-container text-on-primary font-label-md text-label-md flex items-center justify-center gap-2 disabled:opacity-60"
                        disabled={paying === invoice.id}
                        onClick={() => payOnline(invoice)}
                        type="button"
                      >
                        <span className="material-symbols-outlined text-[18px]">payments</span>
                        {paying === invoice.id
                        ? t('bills.openingCheckout')
                        : t('bills.payOnline', { amount: fmt.money(invoice.balance, invoice.currency) })}
                      </button>
                    )}

                    <button
                      className="mt-space-sm w-full h-10 rounded-lg bg-surface-container-high text-on-surface font-caption-bold text-caption-bold flex items-center justify-between px-3"
                      onClick={() => setOpenId(open ? null : invoice.id)}
                      type="button"
                    >
                      <span>{t('bills.viewBreakdown')}</span>
                      <span className="material-symbols-outlined text-[18px]">{open ? 'expand_less' : 'expand_more'}</span>
                    </button>

                    <button
                      className="mt-space-sm w-full h-10 rounded-lg border border-outline-variant text-on-surface font-caption-bold text-caption-bold flex items-center justify-center gap-2 disabled:opacity-60"
                      disabled={printing === invoice.id}
                      onClick={() => void printInvoice(invoice)}
                      type="button"
                    >
                      <span className="material-symbols-outlined text-[18px]">print</span>
                      {t('bills.print')}
                    </button>

                    {open && (
                      <div className="mt-space-sm rounded-lg bg-surface-container-low/70 p-3 space-y-2">
                        {invoice.lines.map((line, index) => (
                          <div className="flex items-start justify-between gap-2" key={`${invoice.id}-${index}`}>
                            <div className="min-w-0">
                              <p className="font-caption text-caption text-on-surface">{line.description}</p>
                              <p className="font-caption text-[11px] text-on-surface-variant">
                                {line.quantity} × {amount(line.unitPrice, invoice.currency)}
                              </p>
                            </div>
                            <span className="font-caption text-caption text-on-surface shrink-0">
                              {amount(line.total, invoice.currency)}
                            </span>
                          </div>
                        ))}
                        <div className="flex items-center justify-between pt-2 border-t border-outline-variant/40">
                          <span className="font-caption-bold text-caption-bold text-on-surface">{t('bills.yourShare')}</span>
                          <span className="font-caption-bold text-caption-bold text-on-surface">
                            {amount(invoice.patientShare, invoice.currency)}
                          </span>
                        </div>
                        <div>
                          <p className="font-caption text-caption text-on-surface-variant">{t('bills.paymentHistory')}</p>
                          {invoice.payments.length === 0 ? (
                            <p className="font-caption text-caption text-on-surface">{t('bills.noPayments')}</p>
                          ) : (
                            invoice.payments.map((payment) => (
                              <div className="flex items-center justify-between" key={payment.id}>
                                <span className="font-caption text-caption text-on-surface">
                                  {payment.kind === 'refund' ? t('bills.refund') : t('bills.payment')} ·{' '}
                                  {t(METHOD_KEY[payment.method] ?? 'bills.method.cash')}
                                  {payment.payer === 'insurer' ? ` (${t('bills.insurerPayer')})` : ''}
                                </span>
                                <span className="font-caption text-caption text-on-surface inline-flex items-center gap-1">
                                  <span className="ltr-value">{amount(payment.amount, invoice.currency)}</span>
                                  <span aria-hidden>·</span>
                                  <span>{fmt.date(payment.at, { day: '2-digit', month: 'short', year: 'numeric' })}</span>
                                </span>
                              </div>
                            ))
                          )}
                        </div>
                        {(attempts[invoice.id]?.length ?? 0) > 0 && (
                          <div>
                            <p className="font-caption text-caption text-on-surface-variant">
                              {t('bills.onlineAttempts')}
                            </p>
                            {attempts[invoice.id].map((attempt) => (
                              <Link
                                className="flex items-start justify-between gap-2 py-1.5"
                                key={attempt.id}
                                to={`/payments/result?paymentId=${attempt.id}`}
                              >
                                <span className="min-w-0">
                                  <span className="block font-caption text-caption text-on-surface">
                                    {t(attemptLabel(attempt.status))}
                                  </span>
                                  <span className="block font-caption text-[11px] text-on-surface-variant">
                                    <span className="ltr-value">{amount(attempt.amount, attempt.currency)}</span>
                                    <span aria-hidden>{' · '}</span>
                                    <span>{fmt.date(attempt.createdAt, { day: '2-digit', month: 'short' })}</span>
                                  </span>
                                </span>
                                <span className="shrink-0 inline-flex items-center gap-0.5 font-caption text-caption text-primary-container">
                                  {t('bills.viewPayment')}
                                  <span className="material-symbols-outlined text-[14px] flip-rtl">chevron_right</span>
                                </span>
                              </Link>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {payError && (
              <div className="pt-space-sm lg:col-span-12">
                <ErrorNote message={payError} />
              </div>
            )}
            {printNote && (
              <div className="pt-space-sm lg:col-span-12">
                <ErrorNote message={printNote} />
              </div>
            )}

            <div className="mt-space-md flex items-start gap-2 rounded-xl bg-surface-container-low p-space-md lg:col-span-12">
              <span className="material-symbols-outlined text-primary text-[18px] mt-0.5">lock</span>
              <p className="font-caption text-caption text-on-surface-variant">
                {clinic?.onlinePayments
                  ? t('bills.gatewayNote')
                  : t('bills.frontDesk')}
              </p>
            </div>
          </>
        )}
      </main>
      <BottomNav />
    </AppShell>
  );
}

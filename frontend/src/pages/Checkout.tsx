import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { BottomNav } from '../components/BottomNav';
import { ErrorNote, AppShell, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { useFormatters, useI18n } from '../lib/i18n';
import { useSession } from '../lib/session';
import type { Invoice, Paginated } from '../lib/types';

type CheckoutResponse = { paymentId: string; checkoutUrl: string; amount: number; currency: string; expiresAt: string };

/**
 * Checkout for one invoice. The card details are entered on the payment provider's
 * own page: this screen shows what is being paid and hands the browser over, then the
 * provider returns it to /payments/result.
 */
export default function Checkout() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { clinic } = useSession();
  const { t } = useI18n();
  const f = useFormatters();
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [payError, setPayError] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .get<Paginated<Invoice>>('/billing/invoices', { limit: 50 })
      .then((res) => {
        if (cancelled) return;
        setInvoice(res.data.find((row) => row.id === id) ?? null);
      })
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : t('checkout.loadError')))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [id, t]);

  const enabled = clinic?.onlinePayments ?? false;
  const currency = invoice?.currency ?? clinic?.currency ?? 'EGP';

  async function pay() {
    if (!invoice) return;
    setPaying(true);
    setPayError(null);
    try {
      const res = await api.post<CheckoutResponse>(`/billing/invoices/${invoice.id}/checkout`);
      if (res.checkoutUrl) window.location.assign(res.checkoutUrl);
      else setPayError(t('checkout.linkMissing'));
    } catch (err) {
      setPayError(err instanceof Error ? err.message : t('checkout.payFailed'));
    } finally {
      setPaying(false);
    }
  }

  return (
    <AppShell>
      <header className="sticky top-0 z-50 pt-safe bg-surface/80 backdrop-blur-xl shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
        <div className="h-16 px-margin flex items-center gap-2 lg:h-20 lg:px-8 xl:px-10">
          <button
            aria-label={t('common.back')}
            className="w-11 h-11 -ms-3 flex items-center justify-center rounded-full text-on-surface"
            onClick={() => navigate(-1)}
            type="button"
          >
            <span className="material-symbols-outlined text-[22px] flip-rtl">arrow_back</span>
          </button>
          <h1 className="font-title-md text-title-md text-on-surface truncate">{t('checkout.title')}</h1>
        </div>
      </header>

      <main className="flex flex-col relative w-full pb-28 bg-surface min-h-screen px-margin lg:px-8 lg:pb-12 xl:px-10">
        {loading && <Spinner label={t('checkout.loading')} />}
        {error && <ErrorNote message={error} />}
        {!loading && !invoice && !error && (
          <div className="rounded-xl bg-surface-container-lowest p-space-md mt-space-md">
            <p className="font-body-md text-body-md text-on-surface">{t('checkout.notFound')}</p>
          </div>
        )}

        {invoice && (
          <div className="flex w-full flex-col gap-space-md pb-6 pt-space-sm lg:grid lg:grid-cols-12 lg:items-start lg:gap-6">
            <div className="rounded-xl bg-surface-container-lowest shadow-[0_2px_12px_rgba(15,23,42,0.04)] p-space-md space-y-space-sm lg:col-span-5 lg:col-start-8 lg:row-start-1">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-caption text-caption text-on-surface-variant">{t('checkout.invoice')}</p>
                  <p className="font-title-md text-title-md text-on-surface">
                    <span className="ltr-value">{invoice.number}</span>
                  </p>
                </div>
                <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-secondary-container/50 font-caption-bold text-caption-bold text-primary-container text-[11px]">
                  <span className="material-symbols-outlined text-[13px]">lock</span>
                  {t('checkout.secure')}
                </span>
              </div>

              <div className="pt-space-xs">
                <p className="font-caption text-caption text-on-surface-variant">{t('checkout.amountDue')}</p>
                <p className="font-title-lg text-[32px] leading-tight font-semibold text-on-surface ltr-value">
                  {f.money(invoice.balance, currency)}
                </p>
              </div>

              <div className="rounded-lg bg-surface-container-low/70 p-space-sm space-y-1">
                <div className="flex items-center justify-between font-caption text-caption text-on-surface-variant">
                  <span>{t('checkout.patientShare')}</span>
                  <span className="ltr-value">{f.money(invoice.patientShare, currency)}</span>
                </div>
                {invoice.coverage && invoice.insurerShare > 0 && (
                  <div className="flex items-center justify-between font-caption text-caption text-on-surface-variant">
                    <span>{t('checkout.insurerShare', { name: invoice.coverage.insurerName })}</span>
                    <span className="ltr-value">{f.money(invoice.insurerShare, currency)}</span>
                  </div>
                )}
                {invoice.amountPaid > 0 && (
                  <div className="flex items-center justify-between font-caption text-caption text-on-surface-variant">
                    <span>{t('checkout.alreadyPaid')}</span>
                    <span className="ltr-value">{f.money(invoice.amountPaid, currency)}</span>
                  </div>
                )}
              </div>
            </div>

            <div className="rounded-xl bg-surface-container-lowest shadow-[0_1px_6px_rgba(15,23,42,0.03)] p-space-md space-y-space-sm lg:col-span-7">
              <h2 className="font-body-md text-body-md font-semibold text-on-surface">{t('checkout.methodTitle')}</h2>
              <div className="flex items-start gap-3 rounded-lg bg-surface-container-low/70 p-space-sm">
                <span className="material-symbols-outlined text-primary text-[20px]">credit_card</span>
                <div className="min-w-0">
                  <p className="font-body-md text-body-md text-on-surface">{t('checkout.cardTitle')}</p>
                  <p className="font-caption text-caption text-on-surface-variant">{t('checkout.cardNote')}</p>
                </div>
              </div>
              <p className="font-caption text-caption text-on-surface-variant">{t('checkout.handoffNote')}</p>
            </div>

            {!enabled && (
              <div className="flex items-start gap-2 rounded-xl bg-surface-container-low p-space-md lg:col-span-7">
                <span className="material-symbols-outlined text-tertiary text-[18px] mt-0.5">info</span>
                <p className="font-caption text-caption text-on-surface-variant">{t('checkout.notEnabled')}</p>
              </div>
            )}

            {payError && (
              <div className="lg:col-span-7">
                <ErrorNote message={payError} />
              </div>
            )}

            <button
              className="h-12 rounded-lg lg:col-span-7 bg-primary-container text-on-primary font-label-md text-label-md font-semibold flex items-center justify-center gap-2 shadow-sm disabled:opacity-60"
              disabled={paying || !enabled || invoice.balance <= 0}
              onClick={pay}
              type="button"
            >
              <span className="material-symbols-outlined text-[18px]">payments</span>
              {paying
                ? t('checkout.opening')
                : t('checkout.payNow', { amount: f.money(invoice.balance, currency) })}
            </button>

            <Link
              className="h-11 rounded-lg lg:col-span-7 bg-surface-container-high text-on-surface font-label-md text-label-md flex items-center justify-center gap-2"
              to="/bills"
            >
              <span className="material-symbols-outlined text-[18px]">receipt_long</span>
              {t('checkout.backToBills')}
            </Link>

            <p className="text-center font-caption text-caption text-on-surface-variant/70 lg:col-span-7">
              {t('checkout.footer', { clinic: clinic?.name ?? t('acct.clinic') })}
            </p>
          </div>
        )}
      </main>
      <BottomNav />
    </AppShell>
  );
}

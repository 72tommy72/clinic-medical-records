import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BottomNav } from '../components/BottomNav';
import { ErrorNote, AppShell, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { useFormatters, useI18n } from '../lib/i18n';

type OnlinePayment = {
  id: string;
  invoiceId: string;
  amount: number;
  currency: string;
  status: 'pending' | 'succeeded' | 'failed' | 'needs_review' | 'expired';
  provider: string;
  transactionId: string | null;
  createdAt: string;
  completedAt: string | null;
  expiresAt: string;
};

/**
 * Where the payment provider sends the patient back. The provider's callback is what
 * decides the outcome, so this screen asks the API for the payment's state and waits
 * while it is still pending.
 */
export default function PaymentResult() {
  const [params] = useSearchParams();
  const paymentId = params.get('paymentId') ?? '';
  const { t } = useI18n();
  const f = useFormatters();
  const [payment, setPayment] = useState<OnlinePayment | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempts, setAttempts] = useState(0);

  useEffect(() => {
    if (!paymentId) {
      setLoading(false);
      setError(t('pay.noReference'));
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const load = async () => {
      try {
        const res = await api.get<OnlinePayment>(`/billing/online-payments/${paymentId}`);
        if (cancelled) return;
        setPayment(res);
        setLoading(false);
        const settled = res.status !== 'pending';
        if (!settled && attempts < 10) {
          timer = setTimeout(() => setAttempts((n) => n + 1), 3000);
        }
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : t('pay.loadError'));
        setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [paymentId, attempts, t]);

  const status = payment?.status ?? 'pending';
  const tone =
    status === 'succeeded'
      ? { icon: 'check_circle', wrap: 'bg-secondary-container/60 text-primary-container' }
      : status === 'failed'
        ? { icon: 'error', wrap: 'bg-error-container text-on-error-container' }
        : status === 'needs_review'
          ? { icon: 'fact_check', wrap: 'bg-tertiary-fixed text-on-tertiary-fixed' }
          : { icon: 'schedule', wrap: 'bg-surface-container-high text-on-surface-variant' };

  const headline =
    status === 'succeeded'
      ? t('pay.succeeded')
      : status === 'failed'
        ? t('pay.failed')
        : status === 'needs_review'
          ? t('pay.needsReview')
          : status === 'expired'
            ? t('pay.expired')
            : t('pay.pending');

  const body =
    status === 'succeeded'
      ? t('pay.succeededBody')
      : status === 'failed'
        ? t('pay.failedBody')
        : status === 'needs_review'
          ? t('pay.needsReviewBody')
          : status === 'expired'
            ? t('pay.expiredBody')
            : t('pay.pendingBody');

  return (
    <AppShell>
      <header className="sticky top-0 z-50 pt-safe bg-surface/80 backdrop-blur-xl shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
        <div className="h-16 px-margin flex items-center gap-2 lg:h-20 lg:px-8 xl:px-10">
          <Link
            aria-label={t('common.back')}
            className="w-11 h-11 -ms-3 flex items-center justify-center rounded-full text-on-surface"
            to="/bills"
          >
            <span className="material-symbols-outlined text-[22px] flip-rtl">arrow_back</span>
          </Link>
          <h1 className="font-title-md text-title-md text-on-surface truncate">{t('pay.title')}</h1>
        </div>
      </header>

      <main className="flex flex-col relative w-full pb-28 bg-surface min-h-screen px-margin lg:px-8 lg:pb-12 xl:px-10">
        {loading && (
          <div className="lg:col-span-12">
            <Spinner label={t('pay.checking')} />
          </div>
        )}
        {error && (
          <div className="pt-space-md lg:col-span-12">
            <ErrorNote message={error} />
          </div>
        )}

        {!loading && payment && (
          <div className="flex w-full flex-col gap-space-md pb-6 pt-space-sm lg:grid lg:grid-cols-12 lg:items-start lg:gap-6">
            <div className="rounded-xl bg-surface-container-lowest shadow-[0_2px_12px_rgba(15,23,42,0.04)] p-space-md space-y-space-sm text-center lg:col-span-5 lg:row-start-1">
              <span
                className={`inline-flex w-14 h-14 rounded-full items-center justify-center ${tone.wrap}`}
              >
                <span className="material-symbols-outlined text-[28px]">{tone.icon}</span>
              </span>
              <h2 className="font-title-md text-title-md text-on-surface">{headline}</h2>
              <p className="font-body-md text-body-md text-on-surface-variant">{body}</p>
              <p className="font-title-lg text-[30px] leading-tight font-semibold text-on-surface ltr-value pt-space-xs">
                {f.money(payment.amount, payment.currency)}
              </p>
              {status === 'pending' && attempts < 10 && (
                <p className="font-caption text-caption text-on-surface-variant">{t('pay.waiting')}</p>
              )}
            </div>

            <div className="rounded-xl bg-surface-container-lowest shadow-[0_1px_6px_rgba(15,23,42,0.03)] p-space-md space-y-2 lg:col-span-7 lg:row-start-1">
              <div className="flex items-center justify-between font-caption text-caption">
                <span className="text-on-surface-variant">{t('pay.reference')}</span>
                <span className="text-on-surface ltr-value">{payment.id.slice(-8).toUpperCase()}</span>
              </div>
              {payment.transactionId && (
                <div className="flex items-center justify-between font-caption text-caption">
                  <span className="text-on-surface-variant">{t('pay.transaction')}</span>
                  <span className="text-on-surface ltr-value">{payment.transactionId}</span>
                </div>
              )}
              <div className="flex items-center justify-between font-caption text-caption">
                <span className="text-on-surface-variant">{t('pay.provider')}</span>
                <span className="text-on-surface">
                  {payment.provider === 'paymob' ? 'Paymob' : payment.provider}
                </span>
              </div>
              <div className="flex items-center justify-between font-caption text-caption">
                <span className="text-on-surface-variant">{t('pay.started')}</span>
                <span className="text-on-surface">
                  {f.date(payment.createdAt, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
              {payment.completedAt && (
                <div className="flex items-center justify-between font-caption text-caption">
                  <span className="text-on-surface-variant">{t('pay.completed')}</span>
                  <span className="text-on-surface">
                    {f.date(payment.completedAt, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              )}
            </div>

            {(status === 'failed' || status === 'expired' || status === 'pending') && (
              <Link
                className="h-12 rounded-lg lg:col-span-7 bg-primary-container text-on-primary font-label-md text-label-md font-semibold flex items-center justify-center gap-2 shadow-sm"
                to={`/bills/${payment.invoiceId}/pay`}
              >
                <span className="material-symbols-outlined text-[18px]">refresh</span>
                {t('pay.tryAgain')}
              </Link>
            )}

            <Link
              className="h-11 rounded-lg lg:col-span-7 bg-surface-container-high text-on-surface font-label-md text-label-md flex items-center justify-center gap-2"
              to="/bills"
            >
              <span className="material-symbols-outlined text-[18px]">receipt_long</span>
              {t('pay.backToBills')}
            </Link>
          </div>
        )}
      </main>
      <BottomNav />
    </AppShell>
  );
}

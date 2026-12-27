import { Link, useLocation } from 'react-router-dom';
import { BottomNav } from '../components/BottomNav';
import { AppShell } from '../components/ui';
import { useClinical } from '../lib/clinical-i18n';
import { useFormatters, useI18n } from '../lib/i18n';

type BookingState = {
  doctorName: string;
  specialization: string;
  slot: string;
  endsAt: string;
  branch: string;
  fee: string;
};

/** Design preview of the "booked" confirmation state. */
export default function BookingDone() {
  const { state } = useLocation();
  const { t } = useI18n();
  const f = useFormatters();
  const { tr, doctor: doctorName } = useClinical();
  const longDate = (iso: string) => f.date(iso, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const booking = (state ?? null) as BookingState | null;

  return (
    <AppShell>
      <main className="flex-1 flex flex-col relative w-full px-margin pt-24 pb-28 bg-surface lg:justify-center lg:px-8 lg:pb-16 lg:pt-12 xl:px-10">
        <div className="flex flex-col items-center text-center space-y-space-sm lg:mx-auto lg:grid lg:w-full lg:max-w-[980px] lg:grid-cols-12 lg:items-start lg:gap-6 lg:space-y-0 lg:text-start">
          <div className="w-16 h-16 rounded-full bg-secondary-container/60 text-primary-container flex items-center justify-center lg:col-span-12">
            <span className="material-symbols-outlined text-[32px]">event_available</span>
          </div>
          <h1 className="font-title-lg text-title-lg text-on-surface lg:col-span-12">{t('book.doneTitle')}</h1>
          <p className="font-body-md text-body-md text-on-surface-variant lg:col-span-12">
            {booking
              ? t('book.doneBody', { doctor: doctorName(booking.doctorName) })
              : t('book.doneBodyGeneric')}
          </p>

          {booking && (
            <div className="w-full mt-space-md rounded-xl bg-surface-container-lowest shadow-[0_1px_6px_rgba(15,23,42,0.03)] p-space-md text-left space-y-space-sm lg:col-span-7 lg:row-start-5 lg:row-span-3">
              <div>
                <p className="font-caption text-caption text-on-surface-variant">{t('book.doctorLabel')}</p>
                <p className="font-body-md text-body-md text-on-surface">{doctorName(booking.doctorName)}</p>
                <p className="font-caption text-caption text-on-surface-variant">{tr(booking.specialization)}</p>
              </div>
              <div>
                <p className="font-caption text-caption text-on-surface-variant">{t('book.when')}</p>
                <p className="font-body-md text-body-md text-on-surface">{longDate(booking.slot)}</p>
                <p className="font-caption text-caption text-on-surface-variant">
                  <bdi className="ltr-value" dir="ltr">
                    {f.time(booking.slot)} – {f.time(booking.endsAt)}
                  </bdi>{' '}
                  {t('book.cairoTime')}
                </p>
              </div>
              <div>
                <p className="font-caption text-caption text-on-surface-variant">{t('book.where')}</p>
                <p className="font-body-md text-body-md text-on-surface">{tr(booking.branch)}</p>
              </div>
              <div>
                <p className="font-caption text-caption text-on-surface-variant">{t('book.fee')}</p>
                <p className="font-body-md text-body-md text-on-surface">{booking.fee} · {t('book.paidAtClinic')}</p>
              </div>
              <div className="pt-space-sm border-t border-outline-variant/40">
                <p className="font-caption text-caption text-on-surface-variant">{t('book.reminder')}</p>
                <p className="font-caption text-caption text-on-surface">
                  {t('book.reminderNote')}
                </p>
              </div>
            </div>
          )}

          <Link
            className="mt-space-md w-full h-11 rounded-lg lg:col-span-5 lg:col-start-8 lg:row-start-5 bg-primary-container text-on-primary font-label-md text-label-md flex items-center justify-center gap-2"
            to="/appointments"
          >
            <span className="material-symbols-outlined text-[18px]">calendar_month</span>
            {t('book.goToAppointments')}
          </Link>
          <Link className="w-full h-11 rounded-lg bg-surface-container-high text-on-surface font-label-md text-label-md flex items-center justify-center lg:col-span-5 lg:col-start-8 lg:row-start-6" to="/">
            {t('book.backHome')}
          </Link>
          <p className="text-center font-caption text-caption text-on-surface-variant/70 lg:col-span-5 lg:col-start-8 lg:row-start-7 lg:text-start">
            {t('book.previewDoneNote')}
          </p>
        </div>
      </main>
      <BottomNav />
    </AppShell>
  );
}

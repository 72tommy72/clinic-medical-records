import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { BottomNav } from '../components/BottomNav';
import { PersonAvatar, AppShell, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { useClinical } from '../lib/clinical-i18n';
import { useFormatters, useI18n } from '../lib/i18n';
import { useSession } from '../lib/session';

type Doctor = {
  id: string;
  name: string;
  specialization: string;
  slotMinutes: number;
  consultationFee: number;
};

/** Design preview of the confirmation step. Nothing is submitted. */
export default function BookingConfirm() {
  const { doctorId = '' } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { clinic, user } = useSession();
  const { t } = useI18n();
  const f = useFormatters();
  const { tr, doctor: doctorName } = useClinical();
  const longDate = (iso: string) => f.date(iso, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const [doctor, setDoctor] = useState<Doctor | null>(null);
  const [reason, setReason] = useState('');
  const slot = params.get('slot') ?? '';
  const branch = params.get('branch') ?? '';
  const currency = clinic?.currency ?? 'EGP';

  useEffect(() => {
    let cancelled = false;
    api
      .get<Doctor>(`/doctors/${doctorId}`)
      .then((res) => !cancelled && setDoctor(res))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [doctorId]);

  if (!doctor || !slot) {
    return (
      <AppShell>
        <Spinner label={t('book.preparing')} />
      </AppShell>
    );
  }

  const endsAt = new Date(new Date(slot).getTime() + doctor.slotMinutes * 60_000).toISOString();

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
          <h1 className="font-title-md text-title-md text-on-surface truncate">{t('book.confirmTitle')}</h1>
        </div>
      </header>

      <main className="flex flex-col relative w-full pb-28 bg-surface min-h-screen px-margin lg:px-8 lg:pb-12 xl:px-10">
        <div className="flex w-full flex-col gap-space-md pb-6 pt-space-sm lg:grid lg:grid-cols-12 lg:items-start lg:gap-6">
          <div className="rounded-xl bg-surface-container-lowest shadow-[0_2px_12px_rgba(15,23,42,0.04)] p-space-md space-y-space-sm lg:col-span-7 lg:row-start-1">
            <div className="flex items-center gap-3">
              <PersonAvatar person={{ id: doctor.id, name: doctor.name }} size={48} />
              <div className="min-w-0">
                <p className="font-body-lg text-body-lg font-semibold text-on-surface truncate">{doctorName(doctor.name)}</p>
                <p className="font-caption text-caption text-on-surface-variant">{tr(doctor.specialization)}</p>
              </div>
            </div>
            <div className="flex items-center gap-2 text-on-surface">
              <span className="material-symbols-outlined text-primary text-[18px]">calendar_today</span>
              <span className="font-body-md text-body-md font-medium">{longDate(slot)}</span>
            </div>
            <div className="flex items-center gap-2 text-on-surface-variant">
              <span className="material-symbols-outlined text-[18px]">schedule</span>
              <span className="font-caption text-caption">
                <span
                  dir="ltr"
                  style={{ direction: 'ltr', unicodeBidi: 'isolate', display: 'inline-block' }}
                >
                  {f.time(slot)} – {f.time(endsAt)}
                </span>
                <span className="ms-1">{t('book.duration', { mins: String(doctor.slotMinutes) })}</span>
              </span>
            </div>
            <div className="flex items-center gap-2 text-on-surface-variant">
              <span className="material-symbols-outlined text-[18px]">location_on</span>
              <span className="font-caption text-caption">{branch ? tr(branch) : t('common.branchTbc')}</span>
            </div>
          </div>

          <div className="rounded-xl bg-surface-container-lowest shadow-[0_1px_6px_rgba(15,23,42,0.03)] p-space-md space-y-space-sm lg:col-span-5 lg:col-start-8 lg:row-start-1 lg:row-span-2">
            <label className="block">
              <span className="font-caption text-caption text-on-surface-variant">{t('book.reasonLabel')}</span>
              <textarea
                className="mt-1 w-full h-20 rounded-lg bg-surface-container-low px-3 py-2 font-body-md text-body-md outline-none resize-none placeholder:text-on-surface-variant/50"
                maxLength={200}
                onChange={(event) => setReason(event.target.value)}
                placeholder={t('book.reasonPlaceholder')}
                value={reason}
              />
            </label>
            <div className="flex items-center justify-between">
              <span className="font-caption text-caption text-on-surface-variant">{t('book.fee')}</span>
              <span className="font-body-md text-body-md font-semibold text-on-surface">
                {f.money(doctor.consultationFee, currency)}
              </span>
            </div>
            <p className="font-caption text-caption text-on-surface-variant/80">
              {t('book.feeNote', { hours: String(clinic?.cancellationCutoffHours ?? 2) })}
            </p>
          </div>

          <div className="rounded-xl bg-surface-container-low p-space-md space-y-space-xs lg:col-span-7">
            <p className="font-caption-bold text-caption-bold text-on-surface">{t('book.bookingFor')}</p>
            <p className="font-body-md text-body-md text-on-surface">{tr(user?.name ?? '')}</p>
            <p className="font-caption text-caption text-on-surface-variant ltr-value">{user?.phone ?? user?.email}</p>
          </div>

          <button
            className="h-12 rounded-lg lg:col-span-7 bg-primary-container text-on-primary font-label-md text-label-md font-semibold flex items-center justify-center gap-2 shadow-sm"
            onClick={() =>
              navigate('/design/booking/done', {
                state: {
                  doctorName: doctor.name,
                  specialization: doctor.specialization,
                  slot,
                  endsAt,
                  branch,
                  fee: f.money(doctor.consultationFee, currency),
                },
              })
            }
            type="button"
          >
            <span className="material-symbols-outlined text-[18px]">event_available</span>
            {t('book.confirmButton')}
          </button>
          <p className="text-center font-caption text-caption text-on-surface-variant/70 lg:col-span-7">
            {t('book.previewNote')}
          </p>
        </div>
      </main>
      <BottomNav />
    </AppShell>
  );
}

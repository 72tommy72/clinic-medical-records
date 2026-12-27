import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { BottomNav } from '../components/BottomNav';
import { ChipRow, ErrorNote, PersonAvatar, AppShell, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { useClinical } from '../lib/clinical-i18n';
import { useFormatters, useI18n } from '../lib/i18n';
import { useSession } from '../lib/session';

type Doctor = {
  id: string;
  name: string;
  specialization: string;
  bio: string | null;
  slotMinutes: number;
  consultationFee: number;
};

type Slot = {
  startsAt: string;
  endsAt: string;
  available: boolean;
  unavailableReason: string | null;
  branch: { id: string; name: string; address: string | null } | null;
};

type SlotsResponse = { doctorId: string; date: string; timezone: string; slotMinutes: number; slots: Slot[] };

function nextDays(count: number, tag: string) {
  const out: { iso: string; day: string; weekday: string; month: string }[] = [];
  const today = new Date();
  for (let index = 0; index < count; index += 1) {
    const date = new Date(today.getTime() + index * 86_400_000);
    const iso = new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone: 'Africa/Cairo',
    }).format(date);
    out.push({
      iso,
      day: new Intl.DateTimeFormat(tag, { day: '2-digit', numberingSystem: 'latn', timeZone: 'Africa/Cairo' }).format(date),
      weekday: new Intl.DateTimeFormat(tag, { weekday: 'short', timeZone: 'Africa/Cairo' }).format(date),
      month: new Intl.DateTimeFormat(tag, { month: 'short', timeZone: 'Africa/Cairo' }).format(date),
    });
  }
  return out;
}

/** Design preview of the doctor's slot picker. Read-only: choosing a slot books nothing. */
export default function BookingDoctor() {
  const { doctorId = '' } = useParams();
  const navigate = useNavigate();
  const { clinic } = useSession();
  const { locale, t } = useI18n();
  const f = useFormatters();
  const { tr, doctor: doctorName } = useClinical();
  const tag = locale === 'ar' ? 'ar' : 'en-GB';
  const [doctor, setDoctor] = useState<Doctor | null>(null);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [date, setDate] = useState(() => nextDays(1, 'en-GB')[0].iso);
  const [datePicked, setDatePicked] = useState(false);
  const [selected, setSelected] = useState<Slot | null>(null);
  const [loading, setLoading] = useState(true);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const days = useMemo(() => nextDays(7, tag), [tag]);
  const currency = clinic?.currency ?? 'EGP';

  useEffect(() => {
    let cancelled = false;
    api
      .get<Doctor>(`/doctors/${doctorId}`)
      .then((res) => !cancelled && setDoctor(res))
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : t('book.loadDoctorError')))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [doctorId]);

  // Open on the first day that actually has a free slot, instead of a day that is full.
  useEffect(() => {
    if (datePicked) return;
    let cancelled = false;
    (async () => {
      for (const day of nextDays(7, tag)) {
        try {
          const res = await api.get<SlotsResponse>(`/doctors/${doctorId}/slots`, { date: day.iso });
          if (cancelled) return;
          if (res.slots.some((slot) => slot.available)) {
            setDate(day.iso);
            setDatePicked(true);
            return;
          }
        } catch {
          /* try the next day */
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [doctorId, datePicked, tag]);

  useEffect(() => {
    let cancelled = false;
    setSlotsLoading(true);
    setSelected(null);
    api
      .get<SlotsResponse>(`/doctors/${doctorId}/slots`, { date })
      .then((res) => !cancelled && setSlots(res.slots))
      .catch(() => !cancelled && setSlots([]))
      .finally(() => !cancelled && setSlotsLoading(false));
    return () => {
      cancelled = true;
    };
  }, [doctorId, date]);

  const byBranch = useMemo(() => {
    const map = new Map<string, Slot[]>();
    for (const slot of slots) {
      const key = slot.branch ? `${slot.branch.name}` : 'Clinic';
      map.set(key, [...(map.get(key) ?? []), slot]);
    }
    return Array.from(map.entries());
  }, [slots]);

  return (
    <AppShell>
      <header className="sticky top-0 z-50 pt-safe bg-surface/80 backdrop-blur-xl shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
        <div className="h-16 px-margin flex items-center justify-between lg:h-20 lg:px-8 xl:px-10">
          <div className="flex items-center gap-2 min-w-0">
            <button
              aria-label={t('common.back')}
              className="w-11 h-11 -ms-3 flex items-center justify-center rounded-full text-on-surface"
              onClick={() => navigate(-1)}
              type="button"
            >
              <span className="material-symbols-outlined text-[22px] flip-rtl">arrow_back</span>
            </button>
            <h1 className="font-title-md text-title-md text-on-surface truncate">{t('book.chooseTime')}</h1>
          </div>
          <Link className="w-8 h-8 rounded-full bg-primary flex items-center justify-center shrink-0" to="/account">
            <span className="material-symbols-outlined text-on-primary text-[18px]">person</span>
          </Link>
        </div>
      </header>

      <main className="flex flex-col relative w-full pb-32 bg-surface min-h-screen lg:grid lg:grid-cols-12 lg:content-start lg:items-start lg:gap-6 lg:px-8 lg:pb-12 xl:px-10">
        {loading && (
          <div className="lg:col-span-12">
            <Spinner label={t('book.loadingDoctor')} />
          </div>
        )}
        {error && (
          <div className="px-margin pt-space-md lg:col-span-12 lg:px-0">
            <ErrorNote message={error} />
          </div>
        )}

        {doctor && (
          <div className="px-margin pt-space-sm lg:col-span-4 lg:row-start-2 lg:row-span-2 lg:px-0">
            <div className="flex items-start gap-3 rounded-xl bg-surface-container-lowest shadow-[0_1px_6px_rgba(15,23,42,0.03)] p-space-md">
              <PersonAvatar person={{ id: doctor.id, name: doctor.name }} size={56} />
              <div className="min-w-0 flex-1">
                <p className="font-body-lg text-body-lg font-semibold text-on-surface truncate">{doctorName(doctor.name)}</p>
                <p className="font-caption text-caption text-on-surface-variant">{tr(doctor.specialization)}</p>
                <div className="flex flex-wrap items-center gap-2 mt-1.5">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-surface-container-high text-on-surface-variant font-caption text-[11px]">
                    <span className="material-symbols-outlined text-[13px]">schedule</span>
                    {t('book.minutes', { minutes: String(doctor.slotMinutes) })}
                  </span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-secondary-container/40 text-primary-container font-caption text-[11px]">
                    <span className="material-symbols-outlined text-[13px]">payments</span>
                    {f.money(doctor.consultationFee, currency)}
                  </span>
                </div>
              </div>
            </div>
            {doctor.bio && (
              <p className="font-caption text-caption text-on-surface-variant mt-space-sm line-clamp-2">{tr(doctor.bio)}</p>
            )}
          </div>
        )}

        <div className="lg:col-span-8 lg:col-start-5 lg:row-start-2">
        <ChipRow className="lg:px-0">
          {days.map((day) => (
            <button
              className={`shrink-0 w-14 py-2 rounded-xl flex flex-col items-center transition-colors ${
                date === day.iso
                  ? 'bg-primary-container text-on-primary shadow-sm'
                  : 'bg-surface-container-lowest text-on-surface shadow-[0_1px_6px_rgba(15,23,42,0.03)]'
              }`}
              key={day.iso}
              onClick={() => {
                setDate(day.iso);
                setDatePicked(true);
              }}
              type="button"
            >
              <span className={`font-caption text-[11px] ${date === day.iso ? 'text-on-primary/80' : 'text-on-surface-variant'}`}>
                {day.weekday}
              </span>
              <span className="font-title-md text-title-md leading-tight">{day.day}</span>
              <span className={`font-caption text-[10px] ${date === day.iso ? 'text-on-primary/80' : 'text-on-surface-variant'}`}>
                {day.month}
              </span>
            </button>
          ))}
        </ChipRow>
        </div>

        <div className="px-margin space-y-space-md lg:col-span-8 lg:col-start-5 lg:row-start-3 lg:px-0">
          {slotsLoading && <Spinner label={t('book.checking')} />}
          {!slotsLoading && byBranch.length === 0 && (
            <div className="rounded-xl bg-surface-container-lowest p-space-md text-center">
              <span className="material-symbols-outlined text-outline-variant text-[26px]">event_busy</span>
              <p className="font-caption text-caption text-on-surface-variant mt-1">
                {t('book.noSlots')}
              </p>
            </div>
          )}
          {byBranch.map(([branch, items]) => (
            <section key={branch}>
              <div className="flex items-center justify-between pb-space-xs">
                <span className="flex items-center gap-1.5 font-caption-bold text-caption-bold text-on-surface">
                  <span className="material-symbols-outlined text-[16px] text-primary">location_on</span>
                  {tr(branch)}
                </span>
                <span className="font-caption text-caption text-on-surface-variant">
                  {t('book.free', { count: String(items.filter((slot) => slot.available).length) })}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-space-sm lg:grid-cols-5 xl:grid-cols-6">
                {items.map((slot) => {
                  const isSelected = selected?.startsAt === slot.startsAt;
                  return (
                    <button
                      className={`h-10 rounded-lg font-label-md text-label-md transition-colors ${
                        !slot.available
                          ? 'bg-surface-container-low text-on-surface-variant/40 line-through'
                          : isSelected
                            ? 'bg-primary-container text-on-primary shadow-sm'
                            : 'bg-surface-container-lowest text-on-surface shadow-[0_1px_6px_rgba(15,23,42,0.03)] hover:bg-surface-container-low'
                      }`}
                      disabled={!slot.available}
                      key={slot.startsAt}
                      onClick={() => setSelected(slot)}
                      type="button"
                    >
                      {f.time(slot.startsAt)}
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      </main>

      {selected && doctor && (
        <div className="sticky bottom-16 z-40 px-margin pb-space-sm lg:bottom-0 lg:px-8 xl:px-10">
          <div className="rounded-xl bg-surface-container-lowest shadow-[0_-4px_20px_rgba(19,27,46,0.12)] p-space-md flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="font-caption text-caption text-on-surface-variant">{t('book.selected')}</p>
              <p className="font-body-md text-body-md font-semibold text-on-surface truncate">
                <span className="ltr-value">{f.time(selected.startsAt)}</span> · {tr(selected.branch?.name ?? t('book.clinic'))}
              </p>
            </div>
            <Link
              className="shrink-0 h-11 px-5 rounded-lg bg-primary-container text-on-primary font-label-md text-label-md flex items-center gap-2"
              to={`/design/booking/${doctor.id}/confirm?slot=${encodeURIComponent(selected.startsAt)}&branch=${encodeURIComponent(
                selected.branch?.name ?? '',
              )}`}
            >
              {t('book.continue')}
              <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
            </Link>
          </div>
        </div>
      )}
      <BottomNav />
    </AppShell>
  );
}

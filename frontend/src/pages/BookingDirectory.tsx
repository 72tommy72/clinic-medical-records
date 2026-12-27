import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BottomNav } from '../components/BottomNav';
import { ErrorNote, PersonAvatar, AppShell, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { useClinical } from '../lib/clinical-i18n';
import { useFormatters, useI18n } from '../lib/i18n';
import { useSession } from '../lib/session';
import type { Clinic, Paginated } from '../lib/types';

type Doctor = {
  id: string;
  name: string;
  specialization: string;
  bio: string | null;
  slotMinutes: number;
  consultationFee: number;
};

/**
 * Design preview of the booking flow. Read-only: it lists the real doctors and their
 * specializations, but nothing is booked and no appointment is created.
 */
export default function BookingDirectory() {
  const { clinic } = useSession();
  const navigate = useNavigate();
  const { t } = useI18n();
  const f = useFormatters();
  const { tr, doctor: doctorName } = useClinical();
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [specializations, setSpecializations] = useState<string[]>([]);
  const [specialty, setSpecialty] = useState('All');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const currency = (clinic as Clinic | null)?.currency ?? 'EGP';

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [list, specs] = await Promise.all([
          api.get<Paginated<Doctor>>('/doctors', { limit: 100 }),
          api.get<string[]>('/doctors/specializations'),
        ]);
        if (cancelled) return;
        setDoctors(list.data);
        setSpecializations(specs);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : t('book.loadError'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return doctors.filter((doctor) => {
      const matchesSpecialty = specialty === 'All' || doctor.specialization === specialty;
      const matchesQuery =
        needle.length === 0 ||
        doctor.name.toLowerCase().includes(needle) ||
        doctor.specialization.toLowerCase().includes(needle);
      return matchesSpecialty && matchesQuery;
    });
  }, [doctors, specialty, query]);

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
            <h1 className="font-title-md text-title-md text-on-surface truncate">{t('book.title')}</h1>
          </div>
          <Link className="w-8 h-8 rounded-full bg-primary flex items-center justify-center shrink-0" to="/account">
            <span className="material-symbols-outlined text-on-primary text-[18px]">person</span>
          </Link>
        </div>
      </header>

      <main className="flex flex-col relative w-full pb-28 bg-surface min-h-screen lg:px-8 lg:pb-12 xl:px-10">
        {/* One filter bar, pinned under the header and aligned to the visual left:
            the search and the specialty chips sit together, and the chips wrap
            instead of scrolling sideways so every option stays reachable. */}
        <div className="sticky top-16 z-40 border-b border-outline-variant/40 bg-surface/90 px-margin py-2 backdrop-blur-xl lg:top-20 lg:px-8 xl:px-10">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex h-10 min-w-[200px] flex-1 items-center rounded-lg bg-surface-container-low">
              <span className="material-symbols-outlined absolute left-3 text-on-surface-variant/60 text-[20px]">search</span>
              <input
                className="w-full h-10 pl-10 pr-3 bg-transparent font-body-md text-body-md outline-none placeholder:text-on-surface-variant/50"
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t('book.searchPlaceholder')}
                value={query}
              />
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {['All', ...specializations].map((name) => (
                <button
                  className={`h-9 px-3.5 rounded-full font-label-md text-label-md transition-colors ${
                    specialty === name
                      ? 'bg-primary-container text-on-primary'
                      : 'bg-surface-container-low text-on-surface-variant hover:bg-surface-container-high'
                  }`}
                  key={name}
                  onClick={() => setSpecialty(name)}
                  type="button"
                >
                  {name === 'All' ? t('book.all') : tr(name)}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="px-margin lg:px-0">
          <div className="flex items-center justify-between pb-space-sm">
            <span className="font-caption-bold text-caption-bold text-on-surface-variant uppercase tracking-wider text-[11px]">
              {t('book.availableDoctors')}
            </span>
            <span className="font-caption text-caption text-on-surface-variant">
              {visible.length === 1
                ? t('book.doctorsOne', { count: String(visible.length) })
                : t('book.doctorsMany', { count: String(visible.length) })}
            </span>
          </div>

          {error && <ErrorNote message={error} />}
          {loading && <Spinner label={t('book.loading')} />}

          <div className="flex flex-col space-y-space-sm lg:grid lg:grid-cols-2 lg:items-start lg:gap-4 lg:space-y-0 2xl:grid-cols-3">
            {visible.map((doctor) => (
              <Link
                className="flex items-start gap-3 p-space-md rounded-xl bg-surface-container-lowest shadow-[0_1px_6px_rgba(15,23,42,0.03)] hover:bg-surface-container-low/40 transition-colors"
                key={doctor.id}
                to={`/design/booking/${doctor.id}`}
              >
                <PersonAvatar person={{ id: doctor.id, name: doctor.name }} size={52} />
                <div className="min-w-0 flex-1">
                  <p className="font-body-lg text-body-lg font-semibold text-on-surface truncate">{doctorName(doctor.name)}</p>
                  <p className="font-caption text-caption text-on-surface-variant">{tr(doctor.specialization)}</p>
                  <div className="flex flex-wrap items-center gap-2 mt-1.5">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-surface-container-high text-on-surface-variant font-caption text-[11px]">
                      <span className="material-symbols-outlined text-[13px]">schedule</span>
                      {t('book.slotMinutes', { minutes: String(doctor.slotMinutes) })}
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-secondary-container/40 text-primary-container font-caption text-[11px]">
                      <span className="material-symbols-outlined text-[13px]">payments</span>
                      {f.money(doctor.consultationFee, currency)}
                    </span>
                  </div>
                </div>
                <span className="material-symbols-outlined text-outline-variant text-[20px] mt-3 flip-rtl">chevron_right</span>
              </Link>
            ))}
          </div>

          {!loading && visible.length === 0 && (
            <div className="rounded-xl bg-surface-container-lowest p-space-md text-center">
              <p className="font-caption text-caption text-on-surface-variant">
                {t('book.empty')}
              </p>
            </div>
          )}
        </div>
      </main>
      <BottomNav />
    </AppShell>
  );
}

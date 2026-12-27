import { Link, useLocation } from 'react-router-dom';
import { ScrollFadeRow } from '../../components/console';
import { useI18n } from '../../lib/i18n';
import { useSession } from '../../lib/session';

/**
 * The clinical workspace shell for doctors and lab staff: the same chrome as the admin
 * console, with the clinical work list's own navigation.
 */
export function ClinicShell({ children }: { children: React.ReactNode }) {
  const { t, locale, setLocale } = useI18n();
  const { user, clinic, logout } = useSession();

  const { pathname, search } = useLocation();
  const onCompleted = new URLSearchParams(search).get('tab') === 'completed';
  const onLab = pathname.startsWith('/clinic/lab');
  const seesPatients = user?.role !== 'lab';
  const items = [
    ...(seesPatients
      ? [
          {
            label: t('clinic.navToday'),
            icon: 'today',
            to: '/clinic/today',
            active:
              pathname.startsWith('/clinic/today') ||
              pathname.startsWith('/clinic/visit'),
          },
          {
            label: t('clinic.navPatients'),
            icon: 'groups',
            to: '/clinic/patients',
            active:
              pathname.startsWith('/clinic/patients') ||
              pathname.startsWith('/clinic/patient/'),
          },
        ]
      : []),
    { label: t('clinic.navWorkList'), icon: 'biotech', to: '/clinic/lab', active: onLab && !onCompleted },
    { label: t('clinic.navCompleted'), icon: 'check_circle', to: '/clinic/lab?tab=completed', active: onLab && onCompleted },
  ];

  return (
    <div className="flex min-h-screen bg-surface-container-low">
      <aside className="sticky top-0 hidden h-screen w-[248px] shrink-0 flex-col border-e border-outline-variant/50 bg-surface-container-lowest lg:flex">
        <div className="flex items-center gap-2.5 border-b border-outline-variant/50 px-4 py-3.5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-on-primary">
            <span className="material-symbols-outlined text-[22px]">biotech</span>
          </span>
          <div className="min-w-0">
            <p className="truncate font-title-md text-[15px] leading-5 font-semibold text-on-surface">{clinic?.name ?? 'MedRecords Clinic'}</p>
            <p className="truncate font-caption text-[11px] text-on-surface-variant">{t('clinic.portal')}</p>
          </div>
        </div>
        <nav className="flex-1 px-3 py-3">
          <p className="px-2 pb-1 pt-2 font-caption-bold text-[10px] uppercase tracking-[0.12em] text-on-surface-variant/80">
            {t('clinic.groupClinical')}
          </p>
          {items.map((item) => (
            <Link
              className={`mb-0.5 flex h-9 items-center gap-2.5 rounded-lg px-2.5 font-body-md text-body-md transition-colors ${
                item.active
                  ? 'bg-primary-container font-semibold text-on-primary shadow-[0_1px_3px_rgba(15,118,110,0.28)]'
                  : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'
              }`}
              key={item.label}
              to={item.to}
            >
              <span className="material-symbols-outlined text-[19px]">{item.icon}</span>
              <span className="truncate">{item.label}</span>
            </Link>
          ))}
        </nav>
        <div className="border-t border-outline-variant/50 p-3">
          <div className="flex items-center gap-2.5 rounded-xl bg-surface-container-low px-2.5 py-2">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary font-caption-bold text-caption-bold text-on-primary">
              {(user?.name ?? 'D')
                .split(/\s+/)
                .slice(0, 2)
                .map((part) => part[0]?.toUpperCase() ?? '')
                .join('')}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate font-caption-bold text-caption-bold text-on-surface">{user?.name}</p>
              <p className="truncate font-caption text-[11px] text-on-surface-variant">{t('clinic.role')}</p>
            </div>
            <button
              aria-label={t('adm.signOut')}
              className="material-symbols-outlined flip-rtl shrink-0 rounded-lg p-1 text-[18px] text-on-surface-variant hover:bg-surface-container-high"
              onClick={() => void logout()}
              type="button"
            >
              logout
            </button>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-outline-variant/50 bg-surface-container-lowest/95 px-4 backdrop-blur lg:px-6">
          <div className="min-w-0 lg:hidden">
            <p className="truncate font-title-md text-[15px] font-semibold text-on-surface">{clinic?.name ?? 'MedRecords Clinic'}</p>
            <p className="truncate font-caption text-[11px] text-on-surface-variant">{t('clinic.portal')}</p>
          </div>
          <div className="hidden items-center gap-2 lg:flex">
            <span className="inline-flex h-8 items-center gap-1.5 rounded-full border border-outline-variant/60 bg-surface-container-low px-3 font-caption text-[11px] text-on-surface-variant">
              <span className="material-symbols-outlined text-[15px]">schedule</span>
              <span className="text-on-surface-variant/70">{clinic?.timezone ?? 'Africa/Cairo'}</span>
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <div className="flex rounded-full bg-surface-container-high p-0.5">
              {(['en', 'ar'] as const).map((code) => (
                <button
                  className={`h-7 rounded-full px-2.5 font-caption-bold text-[11px] transition-colors ${
                    locale === code ? 'bg-surface-container-lowest text-on-surface shadow-sm' : 'text-on-surface-variant'
                  }`}
                  key={code}
                  onClick={() => setLocale(code)}
                  type="button"
                >
                  {code === 'en' ? 'English' : 'العربية'}
                </button>
              ))}
            </div>
            <button
              aria-label={t('adm.signOut')}
              className="material-symbols-outlined flip-rtl flex h-9 w-9 items-center justify-center rounded-full bg-surface-container-high text-[18px] text-on-surface-variant hover:bg-surface-container-highest lg:hidden"
              onClick={() => void logout()}
              type="button"
            >
              logout
            </button>
          </div>
        </header>

        <ScrollFadeRow className="no-scrollbar flex gap-1.5 overflow-x-auto border-b border-outline-variant/50 bg-surface-container-lowest px-3 py-2 lg:hidden">
          {items.map((item) => (
            <Link
              className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-3 font-caption-bold text-[11px] ${
                item.active ? 'bg-primary-container text-on-primary' : 'bg-surface-container-high/70 text-on-surface-variant'
              }`}
              key={item.label}
              to={item.to}
            >
              <span className="material-symbols-outlined text-[15px]">{item.icon}</span>
              {item.label}
            </Link>
          ))}
        </ScrollFadeRow>

        <main className="min-w-0 flex-1">{children}</main>
      </div>
    </div>
  );
}

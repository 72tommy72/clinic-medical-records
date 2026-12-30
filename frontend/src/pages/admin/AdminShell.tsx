import { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { ScrollFadeRow } from '../../components/console';
import { useI18n } from '../../lib/i18n';
import { useSession } from '../../lib/session';

type NavItem = { label: string; icon: string; to?: string };

/**
 * The staff console shell: the sidebar and the top bar. The sidebar keeps the console's
 * section headings and fills the active item with the clinic teal. Only screens that
 * exist are links; the rest are shown muted and inert.
 */
export function AdminShell({ children }: { children: React.ReactNode }) {
  const { t, locale, setLocale } = useI18n();
  const { user, clinic, logout } = useSession();
  const [clock, setClock] = useState('');

  useEffect(() => {
    const tick = () =>
      setClock(
        new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en-GB', {
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
          numberingSystem: 'latn',
          timeZone: 'Africa/Cairo',
        }).format(new Date()),
      );
    tick();
    const id = window.setInterval(tick, 30_000);
    return () => window.clearInterval(id);
  }, [locale]);

  const groups: { heading: string; items: NavItem[] }[] = [
    {
      heading: t('adm.groupCare'),
      items: [
        { label: t('adm.navDashboard'), icon: 'dashboard', to: '/admin/dashboard' },
        { label: t('adm.navAppointments'), icon: 'calendar_month', to: '/admin/appointments' },
        { label: t('adm.navDoctors'), icon: 'stethoscope', to: '/admin/doctors' },
        { label: t('adm.navStaff'), icon: 'badge', to: '/admin/staff' },
        { label: t('adm.navBranches'), icon: 'apartment', to: '/admin/branches' },
      ],
    },
    {
      heading: t('adm.groupFinance'),
      items: [
        { label: t('adm.navBilling'), icon: 'receipt_long', to: '/admin/billing' },
        { label: t('adm.navLabTests'), icon: 'biotech', to: '/admin/lab-tests' },
      ],
    },
    {
      heading: t('adm.groupAdmin'),
      items: [
        { label: t('adm.navSettings'), icon: 'settings', to: '/admin/settings/reschedule' },
        { label: t('adm.navAudit'), icon: 'history_edu', to: '/admin/audit' },
      ],
    },
  ];

  const brand = (
    <div className="flex min-w-0 items-center gap-2.5">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-primary text-on-primary">
        <img alt="MedRecords" className="h-10 w-10" src="/images/medrecords-logo-light.svg" />
      </span>
      <div className="min-w-0">
        <p className="truncate font-title-md text-[15px] leading-5 font-semibold text-on-surface">{clinic?.name ?? 'MedRecords Clinic'}</p>
        <p className="truncate font-caption text-[11px] text-on-surface-variant">{t('adm.portal')}</p>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-surface-container-low">
      <aside className="sticky top-0 hidden h-screen w-[264px] shrink-0 flex-col border-e border-outline-variant/50 bg-surface-container-lowest lg:flex">
        <div className="border-b border-outline-variant/50 px-4 py-3.5">{brand}</div>
        <nav className="flex-1 overflow-y-auto px-3 py-3">
          {groups.map((group) => (
            <div className="mb-1" key={group.heading}>
              <p className="px-2 pb-1 pt-2 font-caption-bold text-[10px] uppercase tracking-[0.12em] text-on-surface-variant/80">
                {group.heading}
              </p>
              {group.items.map((item) =>
                item.to ? (
                  <NavLink
                    className={({ isActive }) =>
                      `mb-0.5 flex h-9 items-center gap-2.5 rounded-lg px-2.5 font-body-md text-body-md transition-colors ${
                        isActive
                          ? 'bg-primary-container font-semibold text-on-primary shadow-[0_1px_3px_rgba(15,118,110,0.28)]'
                          : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'
                      }`
                    }
                    key={item.label}
                    to={item.to}
                  >
                    <span className="material-symbols-outlined text-[19px]">{item.icon}</span>
                    <span className="truncate">{item.label}</span>
                  </NavLink>
                ) : (
                  <span
                    className="mb-0.5 flex h-9 items-center gap-2.5 rounded-lg px-2.5 font-body-md text-body-md text-on-surface-variant/55"
                    key={item.label}
                    title={t('adm.notBuiltYet')}
                  >
                    <span className="material-symbols-outlined text-[19px]">{item.icon}</span>
                    <span className="truncate">{item.label}</span>
                  </span>
                ),
              )}
            </div>
          ))}
        </nav>
        <div className="border-t border-outline-variant/50 p-3">
          <div className="flex items-center gap-2.5 rounded-xl bg-surface-container-low px-2.5 py-2">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-on-primary font-caption-bold text-caption-bold">
              {(user?.name ?? 'A')
                .split(/\s+/)
                .slice(0, 2)
                .map((part) => part[0]?.toUpperCase() ?? '')
                .join('')}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate font-caption-bold text-caption-bold text-on-surface">{user?.name}</p>
              <p className="truncate font-caption text-[11px] text-on-surface-variant">{t('adm.roleAdmin')}</p>
            </div>
            <button
              aria-label={t('adm.signOut')}
              className="material-symbols-outlined flip-rtl shrink-0 rounded-lg p-1 text-[18px] text-on-surface-variant hover:bg-surface-container-high"
              onClick={() => void logout()}
              title={t('adm.signOut')}
              type="button"
            >
              logout
            </button>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-outline-variant/50 bg-surface-container-lowest/95 px-4 backdrop-blur lg:px-6">
          <div className="min-w-0 lg:hidden">{brand}</div>
          <div className="hidden items-center gap-2 lg:flex">
            <span className="inline-flex h-8 items-center gap-1.5 rounded-full border border-outline-variant/60 bg-surface-container-low px-3 font-caption text-[11px] text-on-surface-variant">
              <span className="material-symbols-outlined text-[15px]">schedule</span>
              <span className="ltr-value tabular-nums">{clock}</span>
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
            <span className="hidden h-9 w-9 items-center justify-center rounded-full bg-primary font-caption-bold text-caption-bold text-on-primary lg:flex">
              {(user?.name ?? 'A').slice(0, 1)}
            </span>
          </div>
        </header>

        {/* Phone navigation: the same destinations as the sidebar, scrolling sideways. */}
        <ScrollFadeRow className="no-scrollbar flex gap-1.5 overflow-x-auto border-b border-outline-variant/50 bg-surface-container-lowest px-3 py-2 lg:hidden">
          {groups
            .flatMap((group) => group.items)
            .filter((item) => item.to)
            .map((item) => (
              <NavLink
                className={({ isActive }) =>
                  `inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-3 font-caption-bold text-[11px] ${
                    isActive ? 'bg-primary-container text-on-primary' : 'bg-surface-container-high/70 text-on-surface-variant'
                  }`
                }
                key={item.label}
                to={item.to!}
              >
                <span className="material-symbols-outlined text-[15px]">{item.icon}</span>
                {item.label}
              </NavLink>
            ))}
        </ScrollFadeRow>

        <main className="min-w-0 flex-1">{children}</main>
      </div>
    </div>
  );
}

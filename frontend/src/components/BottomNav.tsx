import { NavLink } from 'react-router-dom';
import { useI18n } from '../lib/i18n';

const TABS = [
  { to: '/', label: 'nav.home', icon: 'home', end: true },
  { to: '/book', label: 'nav.book', icon: 'stethoscope', end: false },
  { to: '/appointments', label: 'nav.appointments', icon: 'calendar_clock', end: false },
  { to: '/records', label: 'nav.records', icon: 'description', end: false },
  { to: '/account', label: 'nav.profile', icon: 'person', end: false },
] as const;

/** Bottom tab bar, taken from the design's five-tab nav. */
export function BottomNav() {
  const { t } = useI18n();
  return (
    <nav className="fixed bottom-0 left-1/2 z-50 w-full max-w-[430px] -translate-x-1/2 pb-safe lg:hidden bg-surface/90 backdrop-blur-xl shadow-[0_-2px_12px_rgba(0,0,0,0.05)]">
      <div className="h-16 px-space-xs grid grid-cols-5 items-center">
        {TABS.map((tab) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            end={tab.end}
            className={({ isActive }) =>
              `flex flex-col items-center justify-center h-12 rounded-xl transition-colors ${
                isActive
                  ? 'text-primary-container font-caption-bold text-caption-bold bg-secondary-container/30'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`
            }
          >
            <span className="material-symbols-outlined text-[22px]">{tab.icon}</span>
            <span className="font-caption text-caption mt-0.5">{t(tab.label)}</span>
          </NavLink>
        ))}
      </div>
    </nav>
  );
}

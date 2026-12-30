import { useEffect, useRef, useState, type ReactNode } from 'react';
import { portraitFor, type Person } from '../lib/portraits';

import { NavLink, Link } from 'react-router-dom';
import { useI18n } from '../lib/i18n';
import { useSession } from '../lib/session';

/**
 * The patient app's chrome.
 *
 * The patient app is a phone layout (405–638px), so below `lg` the screens keep
 * exactly that: the phone column, full-bleed on a handset and a centred 430px card on a
 * tablet. From `lg` up the same screens sit in a desktop app shell: the console's
 * sidebar (same 264px rail, same active pill, same footer identity card) carrying the
 * patient destinations, and the page filling the rest of the window.
 */
export function AppShell({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className="flex min-h-screen w-full bg-surface-container-high/60 lg:bg-surface-container-low">
      <PatientSidebar />
      <div className="flex min-w-0 flex-1 justify-center lg:justify-stretch">
        <div
          className={`relative flex w-full max-w-[430px] flex-col bg-surface shadow-[0_18px_60px_rgba(19,27,46,0.16)] md:my-6 md:min-h-[calc(100vh-3rem)] md:overflow-hidden md:rounded-[32px] lg:my-0 lg:min-h-screen lg:max-w-none lg:overflow-visible lg:rounded-none lg:shadow-none ${className}`}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

type RailItem = { label: string; icon: string; to: string; end?: boolean };

/**
 * The desktop rail. Same construction as the staff console's sidebar so the patient app
 * and the console read as one product: a brand block, letter-spaced group headings,
 * 36px items with a filled teal pill for the current screen, and the signed-in identity
 * pinned to the bottom.
 */
function PatientSidebar() {
  const { t } = useI18n();
  const { user, patient, clinic, logout } = useSession();

  // The sign-in and verification screens are public: no rail until someone is signed in.
  if (!user) return null;

  const groups: { heading: string; items: RailItem[] }[] = [
    {
      heading: t('nav.groupCare'),
      items: [
        { label: t('nav.home'), icon: 'home', to: '/', end: true },
        { label: t('nav.bookLong'), icon: 'stethoscope', to: '/book' },
        { label: t('appts.title'), icon: 'calendar_clock', to: '/appointments' },
        { label: t('records.title'), icon: 'description', to: '/records' },
        { label: t('results.title'), icon: 'lab_profile', to: '/results' },
        { label: t('bills.title'), icon: 'receipt_long', to: '/bills' },
      ],
    },
    {
      heading: t('nav.groupAccount'),
      items: [
        { label: t('acct.title'), icon: 'person', to: '/account' },
        { label: t('home.notifications'), icon: 'notifications', to: '/account/notifications' },
        { label: t('sec.title'), icon: 'shield', to: '/account/security' },
      ],
    },
  ];

  return (
    <aside className="sticky top-0 hidden h-screen w-[264px] shrink-0 flex-col border-e border-outline-variant/50 bg-surface-container-lowest lg:flex">
      <Link className="flex min-w-0 items-center gap-2.5 border-b border-outline-variant/50 px-4 py-3.5" to="/">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-primary text-on-primary">
          <img alt="MedRecords" className="h-10 w-10" src="/images/medrecords-logo-light.svg" />
        </span>
        <div className="min-w-0">
          <p className="truncate font-title-md text-[15px] font-semibold leading-5 text-on-surface">
            {clinic?.name ?? 'MedRecords Clinic'}
          </p>
          <p className="truncate font-caption text-[11px] text-on-surface-variant">{t('nav.portal')}</p>
        </div>
      </Link>

      <nav className="flex-1 overflow-y-auto px-3 py-3">
        {groups.map((group) => (
          <div className="mb-1" key={group.heading}>
            <p className="px-2 pb-1 pt-2 font-caption-bold text-[10px] uppercase tracking-[0.12em] text-on-surface-variant/80">
              {group.heading}
            </p>
            {group.items.map((item) => (
              <NavLink
                className={({ isActive }) =>
                  `mb-0.5 flex h-9 items-center gap-2.5 rounded-lg px-2.5 font-body-md text-body-md transition-colors ${
                    isActive
                      ? 'bg-primary-container font-semibold text-on-primary shadow-[0_1px_3px_rgba(15,118,110,0.28)]'
                      : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'
                  }`
                }
                end={item.end}
                key={item.to}
                to={item.to}
              >
                <span className="material-symbols-outlined text-[19px]">{item.icon}</span>
                <span className="truncate">{item.label}</span>
              </NavLink>
            ))}
          </div>
        ))}
      </nav>

      <div className="border-t border-outline-variant/50 p-3">
        <div className="flex items-center gap-2.5 rounded-xl bg-surface-container-low px-2.5 py-2">
          <PersonAvatar person={{ id: patient?.id, name: user?.name ?? '', gender: patient?.gender }} size={36} />
          <div className="min-w-0 flex-1">
            <p className="truncate font-caption-bold text-caption-bold text-on-surface">{user?.name}</p>
            <p className="truncate font-caption text-[11px] text-on-surface-variant">
              {patient?.medicalRecordNumber ? (
                <span className="ltr-value">{patient.medicalRecordNumber}</span>
              ) : (
                t('nav.portal')
              )}
            </p>
          </div>
          <button
            aria-label={t('nav.signOut')}
            className="material-symbols-outlined flip-rtl shrink-0 rounded-lg p-1 text-[18px] text-on-surface-variant hover:bg-surface-container-high"
            onClick={() => void logout()}
            title={t('nav.signOut')}
            type="button"
          >
            logout
          </button>
        </div>
      </div>
    </aside>
  );
}

export function Avatar({
  name,
  size = 40,
  tone = 'primary',
  className = '',
}: {
  name: string;
  size?: number;
  tone?: 'primary' | 'tertiary';
  className?: string;
}) {
  const initials = name
    .replace(/^(Dr|Prof)\.?\s+/i, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
  const tones =
    tone === 'tertiary'
      ? 'bg-tertiary-fixed text-on-tertiary-fixed'
      : 'bg-secondary-fixed text-primary';
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-caption-bold ${tones} ${className}`}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }}
      aria-hidden="true"
    >
      {initials}
    </span>
  );
}

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center py-16 text-on-surface-variant">
      <span className="material-symbols-outlined animate-spin text-[22px]">progress_activity</span>
      <span className="ml-2 font-caption text-caption">{label}</span>
    </div>
  );
}

export function ErrorNote({ message }: { message: string }) {
  return (
    <div className="flex items-start gap-3 bg-error-container/60 rounded-lg p-3.5">
      <span className="material-symbols-outlined text-[18px] text-error" style={{ fontVariationSettings: "'FILL' 1" }}>
        error
      </span>
      <p className="font-caption text-caption text-on-error-container">{message}</p>
    </div>
  );
}

/**
 * A person's portrait: the licensed demo photo when there is one, initials when there is
 * not (or the file fails to load). `rounded` matches the slot it sits in.
 */
export function PersonAvatar({
  person,
  size = 40,
  rounded = 'full',
  className = '',
}: {
  person: Person;
  size?: number;
  rounded?: 'full' | 'xl';
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const src = portraitFor(person);
  const radius = rounded === 'full' ? 'rounded-full' : 'rounded-xl';
  if (!src || failed) {
    return <Avatar name={person.name} size={size} className={`${radius} ${className}`} />;
  }
  return (
    <img
      alt={person.name}
      className={`object-cover object-top ${radius} ${className}`}
      height={size}
      onError={() => setFailed(true)}
      src={src}
      width={size}
      style={{ width: size, height: size }}
    />
  );
}

/**
 * A single row of chips/filters that scrolls sideways when it overflows, with an
 * edge fade on whichever side still has content so nothing looks cut off.
 * Rule for this project: any filter or chip row that overflows must scroll and
 * must show that it scrolls.
 */
export function ChipRow({ children, className = '' }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: false, end: false });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const max = el.scrollWidth - el.clientWidth;
      setEdges({ start: el.scrollLeft > 4, end: max - el.scrollLeft > 4 });
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => {
      el.removeEventListener('scroll', update);
      observer.disconnect();
    };
  }, [children]);

  return (
    <div className="relative">
      <div ref={ref} className={`flex gap-space-sm overflow-x-auto no-scrollbar px-margin py-space-md pe-10 ${className}`}>
        {children}
      </div>
      {edges.start && (
        <div className="pointer-events-none absolute inset-y-0 start-0 w-8 bg-gradient-to-r from-surface via-surface/70 to-transparent" />
      )}
      {edges.end && (
        <div className="pointer-events-none absolute inset-y-0 end-0 w-14 bg-gradient-to-l from-surface via-surface/80 to-transparent" />
      )}
    </div>
  );
}

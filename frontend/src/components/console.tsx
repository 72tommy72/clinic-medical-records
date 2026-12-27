import { useEffect, useRef, useState, type ReactNode } from 'react';
import { PersonAvatar } from './ui';
import type { Person } from '../lib/portraits';

/**
 * The staff console's design kit.
 *
 * One set of parts used across the console: an overline + title + count pill header, a
 * stat strip of elevated tiles, section cards with an icon chip in the header, a table
 * with a tinted sticky header and a 64px row rhythm, and colour chips that carry state.
 */

export type Tone = 'teal' | 'amber' | 'red' | 'slate' | 'violet' | 'blue' | 'green';

const TONE_CHIP: Record<Tone, string> = {
  teal: 'bg-secondary-container text-primary-container',
  green: 'bg-[#d9f2e6] text-[#0f6b4f]',
  amber: 'bg-[#fdf0d5] text-[#8a5a00]',
  red: 'bg-error-container text-on-error-container',
  slate: 'bg-surface-container-high text-on-surface-variant',
  violet: 'bg-[#e9e4fb] text-[#4b3a86]',
  blue: 'bg-[#dde8fb] text-[#2b4f86]',
};

const TONE_DOT: Record<Tone, string> = {
  teal: 'bg-primary-container',
  green: 'bg-[#0f6b4f]',
  amber: 'bg-[#b47800]',
  red: 'bg-error',
  slate: 'bg-outline',
  violet: 'bg-[#6b56bd]',
  blue: 'bg-[#2b4f86]',
};

const TONE_SOFT: Record<Tone, string> = {
  teal: 'bg-secondary-container/60 text-primary-container',
  green: 'bg-[#d9f2e6] text-[#0f6b4f]',
  amber: 'bg-[#fdf0d5] text-[#8a5a00]',
  red: 'bg-error-container/70 text-on-error-container',
  slate: 'bg-surface-container-high text-on-surface-variant',
  violet: 'bg-[#e9e4fb] text-[#4b3a86]',
  blue: 'bg-[#dde8fb] text-[#2b4f86]',
};

export function StatusChip({ tone = 'slate', children, dot = true }: { tone?: Tone; children: ReactNode; dot?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-caption-bold text-[11px] whitespace-nowrap ${TONE_CHIP[tone]}`}>
      {dot && <span className={`h-1.5 w-1.5 rounded-full ${TONE_DOT[tone]}`} />}
      {children}
    </span>
  );
}

/** A quiet tag: specialities, branches, entity names. */
export function Tag({ children, tone = 'slate' }: { children: ReactNode; tone?: Tone }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 font-caption text-[11px] whitespace-nowrap ${TONE_SOFT[tone]}`}>
      {children}
    </span>
  );
}

export function IconChip({ icon, tone = 'teal', size = 32 }: { icon: string; tone?: Tone; size?: number }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-lg ${TONE_SOFT[tone]}`}
      style={{ width: size, height: size }}
    >
      <span className="material-symbols-outlined" style={{ fontSize: Math.round(size * 0.56) }}>
        {icon}
      </span>
    </span>
  );
}

/** The page header: overline, title with its count, one-line purpose, actions. */
export function PageHeader({
  overline,
  title,
  count,
  subtitle,
  actions,
  children,
}: {
  overline: string;
  title: string;
  count?: string | number;
  subtitle: string;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="border-b border-outline-variant/50 bg-surface-container-lowest px-4 py-4 lg:px-8 lg:py-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 font-caption-bold text-[10px] uppercase tracking-[0.14em] text-primary">
            <span className="material-symbols-outlined text-[14px]">verified</span>
            {overline}
          </p>
          <div className="mt-1 flex items-center gap-2">
            <h1 className="font-title-lg text-title-lg text-on-surface">{title}</h1>
            {count !== undefined && (
              <span className="rounded-full bg-secondary-container/70 px-2 py-0.5 font-caption-bold text-[11px] text-primary-container">{count}</span>
            )}
          </div>
          <p className="mt-0.5 max-w-2xl font-caption text-caption text-on-surface-variant">{subtitle}</p>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </header>
  );
}

export type Stat = { icon: string; label: string; value: string | number; hint?: string; tone?: Tone };

/** The KPI strip: elevated tiles with an icon chip, an overline label and a weighted value. */
export function StatStrip({ items, className = 'grid-cols-2 xl:grid-cols-4' }: { items: Stat[]; className?: string }) {
  return (
    <div className={`grid gap-3 ${className}`}>
      {items.map((item) => (
        <div
          className="rounded-xl border border-outline-variant/50 bg-surface-container-lowest px-3.5 py-3 shadow-[0_1px_2px_rgba(19,27,46,0.05)]"
          key={item.label}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="font-caption-bold text-[10px] uppercase tracking-[0.1em] text-on-surface-variant">{item.label}</p>
              <p className="mt-1 font-title-lg text-[26px] leading-8 font-semibold tabular-nums text-on-surface">{item.value}</p>
            </div>
            <IconChip icon={item.icon} tone={item.tone ?? 'teal'} size={30} />
          </div>
          {item.hint && (
            <p className="mt-1 font-caption text-[11px] leading-4 text-on-surface-variant" title={item.hint}>
              {item.hint}
            </p>
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * A row that scrolls sideways when it overflows, with an edge fade on whichever side
 * still holds content: the same treatment the patient app's chip rows use, so a strip
 * that scrolls says so instead of looking cut off. Works in either writing direction.
 */
export function ScrollFadeRow({ children, className = '' }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLElement>(null);
  const [edges, setEdges] = useState({ start: false, end: false });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const max = el.scrollWidth - el.clientWidth;
      // RTL scrollLeft runs 0 to -max in Chrome, so compare magnitudes.
      const pos = Math.abs(el.scrollLeft);
      setEdges({ start: pos > 4, end: max - pos > 4 });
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
      <nav className={className} ref={ref}>
        {children}
      </nav>
      {edges.start && (
        <div className="pointer-events-none absolute inset-y-0 start-0 w-8 bg-gradient-to-r from-surface-container-lowest via-surface-container-lowest/70 to-transparent" />
      )}
      {edges.end && (
        <div className="pointer-events-none absolute inset-y-0 end-0 w-14 bg-gradient-to-l from-surface-container-lowest via-surface-container-lowest/80 to-transparent" />
      )}
    </div>
  );
}

/** A section card: header row with icon, title, subtitle and a trailing slot, then the body. */
export function SectionCard({
  icon,
  title,
  subtitle,
  trailing,
  children,
  flush = false,
  className = '',
}: {
  icon?: string;
  title?: string;
  subtitle?: string;
  trailing?: ReactNode;
  children: ReactNode;
  flush?: boolean;
  className?: string;
}) {
  return (
    <section className={`overflow-hidden rounded-2xl border border-outline-variant/50 bg-surface-container-lowest shadow-[0_1px_2px_rgba(19,27,46,0.05)] ${className}`}>
      {(title || trailing) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant/50 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            {icon && <IconChip icon={icon} size={30} />}
            <div className="min-w-0">
              {title && <h2 className="truncate font-title-md text-[15px] leading-5 font-semibold text-on-surface">{title}</h2>}
              {subtitle && <p className="font-caption text-[11px] text-on-surface-variant">{subtitle}</p>}
            </div>
          </div>
          {trailing && <div className="flex shrink-0 items-center gap-2">{trailing}</div>}
        </div>
      )}
      <div className={flush ? '' : 'p-4'}>{children}</div>
    </section>
  );
}

/** A search field that belongs to the filter bar, not to the page. */
export function SearchField({
  value,
  onChange,
  placeholder,
  className = '',
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  className?: string;
}) {
  return (
    <label className={`relative flex h-10 items-center gap-2 rounded-xl border border-outline-variant/60 bg-surface-container-lowest px-3 focus-within:border-primary/60 ${className}`}>
      <span className="material-symbols-outlined text-[18px] text-on-surface-variant">search</span>
      <input
        className="min-w-0 flex-1 bg-transparent font-body-md text-body-md text-on-surface outline-none placeholder:text-on-surface-variant/70"
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        value={value}
      />
      {value && (
        <button
          aria-label="clear"
          className="material-symbols-outlined text-[18px] text-on-surface-variant"
          onClick={() => onChange('')}
          type="button"
        >
          close
        </button>
      )}
    </label>
  );
}

export function Select({
  value,
  onChange,
  children,
  ariaLabel,
  className = '',
}: {
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <div className={`relative inline-flex h-10 items-center rounded-xl border border-outline-variant/60 bg-surface-container-lowest ${className}`}>
      <select
        aria-label={ariaLabel}
        className="h-full w-full appearance-none rounded-xl bg-transparent ps-3 pe-8 font-body-md text-body-md text-on-surface outline-none"
        onChange={(event) => onChange(event.target.value)}
        value={value}
      >
        {children}
      </select>
      <span className="material-symbols-outlined pointer-events-none absolute end-2 text-[18px] text-on-surface-variant">expand_more</span>
    </div>
  );
}

/** Filter chips with counts. */
export function FilterChips<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string; count?: number }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 font-caption-bold text-[11px] transition-colors ${
              active
                ? 'bg-primary-container text-on-primary shadow-[0_1px_2px_rgba(15,118,110,0.3)]'
                : 'bg-surface-container-high/70 text-on-surface-variant hover:bg-surface-container-high'
            }`}
            key={option.value}
            onClick={() => onChange(option.value)}
            type="button"
          >
            {option.label}
            {option.count !== undefined && (
              <span className={`rounded-full px-1.5 text-[10px] tabular-nums ${active ? 'bg-white/20' : 'bg-surface-container-lowest text-on-surface-variant'}`}>
                {option.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** A name cell: portrait (or initials), the name, and one quiet line under it. */
export function PersonCell({
  person,
  name,
  meta,
  size = 36,
  trailing,
}: {
  person: Person;
  name: string;
  meta?: ReactNode;
  size?: number;
  trailing?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <PersonAvatar person={person} size={size} />
      <div className="min-w-0">
        <p className="font-body-md text-body-md font-semibold text-on-surface">{name}</p>
        {meta && <div className="font-caption text-[11px] text-on-surface-variant">{meta}</div>}
      </div>
      {trailing}
    </div>
  );
}

/** Table shell: tinted sticky header, 64px rows, hover, and a scroll container with a visible edge. */
export function TableWrap({ children, minWidth = 900 }: { children: ReactNode; minWidth?: number }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse" style={{ minWidth }}>
        {children}
      </table>
    </div>
  );
}

export function THead({ columns }: { columns: { key: string; label: string; align?: 'end' }[] }) {
  return (
    <thead className="sticky top-0 z-10">
      <tr className="bg-surface-container-low">
        {columns.map((column) => (
          <th
            className={`whitespace-nowrap border-y border-outline-variant/50 px-4 py-2.5 font-caption-bold text-[10px] uppercase tracking-[0.1em] text-on-surface-variant ${
              column.align === 'end' ? 'text-end' : 'text-start'
            }`}
            key={column.key}
          >
            {column.label}
          </th>
        ))}
      </tr>
    </thead>
  );
}

export function TRow({ children, onClick }: { children: ReactNode; onClick?: () => void }) {
  return (
    <tr
      className={`group border-b border-outline-variant/40 transition-colors hover:bg-surface-container-low/70 ${onClick ? 'cursor-pointer' : ''}`}
      onClick={onClick}
    >
      {children}
    </tr>
  );
}

export function TD({ children, align = 'start', className = '' }: { children: ReactNode; align?: 'start' | 'end'; className?: string }) {
  return <td className={`px-4 py-3 align-middle ${align === 'end' ? 'text-end' : 'text-start'} ${className}`}>{children}</td>;
}

/** Icons that point somewhere mirror in Arabic; the rest keep their shape. */
const MIRRORED_ICONS = new Set([
  'arrow_back',
  'arrow_forward',
  'arrow_back_ios_new',
  'arrow_forward_ios',
  'chevron_left',
  'chevron_right',
  'navigate_next',
  'navigate_before',
  'logout',
  'undo',
  'redo',
]);

/** An icon inside a button, mirrored when it points a direction. */
export function ButtonIcon({ name }: { name: string }) {
  return (
    <span
      className={`material-symbols-outlined text-[18px]${MIRRORED_ICONS.has(name) ? ' flip-rtl' : ''}`}
      aria-hidden="true"
    >
      {name}
    </span>
  );
}

/** A row action: an icon that only gains weight on hover. */
export function RowAction({
  icon,
  label,
  onClick,
  href,
  danger = false,
}: {
  icon: string;
  label: string;
  onClick?: () => void;
  href?: string;
  /** A destructive row action: reads red on hover so it is never mistaken for the safe one. */
  danger?: boolean;
}) {
  const className = danger
    ? 'inline-flex h-8 w-8 items-center justify-center rounded-lg text-on-surface-variant transition-colors hover:bg-error-container hover:text-on-error-container'
    : 'inline-flex h-8 w-8 items-center justify-center rounded-lg text-on-surface-variant transition-colors hover:bg-surface-container-high hover:text-primary';
  if (href) {
    return (
      <a aria-label={label} className={className} href={href} title={label}>
        <ButtonIcon name={icon} />
      </a>
    );
  }
  return (
    <button aria-label={label} className={className} onClick={onClick} title={label} type="button">
      <ButtonIcon name={icon} />
    </button>
  );
}

/** A primary action in the header. */
export function PrimaryButton({
  icon,
  children,
  onClick,
  href,
  disabled = false,
  tone = 'primary',
}: {
  icon: string;
  children: ReactNode;
  onClick?: () => void;
  href?: string;
  disabled?: boolean;
  /** `danger` marks a destructive commit (cancel, close, delete): solid error red, never the brand green. */
  tone?: 'primary' | 'danger';
}) {
  const className =
    tone === 'danger'
      ? `inline-flex h-10 items-center gap-1.5 rounded-xl bg-error px-3.5 font-caption-bold text-caption-bold text-on-error shadow-[0_1px_3px_rgba(186,26,26,0.35)] transition-colors hover:bg-error/90 ${
          disabled ? 'cursor-not-allowed opacity-50 hover:bg-error' : ''
        }`
      : `inline-flex h-10 items-center gap-1.5 rounded-xl bg-primary-container px-3.5 font-caption-bold text-caption-bold text-on-primary shadow-[0_1px_3px_rgba(15,118,110,0.35)] transition-colors hover:bg-primary ${
          disabled ? 'cursor-not-allowed opacity-50 hover:bg-primary-container' : ''
        }`;
  if (href) {
    return (
      <a className={className} href={href}>
        <ButtonIcon name={icon} />
        {children}
      </a>
    );
  }
  return (
    <button className={className} disabled={disabled} onClick={onClick} type="button">
      <ButtonIcon name={icon} />
      {children}
    </button>
  );
}

export function GhostButton({ icon, children, onClick, href }: { icon: string; children: ReactNode; onClick?: () => void; href?: string }) {
  const className =
    'inline-flex h-10 items-center gap-1.5 rounded-xl border border-outline-variant/60 bg-surface-container-lowest px-3 font-caption-bold text-caption-bold text-on-surface transition-colors hover:bg-surface-container-low';
  if (href) {
    return (
      <a className={className} href={href}>
        <ButtonIcon name={icon} />
        {children}
      </a>
    );
  }
  return (
    <button className={className} onClick={onClick} type="button">
      <ButtonIcon name={icon} />
      {children}
    </button>
  );
}

/** Designed empty state: it says what would be here and offers the way forward. */
export function EmptyState({ icon, title, body, action }: { icon: string; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-surface-container-high/70">
        <span className="material-symbols-outlined text-[26px] text-on-surface-variant">{icon}</span>
      </span>
      <p className="mt-3 font-title-md text-[15px] font-semibold text-on-surface">{title}</p>
      {body ? <p className="mt-1 max-w-sm font-caption text-caption text-on-surface-variant">{body}</p> : null}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/** Designed error state: what failed, and the retry. */
export function ErrorState({ message, retry, retryLabel }: { message: string; retry?: () => void; retryLabel: string }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-error-container">
        <span className="material-symbols-outlined text-[26px] text-error">error</span>
      </span>
      <p className="mt-3 font-title-md text-[15px] font-semibold text-on-surface">{message}</p>
      {retry && (
        <button className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary-container px-3 font-caption-bold text-caption-bold text-on-primary" onClick={retry} type="button">
          <span className="material-symbols-outlined text-[16px]">refresh</span>
          {retryLabel}
        </button>
      )}
    </div>
  );
}

/** Designed loading state: the table's own shape, breathing. */
export function SkeletonRows({ rows = 6, columns = 5 }: { rows?: number; columns?: number }) {
  return (
    <div className="divide-y divide-outline-variant/40">
      {Array.from({ length: rows }).map((_, rowIndex) => (
        <div className="flex items-center gap-4 px-4 py-3.5" key={rowIndex}>
          <div className="h-9 w-9 shrink-0 animate-pulse rounded-full bg-surface-container-high" />
          {Array.from({ length: columns }).map((__, columnIndex) => (
            <div
              className="h-3 animate-pulse rounded-full bg-surface-container-high"
              key={columnIndex}
              style={{ width: columnIndex === 0 ? '28%' : `${Math.max(10, 22 - columnIndex * 3)}%` }}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

export function Pagination({
  page,
  totalPages,
  summary,
  onPage,
}: {
  page: number;
  totalPages: number;
  summary: string;
  onPage: (page: number) => void;
}) {
  const pages: (number | '…')[] = [];
  const push = (value: number | '…') => {
    if (pages[pages.length - 1] !== value) pages.push(value);
  };
  for (let index = 1; index <= totalPages; index += 1) {
    if (index === 1 || index === totalPages || Math.abs(index - page) <= 1) push(index);
    else push('…');
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-outline-variant/50 px-4 py-2.5">
      <p className="font-caption text-[11px] text-on-surface-variant">{summary}</p>
      <div className="flex items-center gap-1">
        <button
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-on-surface-variant transition-colors hover:bg-surface-container-high disabled:opacity-40"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
          type="button"
        >
          <span className="material-symbols-outlined flip-rtl text-[18px]">chevron_left</span>
        </button>
        {pages.map((item, index) =>
          item === '…' ? (
            <span className="px-1 font-caption text-[11px] text-on-surface-variant" key={`gap-${index}`}>
              …
            </span>
          ) : (
            <button
              className={`inline-flex h-8 min-w-8 items-center justify-center rounded-lg px-2 font-caption-bold text-[11px] tabular-nums ${
                item === page ? 'bg-primary-container text-on-primary' : 'text-on-surface hover:bg-surface-container-high'
              }`}
              key={item}
              onClick={() => onPage(item)}
              type="button"
            >
              {item}
            </button>
          ),
        )}
        <button
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-on-surface-variant transition-colors hover:bg-surface-container-high disabled:opacity-40"
          disabled={page >= totalPages}
          onClick={() => onPage(page + 1)}
          type="button"
        >
          <span className="material-symbols-outlined flip-rtl text-[18px]">chevron_right</span>
        </button>
      </div>
    </div>
  );
}

/** A label/value pair for detail panels, in the console's quiet register. */
export function Detail({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="font-caption-bold text-[10px] uppercase tracking-[0.1em] text-on-surface-variant">{label}</p>
      <p className="mt-0.5 truncate font-body-md text-body-md text-on-surface">{value}</p>
    </div>
  );
}

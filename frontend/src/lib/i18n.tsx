import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { en } from '../locales/en';
import { ar } from '../locales/ar';

export const LOCALES = ['ar', 'en'] as const;
export type Locale = (typeof LOCALES)[number];

/**
 * Arabic is the product default. It is switched on once every built screen is
 * translated; until then the app opens in English so no screen is half-translated.
 */
export const DEFAULT_LOCALE: Locale = 'en';

const STORAGE_KEY = 'med.locale';
const dictionaries = { ar, en } as const;

type Vars = Record<string, string | number>;

type LocaleValue = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  dir: 'rtl' | 'ltr';
  t: (key: keyof typeof en, vars?: Vars) => string;
};

const LocaleContext = createContext<LocaleValue | null>(null);

function stored(): Locale {
  const value = localStorage.getItem(STORAGE_KEY);
  return LOCALES.includes(value as Locale) ? (value as Locale) : DEFAULT_LOCALE;
}

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(stored);
  const dir = locale === 'ar' ? 'rtl' : 'ltr';

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = dir;
  }, [locale, dir]);

  const value = useMemo<LocaleValue>(() => {
    const t = (key: keyof typeof en, vars?: Vars) => {
      const template = dictionaries[locale][key] ?? en[key] ?? String(key);
      if (!vars) return template;
      return Object.entries(vars).reduce((out, [name, val]) => out.replaceAll(`{${name}}`, String(val)), template);
    };
    const setLocale = (next: Locale) => {
      localStorage.setItem(STORAGE_KEY, next);
      setLocaleState(next);
    };
    return { locale, setLocale, dir, t };
  }, [locale, dir]);

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useI18n() {
  const value = useContext(LocaleContext);
  if (!value) throw new Error('useI18n must be used inside LocaleProvider');
  return value;
}

/** Number, date and money formatting that follows the chosen language. */
export function useFormatters() {
  const { locale, t } = useI18n();
  const tag = locale === 'ar' ? 'ar-EG' : 'en-GB';
  // Latin digits in Arabic too: Egyptian clinic apps print numbers this way, and it
  // keeps values like 134/74 readable next to Latin units such as mmHg.
  const latn = locale === 'ar' ? { numberingSystem: 'latn' as const } : {};
  return useMemo(
    () => ({
      number: (value: number, options: Intl.NumberFormatOptions = {}) =>
        new Intl.NumberFormat(tag, { ...latn, ...options }).format(value),
      date: (iso: string | null | undefined, options: Intl.DateTimeFormatOptions = {}) =>
        iso ? new Intl.DateTimeFormat(tag, { ...latn, ...options }).format(new Date(iso)) : '—',
      money: (minorUnits: number, currency = 'EGP') =>
        new Intl.NumberFormat(tag, { ...latn, style: 'currency', currency }).format(minorUnits / 100),
      shortDate: (iso: string | null | undefined) =>
        iso ? new Intl.DateTimeFormat(tag, { ...latn, day: '2-digit', month: 'short' }).format(new Date(iso)) : '—',
      weekdayDate: (iso: string | null | undefined) =>
        iso
          ? new Intl.DateTimeFormat(tag, { ...latn, weekday: 'short', day: '2-digit', month: 'short' }).format(new Date(iso))
          : '—',
      time: (iso: string | null | undefined) =>
        iso
          ? new Intl.DateTimeFormat(tag, { ...latn, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso))
          : '—',
      relativeDay: (iso: string) => {
        const startOf = (d: Date) =>
          new Date(
            new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d) +
              'T00:00:00',
          ).getTime();
        const days = Math.round((startOf(new Date(iso)) - startOf(new Date())) / 86_400_000);
        if (days === 0) return t('common.today');
        if (days === 1) return t('common.tomorrow');
        if (days === -1) return t('common.yesterday');
        return days > 1 ? t('common.inDays', { days }) : t('common.daysAgo', { days: Math.abs(days) });
      },
    }),
    [tag, locale, t],
  );
}

import type { Lang } from './i18n';

/** Digits after the decimal point for an ISO 4217 currency (EGP 2, JPY 0, KWD 3). */
export function currencyDecimals(currency: string): number {
  return (
    new Intl.NumberFormat('en', {
      style: 'currency',
      currency,
    }).resolvedOptions().maximumFractionDigits ?? 2
  );
}

/** 35000 (minor units) → "EGP 350.00" / "٣٥٠٫٠٠ ج.م.‏" with Western digits in Arabic. */
export function formatMoney(
  minor: number,
  currency: string,
  lang: Lang,
): string {
  const decimals = currencyDecimals(currency);
  return new Intl.NumberFormat(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', {
    style: 'currency',
    currency,
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(minor / 10 ** decimals);
}

/** Largest amount accepted in one field (1,000,000.00 in a two-decimal currency). */
export const MAX_AMOUNT = 100_000_000;

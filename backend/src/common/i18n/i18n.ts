import { DateTime } from 'luxon';

/** Languages the clinic's emails and text messages are written in. */
export type Lang = 'en' | 'ar';

export function toLang(value: unknown, fallback: Lang): Lang {
  return value === 'ar' || value === 'en' ? value : fallback;
}

/**
 * "Tuesday 14 October 2026, 10:30" / "الثلاثاء 14 أكتوبر 2026، الساعة 10:30" in the
 * clinic's timezone. Arabic keeps Western digits so times read the same in every app.
 */
export function formatDateTime(date: Date, zone: string, lang: Lang): string {
  const local = DateTime.fromJSDate(date, { zone });
  return lang === 'ar'
    ? local
        .setLocale('ar-EG-u-nu-latn')
        .toFormat("cccc d LLLL yyyy، 'الساعة' HH:mm")
    : local.setLocale('en-GB').toFormat('cccc d LLLL yyyy, HH:mm');
}

/** "14 October 2026" / "14 أكتوبر 2026" in the clinic's timezone (Western digits). */
/** The clock time on its own, in the clinic's timezone ("14:32"). */
export function formatTime(date: Date, zone: string): string {
  return DateTime.fromJSDate(date, { zone }).toFormat('HH:mm');
}

export function formatDate(date: Date, zone: string, lang: Lang): string {
  const local = DateTime.fromJSDate(date, { zone });
  return lang === 'ar'
    ? local.setLocale('ar-EG-u-nu-latn').toFormat('d LLLL yyyy')
    : local.setLocale('en-GB').toFormat('d LLLL yyyy');
}

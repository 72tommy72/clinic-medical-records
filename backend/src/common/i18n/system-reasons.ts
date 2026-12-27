import type { Lang } from './i18n';

/**
 * Reasons the clinic's system writes on its own (a cancellation with no reason typed).
 * They are stored in English, like typed reasons, and shown in the recipient's language.
 */
export const SYSTEM_REASON = {
  doctorUnavailable: 'The doctor is not available at this time',
  doctorLeft: 'The doctor is no longer available',
  clinicCancelled: 'Cancelled by the clinic',
  clinicClosed: 'The clinic is closed on this day',
  scheduleChanged: "The doctor's working hours changed",
  rescheduled: 'Rescheduled to another time',
} as const;

const ARABIC: Record<string, string> = {
  [SYSTEM_REASON.doctorUnavailable]: 'الطبيب غير متاح في هذا الموعد',
  [SYSTEM_REASON.doctorLeft]: 'الطبيب لم يعد متاحًا',
  [SYSTEM_REASON.clinicCancelled]: 'ألغته العيادة',
  [SYSTEM_REASON.clinicClosed]: 'العيادة مغلقة في هذا اليوم',
  [SYSTEM_REASON.scheduleChanged]: 'تغيّرت مواعيد عمل الطبيب',
  [SYSTEM_REASON.rescheduled]: 'تم تحويله إلى موعد آخر',
};

/** A system reason in the recipient's language; typed reasons are shown as written. */
export function localizeReason(
  reason: string | null | undefined,
  lang: Lang,
): string | null {
  if (!reason) return null;
  return lang === 'ar' ? (ARABIC[reason] ?? reason) : reason;
}

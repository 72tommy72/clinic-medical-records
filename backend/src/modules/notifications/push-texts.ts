import type { Lang } from '../../common/i18n/i18n';

/**
 * Push notification titles and bodies. Lock screens show them to anyone holding the
 * phone, so they name the doctor and the time at most — never a diagnosis or result.
 */
export const pushText = {
  booked: (lang: Lang, v: { doctorName: string; when: string }) =>
    lang === 'ar'
      ? { title: 'تم تأكيد موعدك', body: `د. ${v.doctorName}، ${v.when}` }
      : {
          title: 'Appointment confirmed',
          body: `Dr. ${v.doctorName}, ${v.when}`,
        },
  cancelled: (lang: Lang, v: { doctorName: string; when: string }) =>
    lang === 'ar'
      ? { title: 'تم إلغاء موعدك', body: `د. ${v.doctorName}، ${v.when}` }
      : {
          title: 'Appointment cancelled',
          body: `Dr. ${v.doctorName}, ${v.when}`,
        },
  placeChanged: (
    lang: Lang,
    v: { doctorName: string; when: string; branchName: string },
  ) =>
    lang === 'ar'
      ? {
          title: 'تغيّر مكان موعدك',
          body: `د. ${v.doctorName}، ${v.when} — فرع ${v.branchName}`,
        }
      : {
          title: 'New location',
          body: `Dr. ${v.doctorName}, ${v.when} — now at ${v.branchName}`,
        },
  rescheduled: (lang: Lang, v: { doctorName: string; when: string }) =>
    lang === 'ar'
      ? {
          title: 'تم تغيير موعدك',
          body: `د. ${v.doctorName}، الموعد الجديد ${v.when}`,
        }
      : {
          title: 'Appointment moved',
          body: `Dr. ${v.doctorName}, now ${v.when}`,
        },
  reminder: (lang: Lang, v: { doctorName: string; when: string }) =>
    lang === 'ar'
      ? { title: 'تذكير بموعدك', body: `د. ${v.doctorName}، ${v.when}` }
      : {
          title: 'Appointment reminder',
          body: `Dr. ${v.doctorName}, ${v.when}`,
        },
  paymentReceived: (lang: Lang, v: { amount: string; number: string }) =>
    lang === 'ar'
      ? {
          title: 'تم استلام الدفعة',
          body: `${v.amount} للفاتورة ${v.number}`,
        }
      : {
          title: 'Payment received',
          body: `${v.amount} for invoice ${v.number}`,
        },
  balanceDue: (lang: Lang, v: { amount: string; number: string }) =>
    lang === 'ar'
      ? { title: 'مبلغ مستحق', body: `${v.amount} على الفاتورة ${v.number}` }
      : { title: 'Amount due', body: `${v.amount} on invoice ${v.number}` },
  resultsReady: (lang: Lang) =>
    lang === 'ar'
      ? { title: 'نتائجك جاهزة', body: 'افتح التطبيق لعرضها.' }
      : { title: 'Your results are ready', body: 'Open the app to view them.' },
  refunded: (lang: Lang, v: { amount: string; number: string }) =>
    lang === 'ar'
      ? { title: 'تم رد مبلغ', body: `${v.amount} من الفاتورة ${v.number}` }
      : { title: 'Refund', body: `${v.amount} from invoice ${v.number}` },
  voided: (lang: Lang, v: { number: string }) =>
    lang === 'ar'
      ? { title: 'تم إلغاء فاتورة', body: `الفاتورة ${v.number}` }
      : { title: 'Invoice cancelled', body: `Invoice ${v.number}` },
};

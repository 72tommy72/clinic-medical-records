import type { Lang } from '../../common/i18n/i18n';
import { escapeHtml } from '../../common/utils/escape.util';
import type { MailMessage } from './mail.service';

type Template = Omit<MailMessage, 'to'>;

const UI: Record<
  Lang,
  { dir: 'ltr' | 'rtl'; font: string; ignore: string; align: string }
> = {
  en: {
    dir: 'ltr',
    font: 'Segoe UI,Tahoma,Arial,sans-serif',
    ignore: 'If you did not expect this email, you can ignore it.',
    align: 'left',
  },
  ar: {
    dir: 'rtl',
    font: 'Tahoma,Segoe UI,Arial,sans-serif',
    ignore: 'إذا لم تكن تتوقع هذه الرسالة، يمكنك تجاهلها.',
    align: 'right',
  },
};

function layout(
  lang: Lang,
  clinicName: string,
  title: string,
  bodyHtml: string,
): string {
  const ui = UI[lang];
  return `<!DOCTYPE html>
<html lang="${lang}" dir="${ui.dir}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:24px;background:#f4f6f8;font-family:${ui.font};color:#1f2933;direction:${ui.dir};text-align:${ui.align};">
  <table role="presentation" width="100%" dir="${ui.dir}" style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:12px;padding:32px;">
    <tr><td style="font-size:14px;color:#52606d;padding-bottom:8px;">${escapeHtml(clinicName)}</td></tr>
    <tr><td><h1 style="font-size:22px;margin:0 0 16px;">${escapeHtml(title)}</h1></td></tr>
    <tr><td style="font-size:15px;line-height:1.7;">${bodyHtml}</td></tr>
    <tr><td style="font-size:12px;color:#7b8794;padding-top:24px;">${escapeHtml(ui.ignore)}</td></tr>
  </table>
</body>
</html>`;
}

const p = (text: string) => `<p>${escapeHtml(text)}</p>`;

const button = (href: string, label: string) =>
  `<p style="margin:24px 0;"><a href="${escapeHtml(href)}" style="background:#0f766e;color:#ffffff;padding:12px 20px;border-radius:8px;text-decoration:none;display:inline-block;">${escapeHtml(label)}</a></p>`;

const codeBlock = (code: string) =>
  `<p dir="ltr" style="font-size:28px;letter-spacing:6px;font-weight:bold;margin:24px 0;">${escapeHtml(code)}</p>`;

/** Builds the three parts from the same paragraphs, so HTML and text never drift apart. */
function render(
  lang: Lang,
  clinicName: string,
  subject: string,
  title: string,
  blocks: Array<
    string | { button: { href: string; label: string } } | { code: string }
  >,
): Template {
  const html = blocks
    .map((b) =>
      typeof b === 'string'
        ? p(b)
        : 'button' in b
          ? button(b.button.href, b.button.label)
          : codeBlock(b.code),
    )
    .join('');
  const text = blocks
    .map((b) =>
      typeof b === 'string'
        ? b
        : 'button' in b
          ? `${b.button.label}: ${b.button.href}`
          : b.code,
    )
    .join('\n\n');
  return {
    subject,
    html: layout(lang, clinicName, title, html),
    text,
  };
}

const hello = (lang: Lang, name: string) =>
  lang === 'ar' ? `مرحبًا ${name}،` : `Hello ${name},`;

const dr = (lang: Lang, name: string) =>
  lang === 'ar' ? `د. ${name}` : `Dr. ${name}`;

// ── Account emails ────────────────────────────────────────────────────────────

export function confirmEmailTemplate(
  lang: Lang,
  v: { clinicName: string; name: string; link: string; hours: number },
): Template {
  if (lang === 'ar') {
    return render(
      lang,
      v.clinicName,
      `${v.clinicName}: تأكيد بريدك الإلكتروني`,
      'تأكيد البريد الإلكتروني',
      [
        hello(lang, v.name),
        'من فضلك أكّد بريدك الإلكتروني لتفعيل حسابك.',
        { button: { href: v.link, label: 'تأكيد البريد الإلكتروني' } },
        `ينتهي هذا الرابط خلال ${v.hours} ساعة.`,
      ],
    );
  }
  return render(
    lang,
    v.clinicName,
    `${v.clinicName}: confirm your email`,
    'Confirm your email address',
    [
      hello(lang, v.name),
      'Confirm your email address to activate your account.',
      { button: { href: v.link, label: 'Confirm email' } },
      `This link expires in ${v.hours} hours.`,
    ],
  );
}

export function passwordResetTemplate(
  lang: Lang,
  v: { clinicName: string; name: string; code: string; minutes: number },
): Template {
  if (lang === 'ar') {
    return render(
      lang,
      v.clinicName,
      `${v.clinicName}: رمز إعادة تعيين كلمة المرور`,
      'رمز إعادة تعيين كلمة المرور',
      [
        hello(lang, v.name),
        'استخدم هذا الرمز لإعادة تعيين كلمة المرور:',
        { code: v.code },
        `ينتهي الرمز خلال ${v.minutes} دقيقة ويمكن استخدامه مرة واحدة فقط.`,
      ],
    );
  }
  return render(
    lang,
    v.clinicName,
    `${v.clinicName}: password reset code`,
    'Your password reset code',
    [
      hello(lang, v.name),
      'Use this code to reset your password:',
      { code: v.code },
      `It expires in ${v.minutes} minutes and can be used once.`,
    ],
  );
}

export type InviteRole =
  | 'doctor'
  | 'receptionist'
  | 'patient'
  | 'admin'
  | 'lab';

/** Sent when staff create an account: the owner chooses a password with the code. */
export function accountInviteTemplate(
  lang: Lang,
  v: {
    clinicName: string;
    name: string;
    email: string;
    code: string;
    hours: number;
    role: InviteRole;
  },
): Template {
  if (lang === 'ar') {
    const title = {
      doctor: 'حسابك كطبيب جاهز',
      receptionist: 'حسابك في الاستقبال جاهز',
      patient: 'حسابك كمريض جاهز',
      admin: 'حسابك كمدير للنظام جاهز',
      lab: 'حسابك في المعمل جاهز',
    }[v.role];
    return render(lang, v.clinicName, `${v.clinicName}: ${title}`, title, [
      hello(lang, v.role === 'doctor' ? dr(lang, v.name) : v.name),
      `أنشأت ${v.clinicName} حسابًا لك (${v.email}). اختر كلمة المرور باستخدام هذا الرمز من شاشة "إعادة تعيين كلمة المرور":`,
      { code: v.code },
      `ينتهي الرمز خلال ${v.hours} ساعة.`,
      ...(v.role === 'patient'
        ? ['بعدها يمكنك تسجيل الدخول لمتابعة مواعيدك وسجلك الطبي.']
        : []),
    ]);
  }
  const title = {
    doctor: 'Your doctor account is ready',
    receptionist: 'Your front-desk account is ready',
    patient: 'Your patient account is ready',
    admin: 'Your administrator account is ready',
    lab: 'Your lab account is ready',
  }[v.role];
  return render(lang, v.clinicName, `${v.clinicName}: ${title}`, title, [
    hello(lang, v.role === 'doctor' ? dr(lang, v.name) : v.name),
    `${v.clinicName} created an account for you (${v.email}). Choose your password with this code on the "Reset password" screen:`,
    { code: v.code },
    `The code expires in ${v.hours} hours.`,
    ...(v.role === 'patient'
      ? ['You can then sign in to follow your appointments and records.']
      : []),
  ]);
}

/** Someone tried to register an email that already has an account. */
export function accountExistsTemplate(
  lang: Lang,
  v: { clinicName: string; name: string },
): Template {
  if (lang === 'ar') {
    return render(
      lang,
      v.clinicName,
      `${v.clinicName}: لديك حساب بالفعل`,
      'لديك حساب بالفعل',
      [
        hello(lang, v.name),
        'حاول شخص ما إنشاء حساب جديد بهذا البريد الإلكتروني، وهو مسجّل لدينا بالفعل. إن كنت أنت، سجّل الدخول بكلمة المرور، أو استخدم "نسيت كلمة المرور" لاختيار كلمة جديدة.',
        'لم يتغير أي شيء في حسابك.',
      ],
    );
  }
  return render(
    lang,
    v.clinicName,
    `${v.clinicName}: you already have an account`,
    'You already have an account',
    [
      hello(lang, v.name),
      'Someone tried to register a new account with this email address, which already has an account. If it was you, sign in with your password, or use "Forgot password" to choose a new one.',
      'Your account has not been changed.',
    ],
  );
}

/** Security notice after two-factor authentication is turned on or off. */
export function twoFactorChangedTemplate(
  lang: Lang,
  v: { clinicName: string; name: string; enabled: boolean },
): Template {
  if (lang === 'ar') {
    const state = v.enabled ? 'تفعيل' : 'إيقاف';
    return render(
      lang,
      v.clinicName,
      `${v.clinicName}: تم ${state} التحقق بخطوتين`,
      `تم ${state} التحقق بخطوتين`,
      [
        hello(lang, v.name),
        `تم ${state} التحقق بخطوتين لحسابك.`,
        'إذا لم تقم بذلك، أعد تعيين كلمة المرور فورًا وتواصل مع العيادة.',
      ],
    );
  }
  const state = v.enabled ? 'turned on' : 'turned off';
  return render(
    lang,
    v.clinicName,
    `${v.clinicName}: two-factor authentication ${state}`,
    `Two-factor authentication ${state}`,
    [
      hello(lang, v.name),
      `Two-factor authentication was ${state} for your account.`,
      "If this wasn't you, reset your password now and contact the clinic.",
    ],
  );
}

/** Sent to the OLD address when the clinic changes an account's sign-in email. */
export function emailChangedTemplate(
  lang: Lang,
  v: { clinicName: string; name: string; newEmail: string },
): Template {
  if (lang === 'ar') {
    return render(
      lang,
      v.clinicName,
      `${v.clinicName}: تم تغيير بريد تسجيل الدخول`,
      'تم تغيير بريد تسجيل الدخول',
      [
        hello(lang, v.name),
        `غيّرت العيادة البريد الإلكتروني الذي تسجّل به الدخول إلى ${v.newEmail}، وتم تسجيل خروجك من كل الأجهزة.`,
        'إذا لم تطلب ذلك، تواصل مع العيادة فورًا.',
      ],
    );
  }
  return render(
    lang,
    v.clinicName,
    `${v.clinicName}: your sign-in email was changed`,
    'Your sign-in email was changed',
    [
      hello(lang, v.name),
      `The clinic changed the email you sign in with to ${v.newEmail}, and you were signed out on every device.`,
      "If you didn't ask for this, contact the clinic right away.",
    ],
  );
}

// ── Appointment emails ────────────────────────────────────────────────────────

/** "Place: Nasr City branch — 12 Abbas El Akkad St." when the appointment has a branch. */
const place = (lang: Lang, location: string | null | undefined) =>
  location
    ? [lang === 'ar' ? `المكان: ${location}` : `Place: ${location}`]
    : [];

export function appointmentReminderTemplate(
  lang: Lang,
  v: {
    clinicName: string;
    name: string;
    doctorName: string;
    when: string;
    location?: string | null;
  },
): Template {
  if (lang === 'ar') {
    return render(
      lang,
      v.clinicName,
      `${v.clinicName}: تذكير بموعدك يوم ${v.when}`,
      'تذكير بموعدك',
      [
        hello(lang, v.name),
        `نذكّرك بموعدك مع ${dr(lang, v.doctorName)} يوم ${v.when}.`,
        ...place(lang, v.location),
        'إذا لم تتمكن من الحضور، من فضلك ألغِ الموعد من حسابك ليتمكن مريض آخر من الحجز.',
      ],
    );
  }
  return render(
    lang,
    v.clinicName,
    `${v.clinicName}: your appointment on ${v.when}`,
    'Appointment reminder',
    [
      hello(lang, v.name),
      `This is a reminder of your appointment with ${dr(lang, v.doctorName)} on ${v.when}.`,
      ...place(lang, v.location),
      "If you can't make it, please cancel it from your account so another patient can take the slot.",
    ],
  );
}

export function appointmentBookedTemplate(
  lang: Lang,
  v: {
    clinicName: string;
    name: string;
    doctorName: string;
    when: string;
    cutoffHours: number;
    location?: string | null;
  },
): Template {
  if (lang === 'ar') {
    return render(
      lang,
      v.clinicName,
      `${v.clinicName}: تم تأكيد موعدك يوم ${v.when}`,
      'تم تأكيد موعدك',
      [
        hello(lang, v.name),
        `تم تأكيد موعدك مع ${dr(lang, v.doctorName)} يوم ${v.when}.`,
        ...place(lang, v.location),
        `يمكنك إلغاء الموعد أو تغييره من حسابك حتى ${v.cutoffHours} ساعة قبل موعده.`,
      ],
    );
  }
  return render(
    lang,
    v.clinicName,
    `${v.clinicName}: appointment confirmed for ${v.when}`,
    'Your appointment is confirmed',
    [
      hello(lang, v.name),
      `Your appointment with ${dr(lang, v.doctorName)} is confirmed for ${v.when}.`,
      ...place(lang, v.location),
      `You can cancel or reschedule it from your account up to ${v.cutoffHours} hours before it starts.`,
    ],
  );
}

export function appointmentCancelledTemplate(
  lang: Lang,
  v: {
    clinicName: string;
    name: string;
    doctorName: string;
    when: string;
    reason: string | null;
  },
): Template {
  if (lang === 'ar') {
    return render(
      lang,
      v.clinicName,
      `${v.clinicName}: تم إلغاء موعدك يوم ${v.when}`,
      'تم إلغاء موعدك',
      [
        hello(lang, v.name),
        `تم إلغاء موعدك مع ${dr(lang, v.doctorName)} يوم ${v.when} من قِبل العيادة.`,
        ...(v.reason ? [`السبب: ${v.reason}`] : []),
        'يمكنك حجز موعد آخر من حسابك أو التواصل مع العيادة.',
      ],
    );
  }
  return render(
    lang,
    v.clinicName,
    `${v.clinicName}: your appointment on ${v.when} was cancelled`,
    'Your appointment was cancelled',
    [
      hello(lang, v.name),
      `Your appointment with ${dr(lang, v.doctorName)} on ${v.when} has been cancelled by the clinic.`,
      ...(v.reason ? [`Reason: ${v.reason}`] : []),
      'You can book another time from your account or contact the clinic.',
    ],
  );
}

export function appointmentRescheduledTemplate(
  lang: Lang,
  v: {
    clinicName: string;
    name: string;
    doctorName: string;
    previousWhen: string;
    when: string;
    location?: string | null;
  },
): Template {
  if (lang === 'ar') {
    return render(
      lang,
      v.clinicName,
      `${v.clinicName}: موعدك الجديد يوم ${v.when}`,
      'تم تغيير موعدك',
      [
        hello(lang, v.name),
        `تم تغيير موعدك مع ${dr(lang, v.doctorName)} من ${v.previousWhen} إلى ${v.when}.`,
        ...place(lang, v.location),
        'إذا كان الموعد الجديد لا يناسبك، يمكنك تغييره أو إلغاؤه من حسابك.',
      ],
    );
  }
  return render(
    lang,
    v.clinicName,
    `${v.clinicName}: your appointment moved to ${v.when}`,
    'Your appointment was rescheduled',
    [
      hello(lang, v.name),
      `Your appointment with ${dr(lang, v.doctorName)} has moved from ${v.previousWhen} to ${v.when}.`,
      ...place(lang, v.location),
      "If the new time doesn't suit you, you can change or cancel it from your account.",
    ],
  );
}

/** Same time, another branch (the doctor's hours for that day moved there). */
export function appointmentPlaceChangedTemplate(
  lang: Lang,
  v: {
    clinicName: string;
    name: string;
    doctorName: string;
    when: string;
    branchName: string;
    location: string | null;
  },
): Template {
  if (lang === 'ar') {
    return render(
      lang,
      v.clinicName,
      `${v.clinicName}: موعدك يوم ${v.when} أصبح في فرع ${v.branchName}`,
      'تغيّر مكان موعدك',
      [
        hello(lang, v.name),
        `موعدك مع ${dr(lang, v.doctorName)} يوم ${v.when} في نفس الوقت، لكنه أصبح في فرع ${v.branchName}.`,
        ...place(lang, v.location),
        'إذا كان المكان الجديد لا يناسبك، يمكنك تغيير الموعد أو إلغاؤه من حسابك.',
      ],
    );
  }
  return render(
    lang,
    v.clinicName,
    `${v.clinicName}: your appointment on ${v.when} is now at ${v.branchName}`,
    'Your appointment has a new location',
    [
      hello(lang, v.name),
      `Your appointment with ${dr(lang, v.doctorName)} on ${v.when} keeps its time but is now at our ${v.branchName} branch.`,
      ...place(lang, v.location),
      "If the new location doesn't suit you, you can change or cancel the appointment from your account.",
    ],
  );
}

// ── Billing ────────────────────────────────────────────────────────────────────

/** Receipt after a payment (amounts already formatted for the recipient's language). */
export function paymentReceivedTemplate(
  lang: Lang,
  v: {
    clinicName: string;
    name: string;
    invoiceNumber: string;
    amount: string;
    balance: string | null;
  },
): Template {
  if (lang === 'ar') {
    return render(
      lang,
      v.clinicName,
      `${v.clinicName}: تم استلام ${v.amount}`,
      'تم استلام الدفعة',
      [
        hello(lang, v.name),
        `استلمنا ${v.amount} للفاتورة رقم ${v.invoiceNumber}. شكرًا لك.`,
        v.balance
          ? `المبلغ المتبقي: ${v.balance}.`
          : 'تم سداد الفاتورة بالكامل.',
        'يمكنك عرض الفاتورة وطباعة الإيصال من حسابك.',
      ],
    );
  }
  return render(
    lang,
    v.clinicName,
    `${v.clinicName}: payment of ${v.amount} received`,
    'Payment received',
    [
      hello(lang, v.name),
      `We received ${v.amount} for invoice ${v.invoiceNumber}. Thank you.`,
      v.balance
        ? `Remaining balance: ${v.balance}.`
        : 'The invoice is paid in full.',
      'You can view the invoice and print the receipt from your account.',
    ],
  );
}

/** An insurer declined (part of) a claim: that amount is now the patient's to pay. */
export function balanceDueTemplate(
  lang: Lang,
  v: {
    clinicName: string;
    name: string;
    invoiceNumber: string;
    /** What the insurer did not cover. */
    declined: string;
    /** What the patient owes on the invoice now. */
    balance: string;
    insurer: string;
  },
): Template {
  if (lang === 'ar') {
    return render(
      lang,
      v.clinicName,
      `${v.clinicName}: مبلغ مستحق على الفاتورة ${v.invoiceNumber}`,
      'مبلغ مستحق',
      [
        hello(lang, v.name),
        `لم تغطِّ ${v.insurer} مبلغ ${v.declined} من الفاتورة رقم ${v.invoiceNumber}، والمستحق عليك الآن ${v.balance}.`,
        'يمكنك السداد في العيادة أو من حسابك إن كان الدفع الإلكتروني متاحًا. للاستفسار تواصل مع العيادة.',
      ],
    );
  }
  return render(
    lang,
    v.clinicName,
    `${v.clinicName}: amount due on invoice ${v.invoiceNumber}`,
    'Amount due',
    [
      hello(lang, v.name),
      `${v.insurer} did not cover ${v.declined} of invoice ${v.invoiceNumber}. You now owe ${v.balance} on it.`,
      'You can pay at the clinic, or from your account when online payment is available. Contact the clinic with any questions.',
    ],
  );
}

/** Money given back to the patient. */
export function paymentRefundedTemplate(
  lang: Lang,
  v: {
    clinicName: string;
    name: string;
    invoiceNumber: string;
    amount: string;
  },
): Template {
  if (lang === 'ar') {
    return render(
      lang,
      v.clinicName,
      `${v.clinicName}: تم رد ${v.amount}`,
      'تم رد مبلغ',
      [
        hello(lang, v.name),
        `رددنا لك ${v.amount} من الفاتورة رقم ${v.invoiceNumber}.`,
        'إذا دفعت أونلاين، يظهر المبلغ في حسابك البنكي أو محفظتك خلال أيام العمل المعتادة.',
      ],
    );
  }
  return render(
    lang,
    v.clinicName,
    `${v.clinicName}: ${v.amount} refunded`,
    'Refund',
    [
      hello(lang, v.name),
      `We refunded ${v.amount} from invoice ${v.invoiceNumber}.`,
      'If you paid online, the money reaches your card or wallet within the usual banking days.',
    ],
  );
}

/** An invoice was cancelled by the clinic (nothing is owed on it). */
export function invoiceVoidedTemplate(
  lang: Lang,
  v: { clinicName: string; name: string; invoiceNumber: string },
): Template {
  if (lang === 'ar') {
    return render(
      lang,
      v.clinicName,
      `${v.clinicName}: تم إلغاء الفاتورة ${v.invoiceNumber}`,
      'تم إلغاء فاتورة',
      [
        hello(lang, v.name),
        `ألغت العيادة الفاتورة رقم ${v.invoiceNumber}، ولا يوجد عليها أي مبلغ مستحق.`,
      ],
    );
  }
  return render(
    lang,
    v.clinicName,
    `${v.clinicName}: invoice ${v.invoiceNumber} cancelled`,
    'Invoice cancelled',
    [
      hello(lang, v.name),
      `The clinic cancelled invoice ${v.invoiceNumber}; nothing is owed on it.`,
    ],
  );
}

// ── Staff alerts (no patient names or clinical content: details after signing in) ──

export type StaffAlert =
  | { kind: 'criticalResult'; ordered: string }
  | { kind: 'urgentResultsReady'; ordered: string }
  | { kind: 'patientCancelled'; when: string; place: string | null }
  | {
      kind: 'patientRescheduled';
      previousWhen: string;
      when: string;
      place: string | null;
    };

/** The subject/title and lines of a staff alert, in the recipient's language. */
export function staffAlertText(
  lang: Lang,
  alert: StaffAlert,
): { title: string; lines: string[] } {
  const where = (place: string | null) => (place ? ` (${place})` : '');
  switch (alert.kind) {
    case 'criticalResult':
      return lang === 'ar'
        ? {
            title: 'نتيجة حرجة',
            lines: [
              `تم تسجيل نتيجة حرجة في طلب تحاليل طلبته يوم ${alert.ordered}.`,
              'سجّل الدخول لمراجعتها.',
            ],
          }
        : {
            title: 'Critical result',
            lines: [
              `A critical result was entered on tests you ordered on ${alert.ordered}.`,
              'Sign in to review it.',
            ],
          };
    case 'urgentResultsReady':
      return lang === 'ar'
        ? {
            title: 'نتائج طلب عاجل جاهزة',
            lines: [
              `اكتملت نتائج الطلب العاجل الذي طلبته يوم ${alert.ordered}.`,
              'سجّل الدخول لمراجعتها.',
            ],
          }
        : {
            title: 'Urgent results ready',
            lines: [
              `All results are in for the urgent tests you ordered on ${alert.ordered}.`,
              'Sign in to review them.',
            ],
          };
    case 'patientCancelled':
      return lang === 'ar'
        ? {
            title: 'إلغاء موعد',
            lines: [`ألغى مريض موعده يوم ${alert.when}${where(alert.place)}.`],
          }
        : {
            title: 'Appointment cancelled',
            lines: [
              `A patient cancelled their appointment on ${alert.when}${where(alert.place)}.`,
            ],
          };
    case 'patientRescheduled':
      return lang === 'ar'
        ? {
            title: 'تغيير موعد',
            lines: [
              `نقل مريض موعده من ${alert.previousWhen} إلى ${alert.when}${where(alert.place)}.`,
            ],
          }
        : {
            title: 'Appointment moved',
            lines: [
              `A patient moved their appointment from ${alert.previousWhen} to ${alert.when}${where(alert.place)}.`,
            ],
          };
  }
}

/** Email to a doctor (or other staff) about something that needs them. */
export function staffAlertTemplate(
  lang: Lang,
  v: {
    clinicName: string;
    name: string;
    alert: StaffAlert;
    link: string | null;
  },
): Template {
  const { title, lines } = staffAlertText(lang, v.alert);
  return render(lang, v.clinicName, `${v.clinicName}: ${title}`, title, [
    hello(lang, v.name),
    ...lines,
    ...(v.link
      ? [
          {
            button: {
              href: v.link,
              label: lang === 'ar' ? 'فتح النظام' : 'Open',
            },
          },
        ]
      : []),
  ]);
}

// ── Results ────────────────────────────────────────────────────────────────────

/** No clinical content: the results themselves are only shown after signing in. */
export function resultsReadyTemplate(
  lang: Lang,
  v: { clinicName: string; name: string; link: string | null },
): Template {
  if (lang === 'ar') {
    return render(
      lang,
      v.clinicName,
      `${v.clinicName}: نتائجك جاهزة`,
      'نتائجك جاهزة',
      [
        hello(lang, v.name),
        'نتائج الفحوصات التي طلبها طبيبك أصبحت جاهزة. سجّل الدخول إلى حسابك لعرضها.',
        ...(v.link ? [{ button: { href: v.link, label: 'عرض النتائج' } }] : []),
      ],
    );
  }
  return render(
    lang,
    v.clinicName,
    `${v.clinicName}: your results are ready`,
    'Your results are ready',
    [
      hello(lang, v.name),
      'The results of the tests your doctor ordered are ready. Sign in to your account to view them.',
      ...(v.link ? [{ button: { href: v.link, label: 'View results' } }] : []),
    ],
  );
}

// ── Text messages (kept short: Arabic texts use 70-character SMS segments) ────

/** " (Nasr City)" after the time, when the appointment has a branch. */
const at = (branch: string | null | undefined) =>
  branch ? ` (${branch})` : '';

type SmsVars = {
  clinicName: string;
  doctorName: string;
  when: string;
  branch?: string | null;
};

export const smsText = {
  reminder: (lang: Lang, v: SmsVars) =>
    lang === 'ar'
      ? `${v.clinicName}: تذكير بموعدك مع ${dr(lang, v.doctorName)} يوم ${v.when}${at(v.branch)}.`
      : `${v.clinicName}: reminder of your appointment with ${dr(lang, v.doctorName)} on ${v.when}${at(v.branch)}.`,
  booked: (lang: Lang, v: SmsVars) =>
    lang === 'ar'
      ? `${v.clinicName}: تم تأكيد موعدك مع ${dr(lang, v.doctorName)} يوم ${v.when}${at(v.branch)}.`
      : `${v.clinicName}: appointment confirmed with ${dr(lang, v.doctorName)} on ${v.when}${at(v.branch)}.`,
  cancelled: (lang: Lang, v: SmsVars) =>
    lang === 'ar'
      ? `${v.clinicName}: تم إلغاء موعدك مع ${dr(lang, v.doctorName)} يوم ${v.when}.`
      : `${v.clinicName}: your appointment with ${dr(lang, v.doctorName)} on ${v.when} was cancelled.`,
  placeChanged: (lang: Lang, v: SmsVars) =>
    lang === 'ar'
      ? `${v.clinicName}: موعدك مع ${dr(lang, v.doctorName)} يوم ${v.when} أصبح في فرع ${v.branch ?? ''}.`
      : `${v.clinicName}: your appointment with ${dr(lang, v.doctorName)} on ${v.when} is now at our ${v.branch ?? ''} branch.`,
  rescheduled: (lang: Lang, v: SmsVars) =>
    lang === 'ar'
      ? `${v.clinicName}: تم تغيير موعدك مع ${dr(lang, v.doctorName)} إلى ${v.when}${at(v.branch)}.`
      : `${v.clinicName}: your appointment with ${dr(lang, v.doctorName)} moved to ${v.when}${at(v.branch)}.`,
};

/** Text messages about money and results (no amounts beyond the receipt's own). */
export const smsBilling = {
  paymentReceived: (
    lang: Lang,
    v: {
      clinicName: string;
      amount: string;
      number: string;
      balance: string | null;
    },
  ) =>
    lang === 'ar'
      ? `${v.clinicName}: استلمنا ${v.amount} للفاتورة ${v.number}.${v.balance ? ` المتبقي ${v.balance}.` : ''}`
      : `${v.clinicName}: we received ${v.amount} for invoice ${v.number}.${v.balance ? ` Balance ${v.balance}.` : ''}`,
  balanceDue: (
    lang: Lang,
    v: { clinicName: string; amount: string; number: string },
  ) =>
    lang === 'ar'
      ? `${v.clinicName}: مستحق عليك ${v.amount} على الفاتورة ${v.number} بعد قرار التأمين.`
      : `${v.clinicName}: ${v.amount} is now due on invoice ${v.number} after your insurer's decision.`,
  refunded: (
    lang: Lang,
    v: { clinicName: string; amount: string; number: string },
  ) =>
    lang === 'ar'
      ? `${v.clinicName}: رددنا لك ${v.amount} من الفاتورة ${v.number}.`
      : `${v.clinicName}: we refunded ${v.amount} from invoice ${v.number}.`,
  voided: (lang: Lang, v: { clinicName: string; number: string }) =>
    lang === 'ar'
      ? `${v.clinicName}: تم إلغاء الفاتورة ${v.number}، ولا يوجد عليها مبلغ مستحق.`
      : `${v.clinicName}: invoice ${v.number} was cancelled; nothing is owed on it.`,
  resultsReady: (lang: Lang, v: { clinicName: string }) =>
    lang === 'ar'
      ? `${v.clinicName}: نتائج فحوصاتك جاهزة. سجّل الدخول لعرضها.`
      : `${v.clinicName}: your test results are ready. Sign in to see them.`,
};

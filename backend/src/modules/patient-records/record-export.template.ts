import { formatDate, formatDateTime, type Lang } from '../../common/i18n/i18n';
import { escapeHtml } from '../../common/utils/escape.util';
import { PRINT_FONT_STACK, printFontFaces } from '../../common/print/fonts';
import type { AppointmentResponse } from '../appointments/dto/appointment.response';
import type { VitalsResponse } from '../medical-visits/dto/visit.response';
import type { PatientResponse } from '../patients/dto/patient.response';
import type { HistoryEntryResponse } from './dto/history.response';

/** Everything the clinic holds about a patient, as exported to them. */
export interface RecordExport {
  generatedAt: Date;
  clinicName: string;
  timezone: string;
  language: Lang;
  patient: PatientResponse;
  appointments: AppointmentResponse[];
  visits: HistoryEntryResponse[];
  /** True when there were more than the export limit; the newest are included. */
  truncated: { visits: boolean; appointments: boolean };
}

const LABELS = {
  en: {
    title: 'Medical record',
    fileNo: 'File no.',
    glance: 'At a glance',
    latestVitals: 'Latest vitals',
    activeConditions: 'Active conditions',
    currentPrescriptions: 'Current prescriptions',
    nextAppointment: 'Next appointment',
    noneActive: 'None recorded',
    noneUpcoming: 'Nothing booked',
    contact: 'Clinic contact',
    page: 'Page',
    visit: 'Visit',
    statusLabel: {
      scheduled: 'Scheduled',
      completed: 'Completed',
      cancelled: 'Cancelled',
      no_show: 'No-show',
    },
    genderLabel: { male: 'Male', female: 'Female' },
    generated: 'Generated',
    patient: 'Patient',
    email: 'Email',
    phone: 'Phone',
    gender: 'Gender',
    dob: 'Date of birth',
    bloodType: 'Blood type',
    allergies: 'Allergies',
    chronic: 'Chronic conditions',
    emergency: 'Emergency contact',
    none: 'None recorded',
    visits: 'Visits',
    noVisits: 'No visits recorded.',
    doctor: 'Doctor',
    complaint: 'Complaint',
    diagnosis: 'Diagnosis',
    notes: 'Notes',
    vitals: 'Vital signs',
    prescriptions: 'Prescriptions',
    files: 'Files',
    filesNote: 'Download files from your account; links are not included here.',
    appointments: 'Appointments',
    noAppointments: 'No appointments.',
    status: 'Status',
    reason: 'Reason',
    footer:
      'This document contains confidential medical information. Keep it safe.',
    truncated:
      'This export holds the most recent 2,000 entries of each kind. Ask the clinic for the older ones.',
    tests: 'Tests',
    reference: 'reference',
    pending: 'result pending',
    flags: {
      low: 'Low',
      high: 'High',
      critical_low: 'Critically low',
      critical_high: 'Critically high',
      abnormal: 'Abnormal',
    },
    vital: {
      bp: 'Blood pressure',
      heartRate: 'Heart rate',
      respiratoryRate: 'Respiratory rate',
      temperatureC: 'Temperature',
      oxygenSaturation: 'SpO₂',
      weightKg: 'Weight',
      heightCm: 'Height',
      bmi: 'BMI',
      bloodGlucoseMgDl: 'Blood glucose',
    },
  },
  ar: {
    title: 'الملف الطبي',
    fileNo: 'رقم الملف',
    glance: 'نظرة سريعة',
    latestVitals: 'أحدث العلامات الحيوية',
    activeConditions: 'الأمراض النشطة',
    currentPrescriptions: 'الأدوية الحالية',
    nextAppointment: 'الموعد القادم',
    noneActive: 'لا يوجد',
    noneUpcoming: 'لا يوجد موعد',
    contact: 'بيانات العيادة',
    page: 'صفحة',
    visit: 'زيارة',
    statusLabel: {
      scheduled: 'محجوز',
      completed: 'مكتمل',
      cancelled: 'ملغي',
      no_show: 'لم يحضر',
    },
    genderLabel: { male: 'ذكر', female: 'أنثى' },
    generated: 'تاريخ الإصدار',
    patient: 'المريض',
    email: 'البريد الإلكتروني',
    phone: 'الهاتف',
    gender: 'النوع',
    dob: 'تاريخ الميلاد',
    bloodType: 'فصيلة الدم',
    allergies: 'الحساسية',
    chronic: 'الأمراض المزمنة',
    emergency: 'جهة الاتصال للطوارئ',
    none: 'لا يوجد',
    visits: 'الزيارات',
    noVisits: 'لا توجد زيارات مسجلة.',
    doctor: 'الطبيب',
    complaint: 'الشكوى',
    diagnosis: 'التشخيص',
    notes: 'ملاحظات',
    vitals: 'العلامات الحيوية',
    prescriptions: 'الأدوية',
    files: 'الملفات',
    filesNote: 'يمكنك تحميل الملفات من حسابك؛ الروابط غير مرفقة هنا.',
    appointments: 'المواعيد',
    noAppointments: 'لا توجد مواعيد.',
    status: 'الحالة',
    reason: 'السبب',
    footer: 'يحتوي هذا المستند على معلومات طبية سرية. احتفظ به في مكان آمن.',
    truncated:
      'يحتوي هذا الملف على أحدث 2,000 سجل من كل نوع. اطلب السجلات الأقدم من العيادة.',
    tests: 'الفحوصات',
    reference: 'المعدل الطبيعي',
    pending: 'النتيجة لم تصدر بعد',
    flags: {
      low: 'منخفض',
      high: 'مرتفع',
      critical_low: 'منخفض جدًا',
      critical_high: 'مرتفع جدًا',
      abnormal: 'غير طبيعي',
    },
    vital: {
      bp: 'ضغط الدم',
      heartRate: 'النبض',
      respiratoryRate: 'معدل التنفس',
      temperatureC: 'الحرارة',
      oxygenSaturation: 'تشبع الأكسجين',
      weightKg: 'الوزن',
      heightCm: 'الطول',
      bmi: 'مؤشر كتلة الجسم',
      bloodGlucoseMgDl: 'سكر الدم',
    },
  },
} as const;

function vitalsParts(lang: Lang, v: VitalsResponse): string[] {
  const l = LABELS[lang].vital;
  const parts: string[] = [];
  if (v.systolic || v.diastolic)
    parts.push(`${l.bp} ${v.systolic ?? '—'}/${v.diastolic ?? '—'} mmHg`);
  if (v.heartRate) parts.push(`${l.heartRate} ${v.heartRate} bpm`);
  if (v.respiratoryRate)
    parts.push(`${l.respiratoryRate} ${v.respiratoryRate}/min`);
  if (v.temperatureC) parts.push(`${l.temperatureC} ${v.temperatureC} °C`);
  if (v.oxygenSaturation)
    parts.push(`${l.oxygenSaturation} ${v.oxygenSaturation}%`);
  if (v.weightKg) parts.push(`${l.weightKg} ${v.weightKg} kg`);
  if (v.heightCm) parts.push(`${l.heightCm} ${v.heightCm} cm`);
  if (v.bmi) parts.push(`${l.bmi} ${v.bmi}`);
  if (v.bloodGlucoseMgDl)
    parts.push(`${l.bloodGlucoseMgDl} ${v.bloodGlucoseMgDl} mg/dL`);
  return parts;
}

/** Each reading is isolated, so the separators sit between readings in Arabic too. */
function vitalsHtml(lang: Lang, v: VitalsResponse, e: (s: string) => string): string {
  const parts = vitalsParts(lang, v).map((part) => `<span class="v">${e(part)}</span>`);
  // In Arabic a "·" between two isolated fragments drifts to the start of the next
  // line, so the readings are separated by spacing instead of a character.
  return parts.join(lang === 'ar' ? '<span class="gap"></span>' : '<span class="sep"> · </span>');
}

function vitalsLine(lang: Lang, v: VitalsResponse): string {
  return vitalsParts(lang, v).join(' · ');
}

/**
 * A print-ready page with the whole record (the browser's "Save as PDF" makes the
 * PDF, as for prescriptions — see ADR 0006). No scripts; every value is escaped.
 */
export function renderRecordHtml(r: RecordExport): string {
  const l = LABELS[r.language];
  const e = escapeHtml;
  const when = (d: Date) => e(formatDateTime(d, r.timezone, r.language));
  const day = (d: Date) => e(formatDate(d, r.timezone, r.language));
  const p = r.patient;
  const initials = (name: string) =>
    e(
      name
        .replace(/^(Dr|Prof)\.?\s+/i, '')
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase() ?? '')
        .join(''),
    );
  const avatar = (name: string, size: 'lg' | 'sm') =>
    `<span class="avatar avatar-${size}" data-portrait="${e(name)}">${initials(name)}</span>`;
  const chips = (items: string[], tone: 'plain' | 'warn') =>
    items.map((item) => `<span class="chip chip-${tone}" dir="auto">${e(item)}</span>`).join('');
  const statusLabel = (status: string) => {
    const key = status as keyof typeof l.statusLabel;
    return l.statusLabel[key] ?? status.replace(/_/g, ' ');
  };
  const statusBadge = (status: string) =>
    `<span class="badge badge-${e(status)}">${e(statusLabel(status))}</span>`;
  const gender = (value: string | null) =>
    value ? (l.genderLabel[value as keyof typeof l.genderLabel] ?? value) : '—';

  const newest = r.visits[0] ?? null;
  const latestVitals = newest?.vitals ? vitalsHtml(r.language, newest.vitals, e) : '';
  const currentRx = (newest?.prescriptions ?? []).map((rx) => rx.medicationName);
  const upcoming = [...r.appointments]
    .filter((a) => a.status === 'scheduled' && new Date(a.startsAt).getTime() >= Date.now() - 86_400_000)
    .sort((a, b) => +new Date(a.startsAt) - +new Date(b.startsAt))[0];

  const visits = r.visits
    .map((v) => {
      const vitals = v.vitals ? vitalsHtml(r.language, v.vitals, e) : '';
      return `<li class="visit">
  <div class="visit-head">
    ${avatar(v.doctor.name, 'sm')}
    <div>
      <p class="visit-when">${day(v.createdAt)}</p>
      <p class="visit-who"><span dir="auto">${e(l.doctor)} ${e(v.doctor.name)}</span> <span class="muted" dir="auto">· ${e(v.doctor.specialization)}</span></p>
    </div>
  </div>
  <div class="visit-body">
    <p><span class="k">${e(l.complaint)}</span> <span dir="auto">${e(v.complaint)}</span></p>
    <p><span class="k">${e(l.diagnosis)}</span> <span dir="auto">${e(v.diagnosis)}</span></p>
    ${v.notes ? `<p><span class="k">${e(l.notes)}</span> <span dir="auto">${e(v.notes)}</span></p>` : ''}
    ${vitals ? `<p class="vitals">${vitals}</p>` : ''}
    ${
      v.prescriptions.length
        ? `<ul class="rx">${v.prescriptions
            .map(
              (rx) =>
                `<li dir="auto"><strong>${e(rx.medicationName)}</strong> — ${e(rx.dosage)} — ${e(rx.duration)}${rx.instructions ? ` (${e(rx.instructions)})` : ''}</li>`,
            )
            .join('')}</ul>`
        : ''
    }
    ${
      (v.orders ?? []).length
        ? `<div class="tests">${(v.orders ?? [])
            .map(
              (o) =>
                `<ul>${o.items
                  .map(
                    (i) =>
                      `<li dir="auto">${e(i.name)}: ${
                        i.result
                          ? `${e(i.result.value)}${i.unit ? ` ${e(i.unit)}` : ''}${i.referenceRange ? ` <span class="muted">(${e(l.reference)} ${e(i.referenceRange)})</span>` : ''}${i.result.flag && i.result.flag !== 'normal' ? ` <strong class="flag">${e(l.flags[i.result.flag])}</strong>` : ''}`
                          : `<span class="muted">${e(l.pending)}</span>`
                      }</li>`,
                  )
                  .join('')}</ul>`,
            )
            .join('')}</div>`
        : ''
    }
    ${v.files.length ? `<p class="muted small">${e(l.files)}: <span dir="auto">${e(v.files.map((f) => f.originalName).join(', '))}</span></p>` : ''}
  </div>
</li>`;
    })
    .join('\n');

  const appointments = r.appointments
    .map(
      (a) =>
        `<tr><td>${when(a.startsAt)}</td><td dir="auto">${e(a.doctor.name)}</td><td>${statusBadge(a.status)}</td><td dir="auto">${e(a.reason ?? '')}</td></tr>`,
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="${r.language}" dir="${r.language === 'ar' ? 'rtl' : 'ltr'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(l.title)} — ${e(p.name)}</title>
<style>
  @page {
    size: A4;
    margin: 16mm 14mm 20mm;
    /* Page numbers in the printed/PDF page box, in the document's language. */
    @bottom-center { content: "${e(l.page)} " counter(page) " / " counter(pages); font-family: ${PRINT_FONT_STACK}; font-size: 9px; color: #6b7280; }
  }
  * { box-sizing: border-box; }
  body { font-family: ${PRINT_FONT_STACK}; color: #111827; margin: 0 auto; padding: 28px 24px 56px; max-width: 190mm; font-size: 12.5px; line-height: 1.5; }
  h2 { font-size: 13px; letter-spacing: .04em; text-transform: uppercase; color: #0f766e; margin: 26px 0 10px; }
  .muted { color: #6b7280; }
  .small { font-size: 11.5px; }

  .doc-head { display: flex; gap: 16px; align-items: flex-start; border-bottom: 2px solid #0f766e; padding-bottom: 14px; }
  .doc-head .who { flex: 1; min-width: 0; }
  .clinic { font-size: 11px; letter-spacing: .08em; text-transform: uppercase; color: #0f766e; margin: 0 0 2px; }
  .doc-head h1 { font-size: 21px; margin: 0 0 2px; }
  .doc-meta { font-size: 11.5px; color: #6b7280; margin: 0; }
  .doc-meta span + span::before { content: " · "; }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
  .chip { border-radius: 999px; padding: 2px 9px; font-size: 11px; border: 1px solid #d1d5db; background: #f9fafb; }
  .chip-warn { border-color: #fca5a5; background: #fef2f2; color: #b91c1c; font-weight: 600; }

  .avatar { display: inline-flex; align-items: center; justify-content: center; border-radius: 999px; background: #ccfbf1; color: #0f766e; font-weight: 700; overflow: hidden; flex: none; }
  .avatar img { width: 100%; height: 100%; object-fit: cover; }
  img.avatar { object-fit: cover; }
  .avatar-lg { width: 58px; height: 58px; font-size: 18px; }
  .avatar-sm { width: 30px; height: 30px; font-size: 11px; }

  .glance { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-top: 14px; }
  .glance div { border: 1px solid #e5e7eb; border-radius: 8px; padding: 8px 10px; background: #fcfdfd; }
  .glance dt { font-size: 10px; letter-spacing: .05em; text-transform: uppercase; color: #6b7280; margin: 0 0 3px; }
  .glance dd { margin: 0; font-size: 12px; font-weight: 600; }

  ol.timeline { list-style: none; margin: 0; padding: 0; position: relative; }
  ol.timeline::before { content: ""; position: absolute; inset-block: 6px; inset-inline-start: 14px; width: 2px; background: #e5e7eb; }
  li.visit { position: relative; padding-inline-start: 34px; padding-bottom: 14px; break-inside: avoid; }
  li.visit::before { content: ""; position: absolute; inset-inline-start: 9px; top: 8px; width: 12px; height: 12px; border-radius: 999px; background: #fff; border: 2px solid #0f766e; }
  .visit-head { display: flex; align-items: center; gap: 8px; }
  .visit-when { margin: 0; font-weight: 700; font-size: 12.5px; }
  .visit-who { margin: 0; font-size: 11.5px; }
  .visit-body { border: 1px solid #e5e7eb; border-radius: 8px; padding: 8px 11px; margin-top: 6px; background: #fff; }
  .visit-body p { margin: 3px 0; }
  .k { font-size: 10px; letter-spacing: .05em; text-transform: uppercase; color: #6b7280; margin-inline-end: 5px; }
  .vitals { color: #0f766e; }
  .v { unicode-bidi: isolate; }
  .sep { color: #9ca3af; }
  .gap { display: inline-block; width: 8px; }
  ul.rx { margin: 4px 0 0; padding-inline-start: 18px; }
  .tests ul { margin: 4px 0 0; padding-inline-start: 18px; }
  .flag { color: #b91c1c; }

  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { text-align: start; padding: 6px 8px; border-bottom: 1px solid #e5e7eb; vertical-align: top; }
  th { font-size: 10px; letter-spacing: .05em; text-transform: uppercase; color: #6b7280; font-weight: 600; }
  .badge { display: inline-block; border-radius: 999px; padding: 1px 8px; font-size: 10.5px; font-weight: 600; background: #f3f4f6; color: #374151; }
  .badge-completed { background: #ecfdf5; color: #047857; }
  .badge-scheduled { background: #eff6ff; color: #1d4ed8; }
  .badge-cancelled { background: #fef2f2; color: #b91c1c; }
  .badge-no_show { background: #fffbeb; color: #b45309; }

  footer.doc-foot { margin-top: 26px; padding-top: 10px; border-top: 1px solid #e5e7eb; display: flex; justify-content: space-between; gap: 12px; font-size: 10.5px; color: #6b7280; }
  .page-no::after { content: counter(page); }
  @media print {
    body { padding: 0; max-width: none; }
    li.visit, .glance { break-inside: avoid; }
  }
</style>
</head>
<body>
<header class="doc-head">
  ${avatar(p.name, 'lg')}
  <div class="who">
    <p class="clinic">${e(r.clinicName)}</p>
    <h1 dir="auto">${e(p.name)}</h1>
    <p class="doc-meta">
      <span>${e(l.fileNo)} ${e(p.id.slice(-6).toUpperCase())}</span>
      <span>${e(gender(p.gender))}</span>
      ${p.dateOfBirth ? `<span>${e(day(new Date(p.dateOfBirth)))}</span>` : ''}
      <span>${e(l.generated)} ${when(r.generatedAt)}</span>
    </p>
    <div class="chips">
      ${p.bloodType ? `<span class="chip" dir="auto">${e(l.bloodType)} ${e(p.bloodType)}</span>` : ''}
      ${p.allergies.length ? chips(p.allergies, 'warn') : ''}
      ${chips(p.chronicDiseases, 'plain')}
    </div>
  </div>
</header>

<dl class="glance">
  <div><dt>${e(l.latestVitals)}</dt><dd dir="auto">${latestVitals || e(l.noneActive)}</dd></div>
  <div><dt>${e(l.activeConditions)}</dt><dd dir="auto">${p.chronicDiseases.length ? e(p.chronicDiseases.join(', ')) : e(l.noneActive)}</dd></div>
  <div><dt>${e(l.currentPrescriptions)}</dt><dd dir="auto">${currentRx.length ? e(currentRx.join(', ')) : e(l.noneActive)}</dd></div>
  <div><dt>${e(l.nextAppointment)}</dt><dd dir="auto">${upcoming ? `${when(upcoming.startsAt)} — ${e(upcoming.doctor.name)}` : e(l.noneUpcoming)}</dd></div>
</dl>

${
  p.emergencyContact
    ? `<p class="small muted" dir="auto">${e(l.emergency)}: ${e(p.emergencyContact.name)} — ${e(p.emergencyContact.phone)}${p.emergencyContact.relation ? ` (${e(p.emergencyContact.relation)})` : ''}</p>`
    : ''
}
${r.truncated.visits || r.truncated.appointments ? `<p class="small"><strong>${e(l.truncated)}</strong></p>` : ''}

<section>
  <h2>${e(l.visits)}</h2>
  ${visits ? `<ol class="timeline">${visits}</ol>` : `<p class="muted">${e(l.noVisits)}</p>`}
  ${r.visits.some((v) => v.files.length) ? `<p class="muted small">${e(l.filesNote)}</p>` : ''}
</section>

<section>
  <h2>${e(l.appointments)}</h2>
  ${
    appointments
      ? `<table><thead><tr><th></th><th>${e(l.doctor)}</th><th>${e(l.status)}</th><th>${e(l.reason)}</th></tr></thead><tbody>${appointments}</tbody></table>`
      : `<p class="muted">${e(l.noAppointments)}</p>`
  }
</section>

<footer class="doc-foot">
  <span>${e(r.clinicName)} — <span data-clinic-contact></span></span>
  <span>${e(l.footer)}</span>
</footer>
</body>
</html>`;
}

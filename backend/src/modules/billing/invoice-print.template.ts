import { formatDateTime, type Lang } from '../../common/i18n/i18n';
import { formatMoney } from '../../common/i18n/money';
import { escapeHtml } from '../../common/utils/escape.util';
import { PRINT_FONT_STACK, printFontFaces } from '../../common/print/fonts';
import type { InvoiceResponse } from './dto/billing.response';
import { InvoiceStatus } from './schemas/invoice.schema';

const LABELS = {
  en: {
    invoice: 'Invoice',
    receipt: 'Receipt',
    number: 'No.',
    issued: 'Issued',
    patient: 'Patient',
    doctor: 'Doctor',
    description: 'Description',
    qty: 'Qty',
    price: 'Price',
    amount: 'Amount',
    subtotal: 'Subtotal',
    discount: 'Discount',
    total: 'Total',
    paid: 'Paid',
    refundedTotal: 'Refunded',
    balance: 'Balance',
    tax: 'VAT',
    taxId: 'Tax reg. no.',
    insurer: 'Insurance',
    member: 'member no.',
    insurerShare: 'Insurance share',
    patientShare: 'Patient share',
    claim: 'Claim',
    fromInsurer: 'Insurance payment',
    payments: 'Payments',
    refund: 'Refund',
    correction: 'Correction',
    void: 'VOID',
    status: {
      unpaid: 'Unpaid',
      partially_paid: 'Partially paid',
      awaiting_insurer: 'Awaiting insurance',
      paid: 'Paid',
      refunded: 'Refunded',
      void: 'Void',
    },
    method: {
      cash: 'Cash',
      card: 'Card',
      wallet: 'Mobile wallet',
      bank_transfer: 'Bank transfer',
      online: 'Online',
    },
  },
  ar: {
    invoice: 'فاتورة',
    receipt: 'إيصال',
    number: 'رقم',
    issued: 'تاريخ الإصدار',
    patient: 'المريض',
    doctor: 'الطبيب',
    description: 'البيان',
    qty: 'الكمية',
    price: 'السعر',
    amount: 'المبلغ',
    subtotal: 'الإجمالي الفرعي',
    discount: 'الخصم',
    total: 'الإجمالي',
    paid: 'المدفوع',
    refundedTotal: 'المسترد',
    balance: 'المتبقي',
    tax: 'ضريبة القيمة المضافة',
    taxId: 'رقم التسجيل الضريبي',
    insurer: 'التأمين',
    member: 'رقم العضوية',
    insurerShare: 'حصة التأمين',
    patientShare: 'حصة المريض',
    claim: 'المطالبة',
    fromInsurer: 'دفعة من التأمين',
    payments: 'المدفوعات',
    refund: 'استرداد',
    correction: 'تصحيح',
    void: 'ملغاة',
    status: {
      unpaid: 'غير مدفوعة',
      partially_paid: 'مدفوعة جزئيًا',
      awaiting_insurer: 'بانتظار التأمين',
      paid: 'مدفوعة',
      refunded: 'مستردة',
      void: 'ملغاة',
    },
    method: {
      cash: 'نقدًا',
      card: 'بطاقة',
      wallet: 'محفظة إلكترونية',
      bank_transfer: 'تحويل بنكي',
      online: 'أونلاين',
    },
  },
} as const;

/** A printable invoice / receipt (Save as PDF in the browser). No scripts; values escaped. */
export function renderInvoiceHtml(v: {
  clinicName: string;
  taxId?: string | null;
  timezone: string;
  lang: Lang;
  invoice: InvoiceResponse;
}): string {
  const l = LABELS[v.lang];
  const inv = v.invoice;
  const e = escapeHtml;
  const money = (n: number) => e(formatMoney(n, inv.currency, v.lang));
  const when = (d: Date) => e(formatDateTime(d, v.timezone, v.lang));
  const title =
    inv.status === InvoiceStatus.Paid
      ? `${l.invoice} / ${l.receipt}`
      : l.invoice;
  return `<!DOCTYPE html>
<html lang="${v.lang}" dir="${v.lang === 'ar' ? 'rtl' : 'ltr'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(title)} ${e(inv.number)}</title>
<style>
  ${printFontFaces()}
  @page { size: A5; margin: 12mm; }
  * { box-sizing: border-box; }
  body { font-family: ${PRINT_FONT_STACK}; color: #111827; margin: 0; padding: 24px; font-size: 13px; }
  header { display: flex; justify-content: space-between; border-bottom: 2px solid #0f766e; padding-bottom: 10px; }
  h1 { font-size: 18px; margin: 0; color: #0f766e; }
  .muted { color: #6b7280; }
  .status { font-weight: 700; }
  .void { color: #dc2626; font-size: 22px; font-weight: 800; letter-spacing: 2px; }
  table { width: 100%; border-collapse: collapse; margin-top: 12px; }
  th, td { text-align: start; padding: 6px; border-bottom: 1px solid #e5e7eb; }
  td.num, th.num { text-align: end; white-space: nowrap; }
  .totals td { border: 0; padding: 3px 6px; }
  .totals .grand td { font-weight: 700; border-top: 1px solid #111827; }
  @media print { body { padding: 0; } }
</style>
</head>
<body>
<header>
  <div>
    <h1 dir="auto">${e(v.clinicName)}</h1>
    ${inv.branch ? `<div class="muted" dir="auto">${e(inv.branch.name)} — ${e(inv.branch.address)}</div>` : ''}
    ${v.taxId ? `<div class="muted">${e(l.taxId)}: ${e(v.taxId)}</div>` : ''}
    <div>${e(title)} · ${e(l.number)} ${e(inv.number)}</div>
    <div class="muted">${e(l.issued)}: ${when(inv.issuedAt)}</div>
  </div>
  <div class="status">${inv.status === InvoiceStatus.Void ? `<span class="void">${e(l.void)}</span>` : e(l.status[inv.status])}</div>
</header>
<p><strong>${e(l.patient)}:</strong> <span dir="auto">${e(inv.patient.name)}</span>${
    inv.doctor
      ? ` &nbsp;·&nbsp; <strong>${e(l.doctor)}:</strong> <span dir="auto">${e(inv.doctor.name)}</span>`
      : ''
  }</p>
${
  inv.coverage
    ? `<p><strong>${e(l.insurer)}:</strong> <span dir="auto">${e(inv.coverage.insurerName)}</span> · ${e(l.member)} ${e(inv.coverage.memberNumber)} · ${inv.coverage.percent}%</p>`
    : ''
}
<table>
  <thead><tr><th>${e(l.description)}</th><th class="num">${e(l.qty)}</th><th class="num">${e(l.price)}</th><th class="num">${e(l.amount)}</th></tr></thead>
  <tbody>${inv.lines
    .map(
      (line) =>
        `<tr><td dir="auto">${e(line.description)}</td><td class="num">${line.quantity}</td><td class="num">${money(line.unitPrice)}</td><td class="num">${money(line.total)}</td></tr>`,
    )
    .join('')}</tbody>
</table>
<table class="totals">
  <tr><td>${e(l.subtotal)}</td><td class="num">${money(inv.subtotal)}</td></tr>
  ${inv.discount ? `<tr><td>${e(l.discount)}</td><td class="num">− ${money(inv.discount)}</td></tr>` : ''}
  ${inv.tax ? `<tr><td>${e(l.tax)} ${inv.taxRate}%</td><td class="num">${money(inv.tax)}</td></tr>` : ''}
  <tr class="grand"><td>${e(l.total)}</td><td class="num">${money(inv.total)}</td></tr>
  ${
    inv.insurerShare
      ? `<tr><td>${e(l.insurerShare)}</td><td class="num">${money(inv.insurerShare)}</td></tr><tr><td>${e(l.patientShare)}</td><td class="num">${money(inv.patientShare)}</td></tr>`
      : ''
  }
  <tr><td>${e(l.paid)}</td><td class="num">${money(inv.amountPaid)}</td></tr>
  ${inv.amountRefunded ? `<tr><td>${e(l.refundedTotal)}</td><td class="num">${money(inv.amountRefunded)}</td></tr>` : ''}
  <tr><td>${e(l.balance)}</td><td class="num">${money(inv.balance)}</td></tr>
</table>
${
  inv.payments.length
    ? `<p><strong>${e(l.payments)}</strong></p><table><tbody>${inv.payments
        .map(
          (p) =>
            `<tr><td>${when(p.at)}</td><td>${p.payer === 'insurer' ? `${e(l.fromInsurer)} · ` : ''}${p.kind === 'payment' ? '' : `${e(p.kind === 'refund' ? l.refund : l.correction)} · `}${e(l.method[p.method])}${p.reference ? ` · ${e(p.reference)}` : ''}</td><td class="num">${p.kind === 'payment' ? '' : '− '}${money(p.amount)}</td></tr>`,
        )
        .join('')}</tbody></table>`
    : ''
}
</body>
</html>`;
}

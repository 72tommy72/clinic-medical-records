/**
 * Turns a phone number as people type it into E.164 (+201001234567), or null when it
 * can't be one. Local numbers (a leading 0) get the clinic's country code; "00" is
 * the international prefix.
 */
export function toE164(raw: string, countryCode: string): string | null {
  const compact = raw.replace(/[\s\-().]/g, '');
  if (!/^\+?\d+$/.test(compact)) return null;
  let digits: string;
  if (compact.startsWith('+')) digits = compact.slice(1);
  else if (compact.startsWith('00')) digits = compact.slice(2);
  else if (compact.startsWith('0')) digits = countryCode + compact.slice(1);
  else if (compact.startsWith(countryCode)) digits = compact;
  else digits = countryCode + compact;
  return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : null;
}

/** "+201001234567" → "+2010*****567", for logs. */
export function maskPhone(e164: string): string {
  return e164.length <= 8
    ? '*'.repeat(e164.length)
    : `${e164.slice(0, 5)}${'*'.repeat(e164.length - 8)}${e164.slice(-3)}`;
}

/** "mona.adel@example.com" → "m***@example.com", for logs. */
export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  return domain ? `${local.slice(0, 1)}***@${domain}` : '***';
}

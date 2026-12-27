/** Formatting helpers. Dates are shown in the clinic's timezone (Africa/Cairo). */

export const CLINIC_TZ = 'Africa/Cairo';

export function money(minorUnits: number, currency = 'EGP') {
  const value = minorUnits / 100;
  return `${currency} ${value.toLocaleString('en-EG', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatDate(iso: string | null | undefined, tz = CLINIC_TZ) {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: tz,
  }).format(new Date(iso));
}

export function formatDateShort(iso: string | null | undefined, tz = CLINIC_TZ) {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    timeZone: tz,
  }).format(new Date(iso));
}

export function formatTime(iso: string | null | undefined, tz = CLINIC_TZ) {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: tz,
  }).format(new Date(iso));
}

export function formatWeekdayDate(iso: string, tz = CLINIC_TZ) {
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    timeZone: tz,
  }).format(new Date(iso));
}

/** "Today", "Tomorrow", "In 5 days", "3 days ago". */
export function relativeDay(iso: string, tz = CLINIC_TZ) {
  const now = new Date();
  const target = new Date(iso);
  const startOf = (d: Date) =>
    new Date(
      new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d) +
        'T00:00:00',
    ).getTime();
  const days = Math.round((startOf(target) - startOf(now)) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days === -1) return 'Yesterday';
  if (days > 1) return `In ${days} days`;
  return `${Math.abs(days)} days ago`;
}

export function age(dateOfBirth: string | null) {
  if (!dateOfBirth) return null;
  const dob = new Date(dateOfBirth);
  const now = new Date();
  let years = now.getFullYear() - dob.getFullYear();
  const beforeBirthday =
    now.getMonth() < dob.getMonth() || (now.getMonth() === dob.getMonth() && now.getDate() < dob.getDate());
  if (beforeBirthday) years -= 1;
  return years;
}

export function initials(name: string) {
  return name
    .replace(/^(Dr|Prof)\.?\s+/i, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

export function firstName(name: string) {
  return name.replace(/^(Dr|Prof)\.?\s+/i, '').split(/\s+/)[0] ?? name;
}

export function greeting(tz = CLINIC_TZ) {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: tz }).format(new Date()),
  );
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function orderRef(id: string) {
  return id.slice(-6).toUpperCase();
}

export function patientRef(id: string) {
  return id.slice(-4).toUpperCase();
}

export function flagLabel(flag: string | null) {
  switch (flag) {
    case 'normal':
      return 'Normal';
    case 'high':
      return 'High';
    case 'low':
      return 'Low';
    case 'critical_high':
      return 'Critical high';
    case 'critical_low':
      return 'Critical low';
    case 'abnormal':
      return 'Abnormal';
    default:
      return 'Pending';
  }
}

/** Locale dictionary key for a result flag, so screens can translate it. */
export function flagKey(flag: string | null) {
  switch (flag) {
    case 'normal':
      return 'flag.normal' as const;
    case 'high':
      return 'flag.high' as const;
    case 'low':
      return 'flag.low' as const;
    case 'critical_high':
      return 'flag.criticalHigh' as const;
    case 'critical_low':
      return 'flag.criticalLow' as const;
    case 'abnormal':
      return 'flag.abnormal' as const;
    default:
      return 'flag.pending' as const;
  }
}

import { formatDateTime, toLang } from './i18n';

describe('i18n', () => {
  const at = new Date('2026-10-13T07:30:00.000Z'); // 10:30 in Cairo (UTC+3)

  it('formats appointment times in the clinic timezone, per language', () => {
    expect(formatDateTime(at, 'Africa/Cairo', 'en')).toBe(
      'Tuesday 13 October 2026, 10:30',
    );
    const ar = formatDateTime(at, 'Africa/Cairo', 'ar');
    expect(ar).toContain('الثلاثاء');
    expect(ar).toContain('أكتوبر');
    expect(ar).toContain('10:30');
    expect(ar).toMatch(/13/); // Western digits
  });

  it('falls back for unknown languages', () => {
    expect(toLang('ar', 'en')).toBe('ar');
    expect(toLang('fr', 'en')).toBe('en');
    expect(toLang(null, 'ar')).toBe('ar');
  });
});

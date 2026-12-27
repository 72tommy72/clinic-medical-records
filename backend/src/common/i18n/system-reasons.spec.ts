import { localizeReason, SYSTEM_REASON } from './system-reasons';

describe('localizeReason', () => {
  it('translates the reasons the system writes and keeps typed ones', () => {
    expect(localizeReason(SYSTEM_REASON.doctorUnavailable, 'ar')).toBe(
      'الطبيب غير متاح في هذا الموعد',
    );
    expect(localizeReason(SYSTEM_REASON.doctorUnavailable, 'en')).toBe(
      SYSTEM_REASON.doctorUnavailable,
    );
    expect(localizeReason('Conference in Alexandria', 'ar')).toBe(
      'Conference in Alexandria',
    );
    expect(localizeReason(null, 'ar')).toBeNull();
  });
});

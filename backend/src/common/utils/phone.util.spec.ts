import { maskEmail, maskPhone, toE164 } from './phone.util';

describe('toE164', () => {
  it.each([
    ['01001234567', '+201001234567'],
    ['0100 123 4567', '+201001234567'],
    ['010-0123-4567', '+201001234567'],
    ['+20 100 123 4567', '+201001234567'],
    ['00201001234567', '+201001234567'],
    ['201001234567', '+201001234567'],
    ['1001234567', '+201001234567'],
    ['+44 20 7946 0958', '+442079460958'],
  ])('%s → %s', (input, expected) => {
    expect(toE164(input, '20')).toBe(expected);
  });

  it.each([['abc'], ['+0123'], ['12'], ['+1234567890123456789']])(
    'rejects %s',
    (input) => {
      expect(toE164(input, '20')).toBeNull();
    },
  );
});

describe('masking for logs', () => {
  it('keeps only the ends of phone numbers and emails', () => {
    expect(maskPhone('+201001234567')).toBe('+2010*****567');
    expect(maskPhone('+1234')).toBe('*****');
    expect(maskEmail('mona.adel@example.com')).toBe('m***@example.com');
  });
});

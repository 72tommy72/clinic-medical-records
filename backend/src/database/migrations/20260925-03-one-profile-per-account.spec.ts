import { normalizeBloodType } from './20260925-03-one-profile-per-account';

describe('normalizeBloodType', () => {
  it.each([
    ['A+', 'A+'],
    ['a +', 'A+'],
    ['A pos', 'A+'],
    ['ab-positive', 'AB+'],
    ['AB NEGATIVE', 'AB-'],
    ['O+ve', 'O+'],
    ['0-', 'O-'],
    ['b−', 'B-'],
  ])('%s → %s', (input, expected) => {
    expect(normalizeBloodType(input)).toBe(expected);
  });

  it.each([['unknown'], ['C+'], [''], [null], [42]])(
    'returns null for %p',
    (input) => {
      expect(normalizeBloodType(input)).toBeNull();
    },
  );
});

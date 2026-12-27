import { bmiOf, compactVitals, vitalsProblem } from './vitals';

describe('vitals', () => {
  it('computes BMI from weight and height', () => {
    expect(bmiOf({ weightKg: 70, heightCm: 175 })).toBe(22.9);
    expect(bmiOf({ weightKg: 70 })).toBeNull();
    expect(bmiOf(null)).toBeNull();
  });

  it('keeps only recorded values', () => {
    expect(compactVitals({ systolic: 120, diastolic: undefined })).toEqual({
      systolic: 120,
    });
    expect(compactVitals({})).toBeNull();
    expect(compactVitals(undefined)).toBeNull();
  });

  it('rejects a diastolic reading at or above the systolic one', () => {
    expect(vitalsProblem({ systolic: 120, diastolic: 80 })).toBeNull();
    expect(vitalsProblem({ systolic: 80, diastolic: 120 })).toMatch(
      /Diastolic/,
    );
  });
});

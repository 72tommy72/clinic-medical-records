import { flagOf, numericValueOf } from './result-flag';

const glucose = {
  referenceLow: 70,
  referenceHigh: 99,
  criticalLow: 40,
  criticalHigh: 400,
};
const none = {
  referenceLow: null,
  referenceHigh: null,
  criticalLow: null,
  criticalHigh: null,
};

describe('result flags', () => {
  it('reads numbers, with a decimal comma too', () => {
    expect(numericValueOf('7.2')).toBe(7.2);
    expect(numericValueOf(' 110 ')).toBe(110);
    expect(numericValueOf('5,4')).toBe(5.4);
    // Thousands separator or decimal comma? Not guessed: no number, no wrong flag.
    expect(numericValueOf('250,000')).toBeNull();
    expect(numericValueOf('1,025')).toBeNull();
    expect(numericValueOf('250000')).toBe(250000);
    expect(numericValueOf('< 5')).toBeNull();
    expect(numericValueOf('Negative')).toBeNull();
  });

  it('flags against the reference and critical limits', () => {
    expect(flagOf(85, glucose)).toBe('normal');
    expect(flagOf(65, glucose)).toBe('low');
    expect(flagOf(140, glucose)).toBe('high');
    expect(flagOf(35, glucose)).toBe('critical_low');
    expect(flagOf(450, glucose)).toBe('critical_high');
    expect(flagOf(99, glucose)).toBe('normal'); // limits are inside the range
  });

  it("uses the doctor's call when there is no number or no range", () => {
    expect(flagOf(null, glucose, true)).toBe('abnormal');
    expect(flagOf(null, none, false)).toBe('normal');
    expect(flagOf(12, none)).toBeNull();
    expect(flagOf(null, none)).toBeNull();
    // Only an upper limit (e.g. CRP < 5).
    expect(flagOf(12, { ...none, referenceHigh: 5 })).toBe('high');
  });
});

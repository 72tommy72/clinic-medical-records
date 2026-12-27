import { currencyDecimals, formatMoney } from './money';

describe('money', () => {
  it('knows the minor unit of each currency', () => {
    expect(currencyDecimals('EGP')).toBe(2);
    expect(currencyDecimals('JPY')).toBe(0);
    expect(currencyDecimals('KWD')).toBe(3);
  });

  it('formats minor units for people', () => {
    expect(formatMoney(35000, 'EGP', 'en')).toMatch(/350\.00/);
    expect(formatMoney(35000, 'EGP', 'en')).toMatch(/EGP|E£/);
    const ar = formatMoney(35000, 'EGP', 'ar');
    expect(ar).toMatch(/350/);
    expect(ar).not.toMatch(/[٠-٩]/); // Western digits
    expect(formatMoney(1500, 'JPY', 'en')).toMatch(/1,500/);
  });
});

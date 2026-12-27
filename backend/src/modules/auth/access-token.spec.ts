import { ttlToSeconds } from './access-token';

describe('ttlToSeconds', () => {
  it.each([
    ['30s', 30],
    ['15m', 900],
    ['2h', 7200],
    ['1d', 86400],
  ])('%s → %d', (ttl, seconds) => expect(ttlToSeconds(ttl)).toBe(seconds));

  it('rejects unknown formats', () => {
    expect(() => ttlToSeconds('15 minutes')).toThrow();
  });
});

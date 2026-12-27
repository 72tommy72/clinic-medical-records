import type { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env';
import { DataEncryption } from './data-encryption.service';

const withKey = (key: string) =>
  new DataEncryption({
    get: () => key,
  } as unknown as ConfigService<Env, true>);

describe('DataEncryption', () => {
  const a = withKey('a'.repeat(40));

  it('round-trips and uses a fresh IV every time', () => {
    const one = a.encrypt('JBSWY3DPEHPK3PXP');
    const two = a.encrypt('JBSWY3DPEHPK3PXP');
    expect(one).not.toBe(two);
    expect(one).not.toContain('JBSWY3DPEHPK3PXP');
    expect(a.decrypt(one)).toBe('JBSWY3DPEHPK3PXP');
  });

  it('refuses tampered values and other keys', () => {
    const sealed = a.encrypt('secret');
    const parts = sealed.split('.');
    parts[3] = Buffer.from('other').toString('base64url');
    expect(() => a.decrypt(parts.join('.'))).toThrow();
    expect(() => withKey('b'.repeat(40)).decrypt(sealed)).toThrow();
    expect(() => a.decrypt('garbage')).toThrow();
  });
});

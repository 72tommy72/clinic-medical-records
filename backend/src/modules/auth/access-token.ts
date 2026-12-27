import { Role } from '../../common/constants/role.enum';

export interface AccessTokenPayload {
  /** User id. */
  sub: string;
  /** Session id: the token is valid only while this session is active. */
  sid: string;
  role: Role;
}

/** "15m" → 900. Formats are validated at boot (see env.validation.ts). */
export function ttlToSeconds(ttl: string): number {
  const match = /^(\d+)([smhd])$/.exec(ttl);
  if (!match) throw new Error(`Invalid TTL: ${ttl}`);
  const unit = { s: 1, m: 60, h: 3600, d: 86400 }[
    match[2] as 's' | 'm' | 'h' | 'd'
  ];
  return Number(match[1]) * unit;
}

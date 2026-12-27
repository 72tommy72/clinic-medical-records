import { createHash } from 'crypto';

/**
 * The fields an audit entry commits to. Kept explicit and ordered by this file,
 * never by the shape of the stored document, so the same entry always hashes the
 * same way regardless of how Mongo returns it.
 */
export interface ChainBody {
  seq: number;
  actor: string;
  actorRole: string;
  action: string;
  entity: string;
  entityId: string | null;
  patient: string | null;
  requestId: string | null;
  ip: string | null;
  metadata: Record<string, unknown> | null;
  at: string;
}

/** Just enough of a stored entry to rebuild its body. */
export interface ChainDocLike {
  seq?: number | null;
  hash?: string | null;
  prevHash?: string | null;
  actor: unknown;
  actorRole: unknown;
  action: unknown;
  entity: unknown;
  entityId?: unknown;
  patient?: unknown;
  requestId?: string | null;
  ip?: string | null;
  metadata?: Record<string, unknown> | null;
  at: Date;
}

const text = (value: unknown): string | null =>
  value === null || value === undefined ? null : String(value);

/** Stable JSON: keys sorted at every level, so equal bodies serialize identically. */
function stable(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
  return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${stable(entry)}`).join(',')}}`;
}

/** sha256 over the previous entry's hash and this entry's body. */
export function chainHash(prevHash: string | null, body: ChainBody): string {
  return createHash('sha256').update(`${prevHash ?? ''}|${stable(body)}`).digest('hex');
}

export function chainBodyOf(doc: ChainDocLike): ChainBody {
  return {
    seq: Number(doc.seq ?? 0),
    actor: text(doc.actor) ?? '',
    actorRole: text(doc.actorRole) ?? '',
    action: text(doc.action) ?? '',
    entity: text(doc.entity) ?? '',
    entityId: text(doc.entityId),
    patient: text(doc.patient),
    requestId: text(doc.requestId),
    ip: text(doc.ip),
    metadata: (doc.metadata as Record<string, unknown> | null) ?? null,
    at: new Date(doc.at).toISOString(),
  };
}

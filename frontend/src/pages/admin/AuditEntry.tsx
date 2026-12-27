import { useEffect, useState } from 'react';
import { useFormatters, useI18n } from '../../lib/i18n';
import { useClinical } from '../../lib/clinical-i18n';
import { GhostButton, PrimaryButton, StatusChip, type Tone } from '../../components/console';
import { dayMonthYearTime } from './dates';
import { entityLabel, entityPluralLabel } from './labels';

export type AuditEntryRow = {
  id: string;
  actorId: string;
  actorName: string | null;
  actorRole: string;
  action: string;
  entity: string;
  entityId: string | null;
  patientId: string | null;
  patientName: string | null;
  requestId: string | null;
  ip: string | null;
  metadata: Record<string, unknown> | null;
  at: string;
};

const ACTION_TONE: Record<string, Tone> = {
  create: 'green',
  update: 'blue',
  read: 'slate',
  list: 'slate',
  delete: 'red',
  restore: 'violet',
  purge: 'red',
  cancel: 'amber',
  complete: 'green',
  no_show: 'amber',
  block: 'red',
  unblock: 'teal',
  check_in: 'teal',
  payment: 'green',
  refund: 'violet',
  void: 'red',
  claim: 'violet',
  checkout: 'teal',
  result: 'blue',
};

/** A value as it can be read in an audit entry: strings plain, the rest as JSON. */
function readValue(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

/**
 * One audit entry in full, from admin_audit_log_vibrant: who acted, the request behind
 * it, the record it touched, and the payload the service recorded. The collection is
 * append-only, so the panel says that instead of showing a verification badge: the hash
 * chain that could back a badge ships only in the optional backend patch, so the console
 * cannot promise it for every deployment.
 */
export function AuditEntryPanel({
  entry,
  actionLabel,
  roleLabel,
  onClose,
}: {
  entry: AuditEntryRow;
  actionLabel: (value: string) => string;
  roleLabel: (value: string) => string;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const f = useFormatters();
  const { tr } = useClinical();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  /** An entry with no record id points at the whole collection (a list or an export). */
  const collectionEntry = entry.entityId === null;

  const download = () => {
    const blob = new Blob([JSON.stringify(entry, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `audit-${entry.id}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const payload = entry.metadata && Object.keys(entry.metadata).length > 0 ? Object.entries(entry.metadata) : [];
  const field = 'font-caption-bold text-[10px] uppercase tracking-[0.1em] text-on-surface-variant';
  const value = 'mt-0.5 break-words font-body-md text-body-md text-on-surface';

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button aria-label={t('adm.audit.close')} className="absolute inset-0 bg-on-surface/35" onClick={onClose} type="button" />
      <aside className="relative flex h-full w-full max-w-[460px] flex-col border-s border-outline-variant/60 bg-surface-container-lowest shadow-[-8px_0_28px_rgba(19,27,46,0.16)]">
        <div className="flex items-start justify-between gap-3 border-b border-outline-variant/60 px-4 py-3.5">
          <div className="min-w-0">
            <p className="font-caption-bold text-[10px] uppercase tracking-[0.12em] text-on-surface-variant">{t('adm.audit.details')}</p>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <StatusChip tone={ACTION_TONE[entry.action] ?? 'slate'}>{actionLabel(entry.action)}</StatusChip>
              <span className="font-caption text-[11px] text-on-surface-variant">{entityLabel(t, entry.entity)}</span>
            </div>
            <p className="mt-1 font-caption text-[11px] tabular-nums text-on-surface-variant">{dayMonthYearTime(f, entry.at)}</p>
          </div>
          <button
            aria-label={t('adm.audit.close')}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-on-surface-variant transition-colors hover:bg-surface-container-low"
            onClick={onClose}
            type="button"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3.5">
          <div>
            <p className={field}>{t('adm.audit.actor')}</p>
            <p className={value}>{entry.actorName ? tr(entry.actorName) : '—'}</p>
            <p className="font-caption text-[11px] text-on-surface-variant">{roleLabel(entry.actorRole)}</p>
          </div>

          <div>
            <p className={field}>{collectionEntry ? t('adm.audit.subjectPlural') : t('adm.audit.subject')}</p>
            <p className={value}>{collectionEntry ? entityPluralLabel(t, entry.entity) : entityLabel(t, entry.entity)}</p>
            {collectionEntry ? (
              <p className="font-caption text-[11px] text-on-surface-variant">{t('adm.audit.collectionLevel')}</p>
            ) : (
              <p className="font-caption text-[11px] text-on-surface-variant" dir="ltr">
                {entry.entityId ?? '—'}
              </p>
            )}
          </div>

          <div>
            <p className={field}>{t('adm.audit.patient')}</p>
            <p className={value}>
              {entry.patientName
                ? tr(entry.patientName)
                : collectionEntry
                  ? t('adm.audit.listView')
                  : t('adm.audit.noPatient')}
            </p>
            {entry.patientId && (
              <p className="font-caption text-[11px] text-on-surface-variant" dir="ltr">
                {entry.patientId}
              </p>
            )}
          </div>

          <div>
            <p className={field}>{t('adm.audit.request')}</p>
            <div className="mt-0.5 flex items-center gap-1.5">
              <p className="min-w-0 flex-1 truncate font-caption text-[11px] tabular-nums text-on-surface" dir="ltr" title={entry.requestId ?? undefined}>
                {entry.requestId ?? t('adm.audit.notRecorded')}
              </p>
              {entry.requestId && <CopyButton value={entry.requestId} label={t('adm.audit.copy')} />}
            </div>
          </div>

          <div>
            <p className={field}>{t('adm.audit.ip')}</p>
            <p className="mt-0.5 font-caption text-[11px] tabular-nums text-on-surface" dir="ltr">
              {entry.ip ?? t('adm.audit.notRecorded')}
            </p>
          </div>

          <div>
            <p className={field}>{t('adm.audit.entryId')}</p>
            <div className="mt-0.5 flex items-center gap-1.5">
              <p className="min-w-0 flex-1 break-all font-caption text-[11px] tabular-nums text-on-surface" dir="ltr">
                {entry.id}
              </p>
              <CopyButton value={entry.id} label={t('adm.audit.copyEntry')} />
            </div>
          </div>

          <div className="rounded-xl border border-outline-variant/60 p-3">
            <p className={field}>{t('adm.audit.payload')}</p>
            {payload.length === 0 ? (
              <p className="mt-1 font-caption text-[11px] text-on-surface-variant">{t('adm.audit.noPayload')}</p>
            ) : (
              <dl className="mt-1.5 space-y-1.5">
                {payload.map(([key, raw]) => (
                  <div className="flex items-start justify-between gap-3" key={key}>
                    <dt className="shrink-0 font-caption text-[11px] text-on-surface-variant" dir="ltr">
                      {key}
                    </dt>
                    <dd className="min-w-0 break-all text-end font-caption text-[11px] tabular-nums text-on-surface" dir="ltr">
                      {readValue(raw)}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </div>

          <div className="flex items-start gap-2 rounded-xl bg-surface-container-low px-3 py-2.5">
            <span className="material-symbols-outlined text-[16px] text-primary">lock</span>
            <p className="font-caption text-[11px] leading-4 text-on-surface-variant">{t('adm.audit.appendOnly')}</p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-outline-variant/60 px-4 py-3">
          <GhostButton icon="close" onClick={onClose}>
            {t('adm.audit.close')}
          </GhostButton>
          <PrimaryButton icon="download" onClick={download}>
            {t('adm.audit.download')}
          </PrimaryButton>
        </div>
      </aside>
    </div>
  );
}

/** Copies a long identifier and confirms in place for a moment. */
function CopyButton({ value, label }: { value: string; label: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  /** Clipboard API where it is allowed, a selection copy where it is not. */
  const copy = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
        setCopied(true);
        return;
      }
    } catch {
      // fall through to the selection copy
    }
    const field = document.createElement('textarea');
    field.value = value;
    field.setAttribute('readonly', '');
    field.style.position = 'fixed';
    field.style.opacity = '0';
    document.body.appendChild(field);
    field.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(field);
    if (ok) setCopied(true);
  };

  return (
    <button
      type="button"
      onClick={() => {
        void copy();
      }}
      title={copied ? t('adm.audit.copied') : label}
      aria-label={copied ? t('adm.audit.copied') : label}
      className="grid size-6 shrink-0 place-items-center rounded-md text-on-surface-variant transition-colors hover:bg-surface-container-high hover:text-on-surface"
    >
      <span className="material-symbols-outlined text-[15px]">
        {copied ? 'check' : 'content_copy'}
      </span>
    </button>
  );
}

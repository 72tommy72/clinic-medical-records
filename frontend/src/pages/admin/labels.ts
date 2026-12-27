/**
 * Labels for the records an audit entry points at. Every entity the API can record has
 * a translation; anything new reads as words rather than printing a raw i18n key.
 */
const ENTITIES = [
  'appointment',
  'invoice',
  'patient',
  'user',
  'medical_visit',
  'prescription',
  'result',
  'patient_history',
  'medical_file',
  'doctor',
  'billing_service',
  'branch',
  'insurer',
  'online_payment',
  'diagnostic_test',
  'diagnostic_order',
  'audit_log',
] as const;

export function entityLabel(translate: (key: never) => string, value: string): string {
  if ((ENTITIES as readonly string[]).includes(value)) return translate(`adm.entity.${value}` as never);
  return value.replace(/_/g, ' ');
}

/**
 * The collection name, for an entry that points at a whole table rather than one record
 * (a list, an export). Same dictionary, plural keys, same fallback.
 */
export function entityPluralLabel(translate: (key: never) => string, value: string): string {
  if ((ENTITIES as readonly string[]).includes(value)) {
    return translate(`adm.entity.plural.${value}` as never);
  }
  return value.replace(/_/g, ' ');
}

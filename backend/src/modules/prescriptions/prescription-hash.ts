import { createHash } from 'crypto';

/**
 * sha256 over what a prescription's document prints about one drug. The verify page
 * recomputes it from the stored row: equal means the printout still matches the record.
 */
export function prescriptionHash(row: {
  verificationCode?: string | null;
  medicationName: string;
  dosage: string;
  duration: string;
  dosageForm?: string | null;
  packSize?: string | null;
  refills?: number;
  patient?: unknown;
  doctor?: unknown;
}): string {
  const parts = [
    row.verificationCode ?? '',
    row.medicationName,
    row.dosage,
    row.duration,
    row.dosageForm ?? '',
    row.packSize ?? '',
    String(row.refills ?? 0),
    row.patient ? String(row.patient) : '',
    row.doctor ? String(row.doctor) : '',
  ];
  return createHash('sha256').update(parts.join('\u001f')).digest('hex');
}

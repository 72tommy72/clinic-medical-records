import type { ResultFlag } from './schemas/diagnostic-order.schema';

export interface Ranges {
  referenceLow: number | null;
  referenceHigh: number | null;
  criticalLow: number | null;
  criticalHigh: number | null;
}

/**
 * "7.2" → 7.2; "< 5", "Negative" → null. Accepts a decimal comma ("5,4"). A comma
 * followed by exactly three digits ("250,000", "1,025") could be a thousands separator
 * or a decimal comma, so it is not read as a number: no automatic flag (the doctor's
 * `abnormal` choice decides) rather than a wrong one. Type such values without the
 * separator (250000) to have them flagged and charted.
 */
export function numericValueOf(value: string): number | null {
  const raw = value.trim();
  if (/^-?\d{1,3}(,\d{3})+$/.test(raw)) return null;
  const text = raw.replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(text)) return null;
  return Number(text);
}

/**
 * The flag of a result: critical beyond the critical limits, low / high outside the
 * reference range, normal inside it. Without a number or a range, the reporting
 * doctor's `abnormal` choice decides (null when they didn't say).
 */
export function flagOf(
  numericValue: number | null,
  ranges: Ranges,
  abnormal?: boolean,
): ResultFlag | null {
  if (numericValue !== null) {
    if (ranges.criticalLow !== null && numericValue < ranges.criticalLow)
      return 'critical_low';
    if (ranges.criticalHigh !== null && numericValue > ranges.criticalHigh)
      return 'critical_high';
    const hasRange =
      ranges.referenceLow !== null || ranges.referenceHigh !== null;
    if (hasRange) {
      if (ranges.referenceLow !== null && numericValue < ranges.referenceLow)
        return 'low';
      if (ranges.referenceHigh !== null && numericValue > ranges.referenceHigh)
        return 'high';
      return 'normal';
    }
  }
  if (abnormal === undefined) return null;
  return abnormal ? 'abnormal' : 'normal';
}

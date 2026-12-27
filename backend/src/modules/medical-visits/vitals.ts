/** Limits for vital signs: generous enough for any real reading, strict enough to catch typos. */
export const VITAL_LIMITS = {
  systolic: { min: 50, max: 260, unit: 'mmHg', integer: true },
  diastolic: { min: 30, max: 160, unit: 'mmHg', integer: true },
  heartRate: { min: 20, max: 250, unit: 'bpm', integer: true },
  respiratoryRate: { min: 5, max: 80, unit: 'breaths/min', integer: true },
  temperatureC: { min: 30, max: 45, unit: '°C', integer: false },
  oxygenSaturation: { min: 50, max: 100, unit: '%', integer: true },
  weightKg: { min: 0.5, max: 400, unit: 'kg', integer: false },
  heightCm: { min: 30, max: 250, unit: 'cm', integer: false },
  bloodGlucoseMgDl: { min: 20, max: 800, unit: 'mg/dL', integer: true },
} as const;

export type VitalName = keyof typeof VITAL_LIMITS;
export type VitalValues = Partial<Record<VitalName, number | null>>;

/** Body-mass index from weight and height, one decimal; null when either is missing. */
export function bmiOf(v: VitalValues | null | undefined): number | null {
  if (!v?.weightKg || !v?.heightCm) return null;
  const metres = v.heightCm / 100;
  return Math.round((v.weightKg / (metres * metres)) * 10) / 10;
}

/** Only the recorded values; null when nothing was recorded. */
export function compactVitals(
  v: VitalValues | null | undefined,
): VitalValues | null {
  if (!v) return null;
  const entries = (Object.keys(VITAL_LIMITS) as VitalName[])
    .filter((k) => v[k] !== undefined && v[k] !== null)
    .map((k) => [k, v[k]] as const);
  return entries.length ? Object.fromEntries(entries) : null;
}

/** A readable reason when the values contradict each other, or null. */
export function vitalsProblem(
  v: VitalValues | null | undefined,
): string | null {
  if (v?.systolic && v?.diastolic && v.diastolic >= v.systolic)
    return 'Diastolic pressure must be lower than systolic pressure';
  return null;
}

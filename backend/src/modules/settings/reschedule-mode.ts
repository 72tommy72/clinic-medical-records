/**
 * How the clinic handles a patient moving an appointment to another time.
 *
 * `same_booking` keeps the appointment and changes its date and time, so the booking
 * number the patient already has stays valid. `rebook` treats the old slot as given up
 * and issues a new booking. `priority_new_booking` does the same, and the new booking
 * goes to the front of the queue on arrival.
 */
export const RESCHEDULE_MODES = [
  'same_booking',
  'rebook',
  'priority_new_booking',
] as const;

export type RescheduleMode = (typeof RESCHEDULE_MODES)[number];

/** A doctor can follow the clinic's setting instead of choosing one. */
export const DOCTOR_RESCHEDULE_MODES = ['inherit', ...RESCHEDULE_MODES] as const;

export type DoctorRescheduleMode = (typeof DOCTOR_RESCHEDULE_MODES)[number];

export const DEFAULT_RESCHEDULE_MODE: RescheduleMode = 'same_booking';

export function isRescheduleMode(value: unknown): value is RescheduleMode {
  return (
    typeof value === 'string' &&
    (RESCHEDULE_MODES as readonly string[]).includes(value)
  );
}

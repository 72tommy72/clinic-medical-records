export enum Role {
  Admin = 'admin',
  Doctor = 'doctor',
  Patient = 'patient',
  /** Front desk: books and changes appointments for every doctor; never sees medical data. */
  Receptionist = 'receptionist',
  /**
   * Lab and imaging staff: see the lab/imaging orders (tests, patient name, the
   * doctor's notes) and enter results; nothing else clinical.
   */
  Lab = 'lab',
}

export const ALL_ROLES: readonly Role[] = [
  Role.Admin,
  Role.Doctor,
  Role.Patient,
  Role.Receptionist,
  Role.Lab,
];

/** Roles that may read clinical records (each within its own scope). */
export const CLINICAL_ROLES: readonly Role[] = [
  Role.Patient,
  Role.Doctor,
  Role.Admin,
];

/** Who enters lab and imaging results (the ordering doctor, lab staff, admins). */
export const RESULT_ENTRY_ROLES: readonly Role[] = [
  Role.Doctor,
  Role.Lab,
  Role.Admin,
];

/** Staff who manage the appointment book for every doctor. */
export const FRONT_DESK_ROLES: readonly Role[] = [
  Role.Admin,
  Role.Receptionist,
];

export class WorkingHoursResponse {
  dayOfWeek!: number;
  start!: string;
  end!: string;
  /** Null for a clinic without branches. */
  branchId!: string | null;
}

export class DoctorResponse {
  /** What a reschedule of this doctor's appointments does; `inherit` follows the clinic. */
  rescheduleMode?:
    | 'inherit'
    | 'same_booking'
    | 'rebook'
    | 'priority_new_booking';

  id!: string;
  userId!: string;
  name!: string;
  specialization!: string;
  bio!: string | null;
  /** Licence / medical registration number; null when the clinic has not recorded one. */
  licenseNumber!: string | null;
  /** Medical Syndicate registration number, printed on prescriptions. */
  syndicateNumber!: string | null;
  slotMinutes!: number;
  schedule!: WorkingHoursResponse[];
  /** In the clinic currency's minor unit (see GET /clinic). */
  consultationFee!: number;
  active!: boolean;
}

/** Compact doctor reference embedded in appointments, visits and prescriptions. */
export class DoctorSummary {
  id!: string;
  name!: string;
  specialization!: string;
  /** Carried so a printed prescription can show the prescriber's registration. */
  licenseNumber?: string | null;
  syndicateNumber?: string | null;
}

/** Admin view of a doctor: the directory profile plus the account's state. */
export class AdminDoctorResponse extends DoctorResponse {
  email!: string;
  phone!: string | null;
  isBlocked!: boolean;
  /** Null until the doctor signs in for the first time (invitation still pending). */
  lastLoginAt!: Date | null;
  twoFactorEnabled!: boolean;
}

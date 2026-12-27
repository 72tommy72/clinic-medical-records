import { BranchSummary } from '../../branches/dto/branch.response';
import { DoctorSummary } from '../../doctors/dto/doctor.response';
import { PatientSummary } from '../../patients/dto/patient.response';
import { AppointmentStatus } from '../schemas/appointment.schema';
import type { RescheduleMode } from '../../settings/reschedule-mode';

/** The patient as the appointment book shows them (staff need to call and greet them). */
export class AppointmentPatient extends PatientSummary {
  phone!: string | null;
  gender!: 'male' | 'female' | null;
  /** ISO date (YYYY-MM-DD). */
  dateOfBirth!: string | null;
}

export class AppointmentResponse {
  id!: string;
  patient!: AppointmentPatient;
  doctor!: DoctorSummary;
  startsAt!: Date;
  endsAt!: Date;
  status!: AppointmentStatus;
  reason!: string | null;
  /** Who booked it: the patient, the front desk or an admin (null for old records). */
  bookedBy!: 'patient' | 'receptionist' | 'admin' | null;
  cancelledAt!: Date | null;
  /** Who cancelled: the patient themselves, or the clinic (null for old records). */
  cancelledBy!: 'patient' | 'clinic' | null;
  cancellationReason!: string | null;
  completedAt!: Date | null;
  /** When the front desk checked the patient in (null until they arrive). */
  checkedInAt!: Date | null;
  /** Where it takes place (null for a clinic without branches). */
  branch!: BranchSummary | null;
  /** Set when it moved to another branch with the doctor's hours (same time). */
  branchChangedAt!: Date | null;
  createdAt!: Date;
  updatedAt!: Date;
  /** Only on a reschedule that issued a new booking: which mode ran, and what it replaced. */
  reschedule?: { mode: RescheduleMode; previousAppointmentId: string | null };
}

export class SlotResponse {
  startsAt!: Date;
  endsAt!: Date;
  available!: boolean;
  /** Why the slot can't be booked: already started, taken, or the doctor is away. */
  unavailableReason!: 'past' | 'booked' | 'time_off' | null;
  /** Where the doctor works at that time (null for a clinic without branches). */
  branch!: BranchSummary | null;
}

/** A period the doctor is away, or the clinic is closed (no reason: it's public). */
export class AwayPeriodResponse {
  startsAt!: Date;
  endsAt!: Date;
  /** doctor: their leave; clinic: a clinic-wide closure (a holiday). */
  kind!: 'doctor' | 'clinic';
}

export class DaySlotsResponse {
  doctorId!: string;
  date!: string;
  timezone!: string;
  slotMinutes!: number;
  slots!: SlotResponse[];
  /** Absences overlapping the day, whole periods (for "away 20–24 Oct" banners). */
  away!: AwayPeriodResponse[];
}

export class QueueEntryResponse extends AppointmentResponse {
  /** Minutes since check-in (null until the patient arrives). */
  waitingMinutes!: number | null;
  /** Not checked in yet and the start time has passed. */
  late!: boolean;
}

/** Today's queue in the clinic's timezone. */
export class QueueResponse {
  date!: string;
  timezone!: string;
  /** The filters applied (a receptionist's own branch is the default). */
  doctorId!: string | null;
  branchId!: string | null;
  /** Checked in and waiting, in appointment order. */
  waiting!: QueueEntryResponse[];
  /** Scheduled for today, not arrived yet. */
  expected!: QueueEntryResponse[];
  /** Completed or no-show today. */
  doneToday!: number;
}

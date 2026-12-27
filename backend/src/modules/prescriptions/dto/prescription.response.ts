import { DoctorSummary } from '../../doctors/dto/doctor.response';
import { PatientSummary } from '../../patients/dto/patient.response';

export class PrescriptionResponse {
  id!: string;
  visitId!: string;
  patient!: PatientSummary;
  doctor!: DoctorSummary;
  medicationName!: string;
  dosage!: string;
  duration!: string;
  instructions!: string | null;
  /** The form the medicine comes in ("Film-coated tablet"); null when not recorded. */
  dosageForm!: string | null;
  /** One dispensed pack ("1 strip (10 tablets)"); null when not recorded. */
  packSize!: string | null;
  /** Further dispensings allowed; 0 is a single, non-repeatable order. */
  refills!: number;
  /** The number printed on the document ("RX-2026-000042"), one per visit. */
  documentNumber!: string | null;
  /** The identifier the printed QR carries; null on rows written before the QR existed. */
  verificationCode!: string | null;
  /** sha256 over the printed content; null on rows written before the QR existed. */
  contentHash!: string | null;
  createdAt!: Date;
  updatedAt!: Date;
}

import { DoctorSummary } from '../../doctors/dto/doctor.response';
import { PatientSummary } from '../../patients/dto/patient.response';

export class VitalsResponse {
  systolic?: number;
  diastolic?: number;
  heartRate?: number;
  respiratoryRate?: number;
  temperatureC?: number;
  oxygenSaturation?: number;
  weightKg?: number;
  heightCm?: number;
  bloodGlucoseMgDl?: number;
  /** Computed from weight and height. */
  bmi!: number | null;
}

export class VisitResponse {
  id!: string;
  patient!: PatientSummary;
  doctor!: DoctorSummary;
  appointmentId!: string | null;
  complaint!: string;
  diagnosis!: string;
  notes!: string | null;
  vitals!: VitalsResponse | null;
  createdAt!: Date;
  updatedAt!: Date;
}

/** One visit's vital signs, for trend charts. */
export class VitalsEntryResponse {
  visitId!: string;
  recordedAt!: Date;
  doctor!: DoctorSummary;
  vitals!: VitalsResponse;
}

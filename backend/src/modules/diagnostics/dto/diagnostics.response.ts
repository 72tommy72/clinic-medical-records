import { DoctorSummary } from '../../doctors/dto/doctor.response';
import { PatientSummary } from '../../patients/dto/patient.response';
import type {
  OrderStatus,
  ResultFlag,
} from '../schemas/diagnostic-order.schema';
import type { TestType } from '../schemas/diagnostic-test.schema';

export class DiagnosticTestResponse {
  id!: string;
  name!: string;
  code!: string | null;
  type!: TestType;
  unit!: string | null;
  referenceLow!: number | null;
  referenceHigh!: number | null;
  referenceText!: string | null;
  criticalLow!: number | null;
  criticalHigh!: number | null;
  billingServiceId!: string | null;
  active!: boolean;
}

export class ResultedBySummary {
  id!: string;
  name!: string;
}

export class TestResultResponse {
  value!: string;
  numericValue!: number | null;
  flag!: ResultFlag | null;
  comment!: string | null;
  report!: string | null;
  fileIds!: string[];
  resultedAt!: Date;
  /** Who entered the result (a doctor, lab staff or an admin). */
  resultedBy!: ResultedBySummary;
}

export class OrderItemResponse {
  id!: string;
  testId!: string;
  name!: string;
  type!: TestType;
  unit!: string | null;
  /** "70–99", "< 5", "Negative"… as it was when ordered. */
  referenceRange!: string | null;
  /** The limits behind `referenceRange` and the flags, as they were when ordered. */
  referenceLow!: number | null;
  referenceHigh!: number | null;
  criticalLow!: number | null;
  criticalHigh!: number | null;
  /** Null until resulted (and, for the patient, until the whole order is complete). */
  result!: TestResultResponse | null;
}

export class DiagnosticOrderResponse {
  id!: string;
  patient!: PatientSummary;
  doctor!: DoctorSummary;
  visitId!: string;
  priority!: 'routine' | 'urgent';
  clinicalNotes!: string | null;
  status!: OrderStatus;
  items!: OrderItemResponse[];
  createdAt!: Date;
  completedAt!: Date | null;
  cancelledAt!: Date | null;
  cancelReason!: string | null;
}

/** One numeric result, for a trend chart. */
export class ResultPointResponse {
  orderId!: string;
  testId!: string;
  name!: string;
  value!: string;
  numericValue!: number | null;
  unit!: string | null;
  flag!: ResultFlag | null;
  referenceRange!: string | null;
  /** Limits for drawing the normal band on the chart. */
  referenceLow!: number | null;
  referenceHigh!: number | null;
  criticalLow!: number | null;
  criticalHigh!: number | null;
  /** The doctor who ordered the test. */
  doctor!: DoctorSummary;
  resultedAt!: Date;
}

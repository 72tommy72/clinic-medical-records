/** Shapes returned by the clinic API, only the fields these screens read. */

export type Role = 'patient' | 'doctor' | 'receptionist' | 'lab' | 'admin';

export type User = {
  id: string;
  name: string;
  email: string;
  role: Role;
  isConfirmed: boolean;
  phone: string | null;
  address: string | null;
  gender: 'male' | 'female' | null;
  dateOfBirth: string | null;
  appointmentReminders: boolean;
  smsNotifications: boolean;
  pushNotifications: boolean;
  phoneChannel: 'sms' | 'whatsapp' | null;
  language: 'en' | 'ar';
  twoFactorEnabled: boolean;
  lastLoginAt: string | null;
  patientId: string | null;
};

export type Insurance = {
  insurerId: string;
  insurerName: string;
  memberNumber: string;
  coveragePercent: number | null;
  validUntil: string | null;
};

export type Patient = {
  id: string;
  userId: string;
  /** The clinic's medical record number (MRN-001042), issued at registration. */
  medicalRecordNumber: string | null;
  name: string;
  email: string | null;
  phone: string | null;
  gender: 'male' | 'female' | null;
  dateOfBirth: string | null;
  bloodType: string | null;
  chronicDiseases: string[];
  allergies: string[];
  emergencyContact: { name: string; relation: string; phone: string } | null;
  insurance: Insurance | null;
};

export type DoctorSummary = {
  id: string;
  name: string;
  specialization: string;
  /** Registration numbers, carried so a printed prescription can show them. */
  licenseNumber?: string | null;
  syndicateNumber?: string | null;
};

export type ResultFlag = 'normal' | 'high' | 'low' | 'critical_high' | 'critical_low' | 'abnormal';

export type TestResult = {
  value: string;
  numericValue: number | null;
  flag: ResultFlag | null;
  comment: string | null;
  report: string | null;
  fileIds: string[];
  resultedAt: string;
  resultedBy: { id: string; name: string };
};

export type OrderItem = {
  id: string;
  testId: string;
  name: string;
  type: 'lab' | 'imaging';
  unit: string | null;
  referenceRange: string | null;
  referenceLow: number | null;
  referenceHigh: number | null;
  criticalLow: number | null;
  criticalHigh: number | null;
  result: TestResult | null;
};

export type DiagnosticOrder = {
  id: string;
  patient: { id: string; name: string };
  doctor: DoctorSummary;
  visitId: string;
  priority: 'routine' | 'urgent';
  clinicalNotes: string | null;
  status: 'ordered' | 'in_progress' | 'completed' | 'cancelled';
  items: OrderItem[];
  createdAt: string;
  completedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
};

export type Prescription = {
  id: string;
  visitId: string;
  medicationName: string;
  dosage: string;
  duration: string;
  instructions: string | null;
  /** The form the medicine comes in ("Film-coated tablet"); null when not recorded. */
  dosageForm: string | null;
  /** One dispensed pack ("1 strip (10 tablets)"). */
  packSize: string | null;
  /** Further dispensings allowed; 0 is a single, non-repeatable order. */
  refills: number;
  /** The number printed on the document ("RX-2026-000042"), one per visit. */
  documentNumber: string | null;
  /** The identifier the printed QR carries. */
  verificationCode: string | null;
  /** sha256 over the printed content. */
  contentHash: string | null;
  createdAt: string;
};

export type Vitals = {
  systolic: number | null;
  diastolic: number | null;
  heartRate: number | null;
  temperatureC: number | null;
  oxygenSaturation: number | null;
  weightKg: number | null;
  heightCm: number | null;
  bmi: number | null;
};

export type MedicalFile = {
  id: string;
  title: string;
  kind: string;
  createdAt: string;
};

export type HistoryEntry = {
  id: string;
  patient: { id: string; name: string; medicalRecordNumber?: string | null };
  doctor: DoctorSummary;
  appointmentId: string;
  complaint: string | null;
  diagnosis: string | null;
  notes: string | null;
  vitals: Vitals | null;
  createdAt: string;
  updatedAt: string;
  prescriptions: Prescription[];
  files: MedicalFile[];
  orders: DiagnosticOrder[];
};

export type ResultPoint = {
  orderId: string;
  testId: string;
  name: string;
  value: string;
  numericValue: number | null;
  unit: string | null;
  flag: ResultFlag | null;
  referenceRange: string | null;
  referenceLow: number | null;
  referenceHigh: number | null;
  criticalLow: number | null;
  criticalHigh: number | null;
  doctor: DoctorSummary;
  resultedAt: string;
};

export type Appointment = {
  id: string;
  patient: {
    id: string;
    name: string;
    phone?: string | null;
    medicalRecordNumber?: string | null;
  };
  doctor: DoctorSummary;
  startsAt: string;
  endsAt: string;
  status: 'scheduled' | 'completed' | 'cancelled' | 'no_show';
  reason: string | null;
  branch: { id: string; name: string; address: string | null } | null;
  bookedBy: string | null;
  createdAt: string;
  cancelledAt: string | null;
  cancelledBy: string | null;
  cancellationReason: string | null;
  completedAt: string | null;
  checkedInAt: string | null;
  branchChangedAt: string | null;
};

export type Invoice = {
  id: string;
  number: string;
  doctor: DoctorSummary | null;
  branch: { id: string; name: string; address: string | null } | null;
  lines: { description: string; quantity: number; unitPrice: number; total: number; taxable?: boolean }[];
  subtotal: number;
  discount: number;
  taxRate: number;
  tax: number;
  total: number;
  coverage: { insurerName: string; memberNumber: string; percent: number | null } | null;
  patientShare: number;
  insurerShare: number;
  amountPaid: number;
  amountRefunded: number;
  balance: number;
  status: 'draft' | 'issued' | 'partially_paid' | 'paid' | 'void' | 'refunded' | 'awaiting_insurer';
  currency: string;
  payments: {
    id: string;
    kind: 'payment' | 'refund';
    payer: 'patient' | 'insurer';
    amount: number;
    method: string;
    reference: string | null;
    at: string;
  }[];
  issuedAt: string;
};

export type Clinic = {
  name: string;
  timezone: string;
  currency: string;
  currencyDecimals: number;
  languages: string[];
  cancellationCutoffHours: number;
  messaging: { sms: boolean; whatsapp: boolean; push: boolean; defaultPhoneChannel: 'sms' | 'whatsapp' };
  bookingHorizonDays: number;
  onlinePayments: boolean;
  /** The clinic's own registrations, printed on its documents. */
  licenseNumber: string | null;
  taxRegistrationNumber: string | null;
  complianceStatementEn: string | null;
  complianceStatementAr: string | null;
  branches: { id: string; name: string; address: string | null; phone: string | null }[];
};

/** What a scanned prescription QR answers with (GET /verify/prescriptions/:code). */
export type PrescriptionVerification = {
  found: boolean;
  identifier: string | null;
  issuedAt: string | null;
  clinic: { name: string; licenseNumber: string | null; taxRegistrationNumber: string | null } | null;
  doctor: {
    name: string;
    specialization: string;
    licenseNumber: string | null;
    syndicateNumber: string | null;
  } | null;
  patient: { initials: string } | null;
  drugs: {
    name: string;
    dosage: string;
    duration: string;
    dosageForm: string | null;
    packSize: string | null;
    refills: number;
  }[];
  hash: string | null;
  hashMatches: boolean;
};

export type Paginated<T> = {
  data: T[];
  meta: { page: number; limit: number; total: number; totalPages: number };
};

export type LoginResponse = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  twoFactorSetupRequired: boolean;
  user: User;
};

import { PatientSummary } from '../../patients/dto/patient.response';

export class UploaderSummary {
  id!: string;
  name!: string;
}

export class MedicalFileResponse {
  id!: string;
  visitId!: string;
  patient!: PatientSummary;
  uploadedBy!: UploaderSummary;
  kind!: 'pdf' | 'image';
  mimeType!: string;
  originalName!: string;
  sizeBytes!: number;
  description!: string | null;
  /**
   * Set while the file belongs to a lab/imaging order that isn't complete: the patient
   * doesn't see it until then. Never set in the patient's own view.
   */
  heldForOrderId!: string | null;
  createdAt!: Date;
}

export class DownloadUrlResponse {
  /** Signed URL; stops working at expiresAt. */
  url!: string;
  expiresAt!: Date;
}

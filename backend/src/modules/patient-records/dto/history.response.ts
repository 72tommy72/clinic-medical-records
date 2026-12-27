import { DiagnosticOrderResponse } from '../../diagnostics/dto/diagnostics.response';
import { MedicalFileResponse } from '../../medical-files/dto/medical-file.response';
import { VisitResponse } from '../../medical-visits/dto/visit.response';
import { PrescriptionResponse } from '../../prescriptions/dto/prescription.response';

/** One visit with everything attached to it: the unit of a patient's medical history. */
export class HistoryEntryResponse extends VisitResponse {
  prescriptions!: PrescriptionResponse[];
  files!: MedicalFileResponse[];
  /** Lab and imaging orders placed at this visit (results shown to patients once complete). */
  orders!: DiagnosticOrderResponse[];
}

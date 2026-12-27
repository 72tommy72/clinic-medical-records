/** What a scanned prescription QR is allowed to reveal: no contact details, no history. */
export class VerifiedDrugResponse {
  name!: string;
  dosage!: string;
  duration!: string;
  /** "Film-coated tablet"; null when the record does not say. */
  dosageForm!: string | null;
  /** "1 strip (10 tablets)". */
  packSize!: string | null;
  /** Further dispensings allowed; 0 is a single order. */
  refills!: number;
}

export class PrescriptionVerificationResponse {
  /** False when no live prescription holds this code. */
  found!: boolean;
  /** The identifier printed on the document (8 characters). */
  identifier!: string | null;
  issuedAt!: string | null;
  clinic!: {
    name: string;
    licenseNumber: string | null;
    taxRegistrationNumber: string | null;
  } | null;
  doctor!: {
    name: string;
    specialization: string;
    licenseNumber: string | null;
    syndicateNumber: string | null;
  } | null;
  /** The patient's initials only. The document itself carries the full name. */
  patient!: { initials: string } | null;
  drugs!: VerifiedDrugResponse[];
  /** The stamp issued with the document, and whether the record still matches it. */
  hash!: string | null;
  hashMatches!: boolean;
}

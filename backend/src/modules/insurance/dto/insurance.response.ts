export class InsurerResponse {
  id!: string;
  name!: string;
  defaultCoveragePercent!: number;
  phone!: string | null;
  email!: string | null;
  notes!: string | null;
  active!: boolean;
  /** Admins: patients with this insurer's card on file (null for the front desk). */
  insuredPatients!: number | null;
  /** Admins: claims not settled yet (pending, submitted or approved). */
  openClaims!: number | null;
  /** Admins: what the insurer still owes on them. */
  claimsDue!: number | null;
}

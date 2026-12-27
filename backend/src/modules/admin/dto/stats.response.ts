import { Role } from '../../../common/constants/role.enum';
import { BranchSummary } from '../../branches/dto/branch.response';
import { DoctorSummary } from '../../doctors/dto/doctor.response';

export class StatsTotals {
  appointments!: number;
  scheduled!: number;
  completed!: number;
  cancelled!: number;
  noShow!: number;
  /** Visits written in the range (with a branch: those of the branch's appointments). */
  visits!: number;
  /** New patient accounts in the range, always clinic-wide. */
  newPatients!: number;
}

export class StatsRates {
  /** cancelled / appointments, 0–1. */
  cancellation!: number;
  /** no-show / (completed + no-show), 0–1. */
  noShow!: number;
}

export class DayStats {
  /** YYYY-MM-DD in the clinic timezone. */
  date!: string;
  total!: number;
  scheduled!: number;
  completed!: number;
  cancelled!: number;
  noShow!: number;
}

export class DoctorStats {
  doctor!: DoctorSummary;
  total!: number;
  completed!: number;
  cancelled!: number;
  noShow!: number;
}

export class BranchStats {
  /** Null: appointments without a branch. */
  branch!: BranchSummary | null;
  total!: number;
  completed!: number;
  cancelled!: number;
  noShow!: number;
}

export class StatsResponse {
  from!: Date;
  to!: Date;
  timezone!: string;
  /** The branch filter applied, if any. */
  branchId!: string | null;
  totals!: StatsTotals;
  rates!: StatsRates;
  byDay!: DayStats[];
  byDoctor!: DoctorStats[];
  byBranch!: BranchStats[];
}

/** An account created by an admin; the owner sets a password with the emailed code. */
export class CreatedAccountResponse {
  /** User id. */
  id!: string;
  name!: string;
  email!: string;
  role!: Role;
  /** True when the invitation email with the set-password code was sent. */
  inviteSent!: boolean;
}

export class CreatedDoctorResponse {
  id!: string;
  userId!: string;
  name!: string;
  email!: string;
  specialization!: string;
  /** True when the invitation email with the set-password code was sent. */
  inviteSent!: boolean;
}

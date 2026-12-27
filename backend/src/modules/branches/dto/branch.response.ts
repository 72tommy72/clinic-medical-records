export class BranchResponse {
  id!: string;
  name!: string;
  address!: string;
  phone!: string | null;
  mapUrl!: string | null;
  active!: boolean;
}

/** Compact branch reference embedded in slots, appointments and invoices. */
export class BranchSummary {
  id!: string;
  name!: string;
  address!: string;
}

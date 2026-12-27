/** Where a page sits in the whole list. */
export class PageMeta {
  /** 1-based. */
  page!: number;
  limit!: number;
  /** Matching items in the whole list. */
  total!: number;
  /** At least 1. */
  totalPages!: number;
}

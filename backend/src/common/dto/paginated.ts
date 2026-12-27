import { PageMeta } from './page.response';

export { PageMeta };

export interface Paginated<T> {
  data: T[];
  meta: PageMeta;
}

export function buildPage<T>(
  data: T[],
  total: number,
  page: number,
  limit: number,
): Paginated<T> {
  return {
    data,
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export function skipFor(page: number, limit: number): number {
  return (page - 1) * limit;
}

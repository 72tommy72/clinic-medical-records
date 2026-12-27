import { Transform } from 'class-transformer';

/**
 * A list in a query string: `?status=a,b` or `?status=a&status=b` → ['a', 'b'].
 * Blank parts are dropped.
 */
export const CommaList = () =>
  Transform(({ value }: { value: unknown }): unknown[] =>
    (Array.isArray(value) ? (value as unknown[]) : [value])
      .flatMap((v): unknown[] => (typeof v === 'string' ? v.split(',') : [v]))
      .map((v): unknown => (typeof v === 'string' ? v.trim() : v))
      .filter((v) => v !== '' && v !== undefined && v !== null),
  );

/** 'true' / 'false' in a query string → a boolean (anything else is left for the validator). */
export const QueryBoolean = () =>
  Transform(({ value }: { value: unknown }) =>
    value === 'true' ? true : value === 'false' ? false : value,
  );

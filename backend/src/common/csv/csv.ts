import { StreamableFile } from '@nestjs/common';
import { DateTime } from 'luxon';
import { Readable } from 'stream';
import { currencyDecimals } from '../i18n/money';

export type CsvValue = string | number | boolean | Date | null | undefined;

/** Byte-order mark: tells Excel the file is UTF-8 (Arabic names show correctly). */
const BOM = '\uFEFF';

/** At most this many rows per export (a year of a busy clinic fits easily). */
export const CSV_MAX_ROWS = 100_000;

/**
 * One cell. Text that a spreadsheet would run as a formula (=, +, -, @, tab, carriage
 * return) gets a leading apostrophe — except a plain negative number ("-150.00", a
 * refund), which stays a number; cells with commas, quotes or line breaks are quoted.
 */
export function csvCell(value: CsvValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number')
    return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  let text = value instanceof Date ? value.toISOString() : value;
  if (/^[=+\-@\t\r]/.test(text) && !/^-\d+(\.\d+)?$/.test(text))
    text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function csvLine(values: CsvValue[]): string {
  return `${values.map(csvCell).join(',')}\r\n`;
}

/** Minor units as a plain decimal for spreadsheets: 25000 EGP → "250.00". */
export function csvAmount(minor: number, currency: string): string {
  const digits = currencyDecimals(currency);
  return (minor / 10 ** digits).toFixed(digits);
}

/** "2026-10-16 10:30" in the clinic's timezone. */
export function csvDateTime(
  date: Date | null | undefined,
  zone: string,
): string {
  return date
    ? DateTime.fromJSDate(date, { zone }).toFormat('yyyy-MM-dd HH:mm')
    : '';
}

/**
 * A CSV download: UTF-8 with a byte-order mark (so Excel shows Arabic correctly),
 * CRLF line ends, written row by row as the rows are read.
 */
export function csvFile(
  filename: string,
  header: string[],
  rows: AsyncIterable<CsvValue[]> | Iterable<CsvValue[]>,
): StreamableFile {
  async function* lines(): AsyncGenerator<string> {
    yield `${BOM}${csvLine(header)}`;
    let count = 0;
    for await (const row of rows) {
      if (++count > CSV_MAX_ROWS) break;
      yield csvLine(row);
    }
  }
  return new StreamableFile(Readable.from(lines()), {
    type: 'text/csv; charset=utf-8',
    disposition: `attachment; filename="${filename.replace(/[^\w.-]/g, '_')}"`,
  });
}

/** Reads a cursor in batches (to look up names once per batch). */
export async function* batches<T>(
  source: AsyncIterable<T>,
  size = 500,
): AsyncGenerator<T[]> {
  let batch: T[] = [];
  for await (const item of source) {
    batch.push(item);
    if (batch.length >= size) {
      yield batch;
      batch = [];
    }
  }
  if (batch.length) yield batch;
}

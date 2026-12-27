import {
  batches,
  csvAmount,
  csvCell,
  csvDateTime,
  csvFile,
  csvLine,
} from './csv';

describe('CSV', () => {
  it('quotes what needs quoting', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a, b')).toBe('"a, b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('two\nlines')).toBe('"two\nlines"');
    expect(csvCell(null)).toBe('');
    expect(csvCell(12.5)).toBe('12.5');
    expect(csvCell(true)).toBe('yes');
    expect(csvCell('محمد')).toBe('محمد');
  });

  it('never lets a spreadsheet run a cell as a formula', () => {
    expect(csvCell('=HYPERLINK("http://x")')).toBe(
      '"\'=HYPERLINK(""http://x"")"',
    );
    expect(csvCell('+201001234567')).toBe("'+201001234567");
    expect(csvCell('-5+1')).toBe("'-5+1");
    expect(csvCell('-cmd|x')).toBe("'-cmd|x");
    // A negative amount ("-150.00", a refund) stays a number.
    expect(csvCell('-150.00')).toBe('-150.00');
    expect(csvCell('-5')).toBe('-5');
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(csvCell(-5)).toBe('-5'); // real numbers stay numbers
  });

  it('writes amounts and clinic-local times for spreadsheets', () => {
    expect(csvAmount(25000, 'EGP')).toBe('250.00');
    expect(csvAmount(1500, 'JPY')).toBe('1500');
    expect(csvAmount(12345, 'KWD')).toBe('12.345');
    expect(csvDateTime(new Date('2026-09-01T07:30:00Z'), 'Africa/Cairo')).toBe(
      '2026-09-01 10:30',
    );
    expect(csvLine(['a', 1, null])).toBe('a,1,\r\n');
  });

  it('streams a BOM, the header and the rows', async () => {
    const file = csvFile(
      'x.csv',
      ['Number', 'Total'],
      [
        ['INV-1', 250],
        ['INV-2', 'a, b'],
      ],
    );
    const chunks: string[] = [];
    for await (const chunk of file.getStream()) chunks.push(String(chunk));
    expect(chunks.join('')).toBe(
      '﻿Number,Total\r\nINV-1,250\r\nINV-2,"a, b"\r\n',
    );
  });

  it('groups a stream into batches', async () => {
    async function* numbers() {
      for (let i = 1; i <= 5; i++) yield await Promise.resolve(i);
    }
    const out: number[][] = [];
    for await (const batch of batches(numbers(), 2)) out.push(batch);
    expect(out).toEqual([[1, 2], [3, 4], [5]]);
  });
});

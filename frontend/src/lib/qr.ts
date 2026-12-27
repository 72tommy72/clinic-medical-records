/**
 * A small QR encoder: byte mode, error-correction level M, versions 1 to 10.
 *
 * It exists so the printed prescription can carry a scannable code without a dependency
 * (and without calling an outside service, which would put patient identifiers in
 * somebody else's logs). The output is a module matrix; the caller renders it as SVG.
 *
 * Reference: ISO/IEC 18004. Only what a URL needs is implemented, which keeps the tables
 * small enough to check by eye.
 */

/** Data codewords per version at level M. */
const DATA_CODEWORDS = [0, 16, 28, 44, 64, 86, 108, 124, 154, 182, 216];

/** Block structure at level M: [count, total codewords, data codewords] groups. */
const BLOCKS_M: Record<number, Array<[number, number, number]>> = {
  1: [[1, 26, 16]],
  2: [[1, 44, 28]],
  3: [[1, 70, 44]],
  4: [[2, 50, 32]],
  5: [[2, 67, 43]],
  6: [[4, 43, 27]],
  7: [[4, 49, 31]],
  8: [
    [2, 60, 38],
    [2, 61, 39],
  ],
  9: [
    [3, 58, 36],
    [2, 59, 37],
  ],
  10: [
    [4, 69, 43],
    [1, 70, 44],
  ],
};

const ALIGNMENT: Record<number, number[]> = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
  10: [6, 28, 50],
};

// ── GF(256) ────────────────────────────────────────────────────────────────────

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) EXP[i] = EXP[i - 255];
}

const gfMul = (a: number, b: number): number =>
  a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]];

/** The generator polynomial for `degree` error-correction codewords. */
function generator(degree: number): number[] {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = new Array<number>(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], EXP[i]);
    }
    poly = next;
  }
  return poly;
}

/** Reed-Solomon remainder of `data` divided by the generator of `degree`. */
function rsRemainder(data: number[], degree: number): number[] {
  const gen = generator(degree);
  const out = new Array<number>(degree).fill(0);
  for (const byte of data) {
    const factor = byte ^ out[0];
    out.shift();
    out.push(0);
    for (let i = 0; i < degree; i += 1) out[i] ^= gfMul(gen[i + 1], factor);
  }
  return out;
}

// ── Bit stream ─────────────────────────────────────────────────────────────────

class Bits {
  readonly bits: number[] = [];

  push(value: number, length: number): void {
    for (let i = length - 1; i >= 0; i -= 1) this.bits.push((value >>> i) & 1);
  }

  get length(): number {
    return this.bits.length;
  }

  toBytes(): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.bits.length; i += 8) {
      let byte = 0;
      for (let j = 0; j < 8; j += 1) byte = (byte << 1) | (this.bits[i + j] ?? 0);
      out.push(byte);
    }
    return out;
  }
}

// ── Encoding ───────────────────────────────────────────────────────────────────

function smallestVersion(byteLength: number): number {
  for (let version = 1; version <= 10; version += 1) {
    const countBits = version < 10 ? 8 : 16;
    const capacityBits = DATA_CODEWORDS[version] * 8;
    if (4 + countBits + byteLength * 8 <= capacityBits) return version;
  }
  throw new Error('QR payload too long for version 10 at level M');
}

function encodeCodewords(payload: string): { version: number; codewords: number[] } {
  const bytes = Array.from(new TextEncoder().encode(payload));
  const version = smallestVersion(bytes.length);
  const countBits = version < 10 ? 8 : 16;
  const capacity = DATA_CODEWORDS[version];

  const bits = new Bits();
  bits.push(0b0100, 4); // byte mode
  bits.push(bytes.length, countBits);
  for (const byte of bytes) bits.push(byte, 8);

  // Terminator, then pad to a byte boundary.
  const capacityBits = capacity * 8;
  bits.push(0, Math.min(4, capacityBits - bits.length));
  while (bits.length % 8 !== 0) bits.push(0, 1);

  const data = bits.toBytes();
  const pads = [0xec, 0x11];
  for (let i = 0; data.length < capacity; i += 1) data.push(pads[i % 2]);

  // Split into blocks, add Reed-Solomon words, then interleave.
  const groups = BLOCKS_M[version];
  const dataBlocks: number[][] = [];
  const ecBlocks: number[][] = [];
  let offset = 0;
  for (const [count, total, dataWords] of groups) {
    for (let i = 0; i < count; i += 1) {
      const block = data.slice(offset, offset + dataWords);
      offset += dataWords;
      dataBlocks.push(block);
      ecBlocks.push(rsRemainder(block, total - dataWords));
    }
  }

  const codewords: number[] = [];
  const maxData = Math.max(...dataBlocks.map((b) => b.length));
  for (let i = 0; i < maxData; i += 1) {
    for (const block of dataBlocks) if (i < block.length) codewords.push(block[i]);
  }
  const maxEc = Math.max(...ecBlocks.map((b) => b.length));
  for (let i = 0; i < maxEc; i += 1) {
    for (const block of ecBlocks) if (i < block.length) codewords.push(block[i]);
  }

  return { version, codewords };
}

// ── Matrix ─────────────────────────────────────────────────────────────────────

type Grid = (boolean | null)[][];

function blankGrid(size: number): Grid {
  return Array.from({ length: size }, () => new Array<boolean | null>(size).fill(null));
}

function placeFinder(grid: Grid, row: number, col: number): void {
  for (let r = -1; r <= 7; r += 1) {
    for (let c = -1; c <= 7; c += 1) {
      const rr = row + r;
      const cc = col + c;
      if (rr < 0 || cc < 0 || rr >= grid.length || cc >= grid.length) continue;
      const inRing =
        (r >= 0 && r <= 6 && (c === 0 || c === 6)) ||
        (c >= 0 && c <= 6 && (r === 0 || r === 6));
      const inCore = r >= 2 && r <= 4 && c >= 2 && c <= 4;
      grid[rr][cc] = inRing || inCore;
    }
  }
}

function placeFunctionPatterns(grid: Grid, version: number): void {
  const size = grid.length;
  placeFinder(grid, 0, 0);
  placeFinder(grid, 0, size - 7);
  placeFinder(grid, size - 7, 0);

  // Timing patterns.
  for (let i = 8; i < size - 8; i += 1) {
    grid[6][i] = i % 2 === 0;
    grid[i][6] = i % 2 === 0;
  }

  // Alignment patterns.
  const centres = ALIGNMENT[version];
  for (const row of centres) {
    for (const col of centres) {
      if ((row === 6 && col === 6) || (row === 6 && col === size - 7) || (row === size - 7 && col === 6)) {
        continue;
      }
      for (let r = -2; r <= 2; r += 1) {
        for (let c = -2; c <= 2; c += 1) {
          const ring = Math.max(Math.abs(r), Math.abs(c));
          grid[row + r][col + c] = ring !== 1;
        }
      }
    }
  }

  // Reserve the format areas (filled with the real bits later).
  for (let i = 0; i < 9; i += 1) {
    if (grid[8][i] === null) grid[8][i] = false;
    if (grid[i][8] === null) grid[i][8] = false;
  }
  for (let i = 0; i < 8; i += 1) {
    if (grid[8][size - 1 - i] === null) grid[8][size - 1 - i] = false;
    if (grid[size - 1 - i][8] === null) grid[size - 1 - i][8] = false;
  }
  grid[size - 8][8] = true; // the dark module

  if (version >= 7) {
    for (let i = 0; i < 6; i += 1) {
      for (let j = 0; j < 3; j += 1) {
        grid[size - 11 + j][i] = false;
        grid[i][size - 11 + j] = false;
      }
    }
  }
}

function placeData(grid: Grid, codewords: number[]): void {
  const size = grid.length;
  let bitIndex = 0;
  const totalBits = codewords.length * 8;
  const bitAt = (index: number): boolean =>
    index < totalBits ? ((codewords[index >> 3] >>> (7 - (index & 7))) & 1) === 1 : false;

  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5; // the timing column is skipped
    for (let step = 0; step < size; step += 1) {
      const row = upward ? size - 1 - step : step;
      for (let k = 0; k < 2; k += 1) {
        const col = right - k;
        if (grid[row][col] !== null) continue;
        grid[row][col] = bitAt(bitIndex);
        bitIndex += 1;
      }
    }
    upward = !upward;
  }
}

const MASKS: Array<(row: number, col: number) => boolean> = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (_r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

/**
 * Which cells belong to function patterns (finders, timing, alignment, format, version).
 * The mask is applied only to the cells that are not in here.
 */
let reserved: boolean[][] | null = null;

function buildReserved(version: number): boolean[][] {
  const size = version * 4 + 17;
  const grid = blankGrid(size);
  placeFunctionPatterns(grid, version);
  return grid.map((row) => row.map((cell) => cell !== null));
}

function penalty(grid: boolean[][]): number {
  const size = grid.length;
  let score = 0;

  const runScore = (get: (i: number, j: number) => boolean): void => {
    for (let i = 0; i < size; i += 1) {
      let run = 1;
      for (let j = 1; j < size; j += 1) {
        if (get(i, j) === get(i, j - 1)) {
          run += 1;
        } else {
          if (run >= 5) score += 3 + (run - 5);
          run = 1;
        }
      }
      if (run >= 5) score += 3 + (run - 5);
    }
  };
  runScore((i, j) => grid[i][j]);
  runScore((i, j) => grid[j][i]);

  for (let r = 0; r < size - 1; r += 1) {
    for (let c = 0; c < size - 1; c += 1) {
      const v = grid[r][c];
      if (v === grid[r][c + 1] && v === grid[r + 1][c] && v === grid[r + 1][c + 1]) score += 3;
    }
  }

  const pattern = [true, false, true, true, true, false, true];
  const matches = (cells: boolean[]): boolean => {
    const same = (a: boolean[], b: boolean[]): boolean => a.every((v, i) => v === b[i]);
    const light = [false, false, false, false];
    return same(cells, [...light, ...pattern]) || same(cells, [...pattern, ...light]);
  };
  for (let i = 0; i < size; i += 1) {
    for (let j = 0; j <= size - 7; j += 1) {
      const rowCells = Array.from({ length: 7 }, (_, k) => grid[i][j + k]);
      const colCells = Array.from({ length: 7 }, (_, k) => grid[j + k][i]);
      if (matches(rowCells)) score += 40;
      if (matches(colCells)) score += 40;
    }
  }

  let dark = 0;
  for (const row of grid) for (const cell of row) if (cell) dark += 1;
  const percent = (dark * 100) / (size * size);
  score += Math.floor(Math.abs(percent - 50) / 5) * 10;
  return score;
}

function formatBits(mask: number): number {
  const data = (0b00 << 3) | mask; // 00 = level M
  let value = data << 10;
  const generatorPoly = 0x537;
  for (let i = 14; i >= 10; i -= 1) {
    if ((value >>> i) & 1) value ^= generatorPoly << (i - 10);
  }
  return ((data << 10) | value) ^ 0x5412;
}

function versionBits(version: number): number {
  let value = version << 12;
  for (let i = 17; i >= 12; i -= 1) {
    if ((value >>> i) & 1) value ^= 0x1f25 << (i - 12);
  }
  return (version << 12) | value;
}

function placeFormat(grid: Grid, mask: number): void {
  const size = grid.length;
  const bits = formatBits(mask);
  const bit = (i: number): boolean => ((bits >>> i) & 1) === 1;

  // First copy: down column 8 beside the top-left finder, then along row 8.
  for (let i = 0; i < 15; i += 1) {
    if (i < 6) grid[i][8] = bit(i);
    else if (i < 8) grid[i + 1][8] = bit(i);
    else grid[size - 15 + i][8] = bit(i);
  }

  // Second copy: along row 8 at the top right, then down column 8 at the bottom left.
  for (let i = 0; i < 15; i += 1) {
    if (i < 8) grid[8][size - 1 - i] = bit(i);
    else if (i < 9) grid[8][15 - i] = bit(i);
    else grid[8][15 - i - 1] = bit(i);
  }

  grid[size - 8][8] = true; // the dark module
}

function placeVersion(grid: Grid, version: number): void {
  if (version < 7) return;
  const size = grid.length;
  const bits = versionBits(version);
  for (let i = 0; i < 18; i += 1) {
    const on = ((bits >>> i) & 1) === 1;
    const row = Math.floor(i / 3);
    const col = size - 11 + (i % 3);
    grid[row][col] = on;
    grid[col][row] = on;
  }
}

/** The finished module matrix, `true` for a dark module. */
export function qrMatrix(payload: string): boolean[][] {
  const { version, codewords } = encodeCodewords(payload);
  const size = version * 4 + 17;
  reserved = buildReserved(version);

  const base = blankGrid(size);
  placeFunctionPatterns(base, version);
  placeData(base, codewords);

  let best: { grid: boolean[][]; score: number } | null = null;
  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = base.map((row) => row.slice());
    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        if (candidate[r][c] !== null && !reserved[r][c] && MASKS[mask](r, c)) {
          candidate[r][c] = !candidate[r][c];
        }
      }
    }
    const withFormat = candidate.map((row) => row.slice());
    placeFormat(withFormat, mask);
    placeVersion(withFormat, version);
    const grid = withFormat.map((row) => row.map((cell) => cell === true));
    const score = penalty(grid);
    if (!best || score < best.score) best = { grid, score };
  }

  reserved = null;
  return best!.grid;
}

/** The matrix as an SVG path, one rect per dark module, with a quiet zone. */
export function qrSvg(payload: string, moduleSize = 4, quiet = 4): string {
  const grid = qrMatrix(payload);
  const size = grid.length + quiet * 2;
  const px = size * moduleSize;
  let path = '';
  for (let r = 0; r < grid.length; r += 1) {
    for (let c = 0; c < grid.length; c += 1) {
      if (grid[r][c]) {
        path += `M${(c + quiet) * moduleSize} ${(r + quiet) * moduleSize}h${moduleSize}v${moduleSize}h-${moduleSize}z`;
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 ${px} ${px}" shape-rendering="crispEdges"><rect width="${px}" height="${px}" fill="#fff"/><path d="${path}" fill="#111827"/></svg>`;
}

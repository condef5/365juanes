/**
 * A tiny QR encoder for short URLs (versions 1–4, level L). No dependencies.
 * Enough for a transfer link; not a general-purpose encoder.
 */

const VERSIONS = [
  { version: 1, size: 21, data: 19, ec: 7, align: [] as number[], remainder: 0 },
  { version: 2, size: 25, data: 34, ec: 10, align: [6, 18], remainder: 7 },
  { version: 3, size: 29, data: 55, ec: 15, align: [6, 22], remainder: 7 },
  { version: 4, size: 33, data: 80, ec: 20, align: [6, 26], remainder: 7 },
] as const;

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]!;
})();

const mul = (a: number, b: number) => (a && b ? EXP[LOG[a]! + LOG[b]!]! : 0);

function rsGenerator(ec: number): number[] {
  let poly = [1];
  for (let i = 0; i < ec; i++) {
    const next = new Array<number>(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j]! ^= poly[j]!;
      next[j + 1]! ^= mul(poly[j]!, EXP[i]!);
    }
    poly = next;
  }
  return poly;
}

function reedSolomon(data: number[], ec: number): number[] {
  const gen = rsGenerator(ec);
  const rest = new Array<number>(ec).fill(0);
  for (const byte of data) {
    const factor = byte ^ rest[0]!;
    rest.shift();
    rest.push(0);
    if (!factor) continue;
    for (let i = 0; i < ec; i++) rest[i]! ^= mul(gen[i + 1]!, factor);
  }
  return rest;
}

function bitsToBytes(bits: number[]): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let value = 0;
    for (let b = 0; b < 8; b++) value = (value << 1) | (bits[i + b] ?? 0);
    bytes.push(value);
  }
  return bytes;
}

function encodeWords(text: string, dataWords: number): number[] {
  const payload = [...new TextEncoder().encode(text)];
  const bits: number[] = [];
  const push = (value: number, length: number) => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >> i) & 1);
  };
  push(0b0100, 4);
  push(payload.length, 8);
  for (const byte of payload) push(byte, 8);
  const capacity = dataWords * 8;
  for (let i = 0; i < Math.min(4, capacity - bits.length); i++) bits.push(0);
  while (bits.length % 8) bits.push(0);
  const words = bitsToBytes(bits);
  let pad = 0;
  while (words.length < dataWords) {
    words.push(pad % 2 === 0 ? 0xec : 0x11);
    pad++;
  }
  return words;
}

type Cell = { dark: boolean; reserved: boolean };

function makeGrid(size: number): Cell[][] {
  return Array.from({ length: size }, () => Array.from({ length: size }, () => ({ dark: false, reserved: false })));
}

function setReserved(grid: Cell[][], x: number, y: number, dark: boolean) {
  if (y < 0 || x < 0 || y >= grid.length || x >= grid.length) return;
  grid[y]![x] = { dark, reserved: true };
}

function drawFinder(grid: Cell[][], left: number, top: number) {
  for (let dy = -1; dy <= 7; dy++) {
    for (let dx = -1; dx <= 7; dx++) {
      const x = left + dx;
      const y = top + dy;
      const inSep = dx === -1 || dx === 7 || dy === -1 || dy === 7;
      const inRing = dx >= 0 && dx <= 6 && dy >= 0 && dy <= 6 && (dx === 0 || dx === 6 || dy === 0 || dy === 6);
      const inCore = dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4;
      setReserved(grid, x, y, !inSep && (inRing || inCore));
    }
  }
}

function drawAlignment(grid: Cell[][], positions: readonly number[]) {
  for (const y of positions) {
    for (const x of positions) {
      if (grid[y]![x]!.reserved) continue;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const dark = Math.max(Math.abs(dx), Math.abs(dy)) !== 1;
          setReserved(grid, x + dx, y + dy, dark);
        }
      }
    }
  }
}

function drawTimingAndDark(grid: Cell[][]) {
  const size = grid.length;
  for (let i = 0; i < size; i++) {
    if (!grid[6]![i]!.reserved) setReserved(grid, i, 6, i % 2 === 0);
    if (!grid[i]![6]!.reserved) setReserved(grid, 6, i, i % 2 === 0);
  }
  setReserved(grid, 8, size - 8, true);
}

function reserveFormat(grid: Cell[][]) {
  const size = grid.length;
  for (let i = 0; i < 9; i++) {
    if (!grid[8]![i]!.reserved) setReserved(grid, i, 8, false);
    if (!grid[i]![8]!.reserved) setReserved(grid, 8, i, false);
  }
  for (let i = 0; i < 8; i++) {
    if (!grid[8]![size - 1 - i]!.reserved) setReserved(grid, size - 1 - i, 8, false);
    if (!grid[size - 1 - i]![8]!.reserved) setReserved(grid, 8, size - 1 - i, false);
  }
}

function formatBits(mask: number): number {
  // Level L = 01, then 3-bit mask, BCH with 0x537, xor 0x5412.
  let bits = ((0b01 << 3) | mask) << 10;
  const generator = 0b10100110111;
  for (let i = 14; i >= 10; i--) if (bits & (1 << i)) bits ^= generator << (i - 10);
  return (((0b01 << 3) | mask) << 10 | bits) ^ 0x5412;
}

function writeFormat(grid: Cell[][], mask: number) {
  const bits = formatBits(mask);
  const size = grid.length;
  const bit = (i: number) => ((bits >> (14 - i)) & 1) === 1;
  const map = [0, 1, 2, 3, 4, 5, 7, 8]; // skip timing at 6
  for (let i = 0; i < 8; i++) setReserved(grid, map[i]!, 8, bit(i));
  for (let i = 0; i < 8; i++) setReserved(grid, size - 1 - i, 8, bit(i));
  setReserved(grid, 8, 8, bit(7));
  // vertical near top-left (bits 8–14) and bottom-left (bits 0–6)
  const up = [8, 7, 5, 4, 3, 2, 1, 0]; // indices for bits 8..14 plus already-set 8,8 for bit 7? Let's be explicit.
  // Standard placement:
  // Horizontal row 8, cols 0-5 = bits 0-5, col 7 = bit 6, col 8 = bit 7
  // Vertical col 8, rows 0-5? Actually:
  //  row 8, col 0..5 : bits 0-5
  //  row 8, col 7    : bit 6
  //  row 8, col 8    : bit 7
  //  row 7, col 8    : bit 8
  //  row 5..0, col 8 : bits 9-14
  //  row 8, cols size-8 .. size-1 : bits 7-14
  //  rows size-1 .. size-7, col 8 : bits 0-6
  for (let i = 0; i <= 5; i++) setReserved(grid, i, 8, bit(i));
  setReserved(grid, 7, 8, bit(6));
  setReserved(grid, 8, 8, bit(7));
  setReserved(grid, 8, 7, bit(8));
  for (let i = 9; i <= 14; i++) setReserved(grid, 8, 14 - i, bit(i)); // i=9 -> row 5, ... i=14 -> row 0
  for (let i = 0; i <= 6; i++) setReserved(grid, 8, size - 1 - i, bit(i));
  for (let i = 7; i <= 14; i++) setReserved(grid, size - 15 + i, 8, bit(i));
  void up;
}

function maskAt(mask: number, x: number, y: number): boolean {
  switch (mask) {
    case 0:
      return (x + y) % 2 === 0;
    case 1:
      return y % 2 === 0;
    case 2:
      return x % 3 === 0;
    case 3:
      return (x + y) % 3 === 0;
    case 4:
      return (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0;
    case 5:
      return ((x * y) % 2) + ((x * y) % 3) === 0;
    case 6:
      return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
    default:
      return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
  }
}

function placeData(grid: Cell[][], stream: number[], mask: number) {
  const size = grid.length;
  let bit = 0;
  let upward = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let i = 0; i < size; i++) {
      const y = upward ? size - 1 - i : i;
      for (const x of [col, col - 1]) {
        const cell = grid[y]![x]!;
        if (cell.reserved) continue;
        const dark = bit < stream.length ? stream[bit] === 1 : false;
        cell.dark = maskAt(mask, x, y) ? !dark : dark;
        bit++;
      }
    }
    upward = !upward;
  }
}

function penalty(grid: Cell[][]): number {
  const size = grid.length;
  const dark = (x: number, y: number) => grid[y]![x]!.dark;
  let score = 0;
  const runPenalty = (run: number) => (run >= 5 ? 3 + (run - 5) : 0);
  for (let y = 0; y < size; y++) {
    let run = 1;
    for (let x = 1; x < size; x++) {
      if (dark(x, y) === dark(x - 1, y)) run++;
      else {
        score += runPenalty(run);
        run = 1;
      }
    }
    score += runPenalty(run);
  }
  for (let x = 0; x < size; x++) {
    let run = 1;
    for (let y = 1; y < size; y++) {
      if (dark(x, y) === dark(x, y - 1)) run++;
      else {
        score += runPenalty(run);
        run = 1;
      }
    }
    score += runPenalty(run);
  }
  for (let y = 0; y < size - 1; y++) {
    for (let x = 0; x < size - 1; x++) {
      const v = dark(x, y);
      if (v === dark(x + 1, y) && v === dark(x, y + 1) && v === dark(x + 1, y + 1)) score += 3;
    }
  }
  const pattern = [1, 0, 1, 1, 1, 0, 1];
  const hasFinder = (seq: boolean[]) => {
    for (let i = 0; i <= seq.length - 7; i++) {
      if (pattern.every((bit, j) => seq[i + j] === (bit === 1))) {
        const before = i >= 4 && seq.slice(i - 4, i).every((b) => !b);
        const after = i + 11 <= seq.length && seq.slice(i + 7, i + 11).every((b) => !b);
        if (before || after) score += 40;
      }
    }
  };
  for (let y = 0; y < size; y++) hasFinder(Array.from({ length: size }, (_, x) => dark(x, y)));
  for (let x = 0; x < size; x++) hasFinder(Array.from({ length: size }, (_, y) => dark(x, y)));
  let blacks = 0;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (dark(x, y)) blacks++;
  const percent = (blacks * 100) / (size * size);
  score += 10 * Math.floor(Math.abs(percent - 50) / 5);
  return score;
}

function cloneGrid(grid: Cell[][]): Cell[][] {
  return grid.map((row) => row.map((cell) => ({ ...cell })));
}

export type QrMatrix = { size: number; modules: boolean[][] };

export function encodeQr(text: string): QrMatrix {
  const payload = new TextEncoder().encode(text);
  const spec = VERSIONS.find((v) => payload.length <= v.data - 2) ?? null;
  if (!spec) throw new Error('too long for this QR encoder');
  const words = encodeWords(text, spec.data);
  const ecc = reedSolomon(words, spec.ec);
  const stream: number[] = [];
  for (const byte of [...words, ...ecc]) {
    for (let i = 7; i >= 0; i--) stream.push((byte >> i) & 1);
  }
  for (let i = 0; i < spec.remainder; i++) stream.push(0);

  const base = makeGrid(spec.size);
  drawFinder(base, 0, 0);
  drawFinder(base, spec.size - 7, 0);
  drawFinder(base, 0, spec.size - 7);
  drawAlignment(base, spec.align);
  drawTimingAndDark(base);
  reserveFormat(base);

  let best: Cell[][] | null = null;
  let bestScore = Infinity;
  let bestMask = 0;
  for (let mask = 0; mask < 8; mask++) {
    const grid = cloneGrid(base);
    writeFormat(grid, mask);
    placeData(grid, stream, mask);
    const score = penalty(grid);
    if (score < bestScore) {
      bestScore = score;
      best = grid;
      bestMask = mask;
    }
  }
  void bestMask;
  return { size: spec.size, modules: best!.map((row) => row.map((cell) => cell.dark)) };
}

export function qrSvg(text: string, margin = 4): string {
  const { size, modules } = encodeQr(text);
  const dim = size + margin * 2;
  let d = '';
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (modules[y]![x]) d += `M${x + margin} ${y + margin}h1v1h-1z`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" shape-rendering="crispEdges" role="img" aria-label="Código QR"><rect width="${dim}" height="${dim}" fill="#fff"/><path fill="#111" d="${d}"/></svg>`;
}


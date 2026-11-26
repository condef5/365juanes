import { expect, test } from 'bun:test';
import { encodeQr, qrSvg } from './qr';

function isFinder(modules: boolean[][], left: number, top: number) {
  for (let dy = 0; dy < 7; dy++) {
    for (let dx = 0; dx < 7; dx++) {
      const ring = dx === 0 || dx === 6 || dy === 0 || dy === 6;
      const core = dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4;
      expect(modules[top + dy]![left + dx]).toBe(ring || core);
    }
  }
}

test('encodes a transfer URL with standard finder patterns', () => {
  const url = 'http://localhost:5179/?transfer=JUAN-7K2P';
  const { size, modules } = encodeQr(url);
  expect(size).toBeGreaterThanOrEqual(25);
  expect(modules.length).toBe(size);
  isFinder(modules, 0, 0);
  isFinder(modules, size - 7, 0);
  isFinder(modules, 0, size - 7);
  expect(modules[size - 8]![8]).toBe(true); // dark module
  const svg = qrSvg(url);
  expect(svg.startsWith('<svg')).toBe(true);
  expect(svg).toContain('viewBox');
});

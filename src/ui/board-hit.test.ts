import { expect, test } from 'bun:test';
import { cellAtBoardLocal } from './board-hit';

const layout = { cell: 80, gap: 4, size: 6 };
const stride = layout.cell + layout.gap;

test('returns the cell that contains the point', () => {
  expect(cellAtBoardLocal(0, 0, layout)).toBe(0);
  expect(cellAtBoardLocal(40, 40, layout)).toBe(0);
  expect(cellAtBoardLocal(79.9, 79.9, layout)).toBe(0);
  expect(cellAtBoardLocal(stride, 0, layout)).toBe(1);
  expect(cellAtBoardLocal(stride + 40, 40, layout)).toBe(1);
  expect(cellAtBoardLocal(40, stride + 40, layout)).toBe(6);
  expect(cellAtBoardLocal(stride * 5 + 40, stride * 5 + 40, layout)).toBe(35);
});

test('returns null in the gap so the hover origin does not jump', () => {
  expect(cellAtBoardLocal(80, 40, layout)).toBeNull();
  expect(cellAtBoardLocal(83, 40, layout)).toBeNull();
  expect(cellAtBoardLocal(40, 80, layout)).toBeNull();
  expect(cellAtBoardLocal(83, 83, layout)).toBeNull();
});

test('returns null outside the board', () => {
  expect(cellAtBoardLocal(-1, 40, layout)).toBeNull();
  expect(cellAtBoardLocal(40, -1, layout)).toBeNull();
  expect(cellAtBoardLocal(stride * 6, 40, layout)).toBeNull();
  expect(cellAtBoardLocal(40, stride * 6, layout)).toBeNull();
});

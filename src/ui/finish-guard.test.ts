import { expect, test } from 'bun:test';
import { createGuard, createOnceGate, guardClick, guardPointerCancel, guardPointerDown, GUARD_MS } from './finish-guard';

test('clicks in the first 500 ms after the sheet appears are ignored', () => {
  const g = createGuard(1000);
  expect(guardClick(g, 1000 + 50)).toBe(true);
  expect(guardClick(g, 1000 + GUARD_MS - 1)).toBe(true);
  expect(guardClick(g, 1000 + GUARD_MS + 1)).toBe(false);
});

test('a press that began during the guard stays ignored when its click arrives after the guard', () => {
  const g = createGuard(0);
  expect(guardPointerDown(g, 400)).toBe(true);
  expect(guardClick(g, 650)).toBe(true);
  // The next, genuine tap goes through.
  expect(guardPointerDown(g, 700)).toBe(false);
  expect(guardClick(g, 760)).toBe(false);
});

test('a cancelled guarded press drops the stray click that follows', () => {
  const g = createGuard(0);
  guardPointerDown(g, 100);
  guardPointerCancel(g);
  expect(guardClick(g, 300)).toBe(true);
  expect(guardClick(g, 900)).toBe(false);
});

test('keyboard activation is never treated as a leftover tap', () => {
  const g = createGuard(0);
  expect(guardClick(g, 100, 0)).toBe(false);
});

test('the once gate lets only the first tap through until reset', () => {
  const gate = createOnceGate();
  expect(gate.tryEnter()).toBe(true);
  expect(gate.tryEnter()).toBe(false);
  expect(gate.tryEnter()).toBe(false);
  gate.reset();
  expect(gate.tryEnter()).toBe(true);
});

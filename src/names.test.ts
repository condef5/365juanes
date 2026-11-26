import { describe, expect, test } from 'bun:test';
import { cleanName, isAllowedName, nameKey, RELEASED_NAME } from './names';

describe('nameKey', () => {
  test('ignores case, accents, spaces and punctuation', () => {
    expect(nameKey('Fránk T.')).toBe(nameKey('frank-t'));
    expect(nameKey('  PEÑA  ')).toBe('pena');
  });

  test('keeps different names apart', () => {
    expect(nameKey('Frank1')).not.toBe(nameKey('Frank2'));
  });
});

describe('cleanName', () => {
  test('trims and collapses spaces', () => {
    expect(cleanName('  Frank   TGM ')).toBe('Frank TGM');
  });

  test('rejects names that are too short, too long or only symbols', () => {
    expect(cleanName('a')).toBeNull();
    expect(cleanName('--')).toBeNull();
    expect(cleanName('x'.repeat(17))).toBeNull();
    expect(cleanName(42)).toBeNull();
  });
});

describe('isAllowedName', () => {
  test('blocks insults as words, with accents or caps', () => {
    expect(isAllowedName('El Cabrón')).toBe(false);
    expect(isAllowedName('PUTA madre')).toBe(false);
  });

  test('blocks insults glued together', () => {
    expect(isAllowedName('conchatumadre99')).toBe(false);
  });

  test('allows ordinary names that contain a blocked word inside another word', () => {
    expect(isAllowedName('Computadora')).toBe(true);
    expect(isAllowedName('Frank TGM')).toBe(true);
  });
});

  test('reserves the anonymized name used after a 30-day release', () => {
    expect(isAllowedName(RELEASED_NAME)).toBe(false);
    expect(isAllowedName('jugador-retirado')).toBe(false);
  });

// Ranking names: shared by the game (instant feedback) and the Worker (the rule that counts).

export const NAME_MIN = 2;
export const NAME_MAX = 16;

// A taken name frees up when its holder hasn't played for this long.
export const NAME_RELEASE_MS = 30 * 86_400_000;

/** Public name left on a player after their handle is released for someone else. */
export const RELEASED_NAME = 'Jugador retirado';

// Whole words that can't appear in a name. Matching words, not substrings, keeps "computadora" valid.
const BLOCKED_WORDS = new Set([
  'puta', 'puto', 'putas', 'putos', 'mierda', 'verga', 'pinga', 'chucha', 'concha', 'cabron', 'cabrona',
  'pendejo', 'pendeja', 'maricon', 'marica', 'cojudo', 'cojuda', 'huevon', 'huevona', 'mongol', 'retrasado',
  'ctm', 'csm', 'ptm', 'hdp', 'nazi', 'hitler',
]);
// Insults that people glue together, checked against the name with every separator removed.
const BLOCKED_JOINED = ['conchatumadre', 'conchasumadre', 'hijodeputa', 'hijodeperra', 'putamadre', 'chuchatumadre'];

const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Trims and collapses spaces; null when the name is too short or too long. */
export function cleanName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw.trim().replace(/\s+/g, ' ');
  if (name.length > NAME_MAX || nameKey(name).length < NAME_MIN) return null;
  return name;
}

/** What makes two names "the same": no case, accents, spaces or punctuation ("Fránk T." = "frank-t"). */
export function nameKey(name: string): string {
  return fold(name).replace(/[^a-z0-9]/g, '');
}

export function isAllowedName(name: string): boolean {
  const words = fold(name).split(/[^a-z0-9]+/).filter(Boolean);
  if (words.some((word) => BLOCKED_WORDS.has(word))) return false;
  const joined = nameKey(name);
  if (joined === nameKey(RELEASED_NAME)) return false;
  return !BLOCKED_JOINED.some((insult) => joined.includes(insult));
}

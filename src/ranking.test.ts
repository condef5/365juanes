import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { RELEASED_NAME } from '../src/names';
import {
  FREE_STANDING,
  FREE_TOP,
  FREE_VIEWER_STANDING,
  HALL,
  RELEASE_PLAYER,
  TOP,
  TOP_SIZE,
  UPSERT_FREE_BEST,
  splitTop,
  type Listed,
} from '../worker/ranking';

const schema =
  readFileSync(join(dirname(import.meta.path), '../migrations/0001_init.sql'), 'utf8') +
  '\n' +
  readFileSync(join(dirname(import.meta.path), '../migrations/0004_free_mode.sql'), 'utf8');

function open() {
  const db = new Database(':memory:');
  db.exec(schema);
  return db;
}

function addPlayer(db: Database, id: string, name: string, lastSeen = 1) {
  db.run('INSERT INTO players (player_id, name, name_key, last_seen) VALUES (?, ?, ?, ?)', [
    id,
    name,
    name.toLowerCase().replace(/[^a-z0-9]/g, ''),
    lastSeen,
  ]);
}

function addAttempt(
  db: Database,
  id: string,
  day: number,
  eaten: number,
  combo: number,
  status: 'complete' | 'blocked',
  city: string | null,
  createdAt: number,
  attempt = 1,
) {
  db.run(
    `INSERT INTO attempts (player_id, day, attempt, eaten, best_combo, status, city, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, day, attempt, eaten, combo, status, city, createdAt],
  );
}

test('hall city is the most recent complete attempt, not the lexicographic MAX', () => {
  const db = open();
  addPlayer(db, 'p1', 'Ana');
  addAttempt(db, 'p1', 1, 365, 4, 'complete', 'Trujillo', 100);
  addAttempt(db, 'p1', 2, 365, 5, 'complete', 'Lima', 200);
  const row = db.query(HALL).get('') as { city: string; times: number; firstDay: number };
  expect(row.times).toBe(2);
  expect(row.firstDay).toBe(1);
  expect(row.city).toBe('Lima');
  db.close();
});

test('releasing a name anonymizes it and drops the player from the hall', () => {
  const db = open();
  addPlayer(db, 'old', 'Ana');
  addAttempt(db, 'old', 1, 365, 8, 'complete', 'Lima', 100);
  addAttempt(db, 'old', 2, 365, 8, 'complete', 'Cusco', 200);
  db.run(RELEASE_PLAYER, [RELEASED_NAME, 'old']);
  addPlayer(db, 'new', 'Ana');
  addAttempt(db, 'new', 3, 365, 3, 'complete', 'Arequipa', 300);

  const released = db.query('SELECT name, name_key FROM players WHERE player_id = ?').get('old') as {
    name: string;
    name_key: string;
  };
  expect(released.name).toBe(RELEASED_NAME);
  expect(released.name_key).toBe('released:old');

  const hall = db.query(HALL).all('') as { name: string; times: number; rank: number }[];
  expect(hall.map((r) => r.name)).toEqual(['Ana']);
  expect(hall[0]!.times).toBe(1);
  expect(hall.some((r) => r.name === RELEASED_NAME)).toBe(false);
  db.close();
});

test('daily top numbers places 1 to 50 even with ties, earliest first, and the viewer below', () => {
  const db = open();
  // 48 unique better scores, then a 6-way tie that straddles position 50, then a worse player.
  for (let i = 1; i <= 48; i++) {
    addPlayer(db, `a${i}`, `Ace ${i}`);
    addAttempt(db, `a${i}`, 1, 300 - i, 5, 'blocked', 'Lima', i);
  }
  for (let i = 1; i <= 6; i++) {
    addPlayer(db, `t${i}`, `Tie ${i}`);
    addAttempt(db, `t${i}`, 1, 100, 2, 'blocked', 'Lima', 100 + i);
  }
  addPlayer(db, 'z', 'Last');
  addAttempt(db, 'z', 1, 10, 1, 'blocked', 'Lima', 200);

  const rows = db.query(TOP).all(1, 'z') as (Listed & { name: string; rank: number })[];
  const { top, you } = splitTop(rows);
  expect(top.map((e) => e.rank)).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
  expect(top.slice(48).map((e) => e.name)).toEqual(['Tie 1', 'Tie 2']);
  expect(you?.name).toBe('Last');
  expect(you?.rank).toBe(55);
  db.close();
});

test('daily ties on juanes go to the higher combo, then to whoever got there first', () => {
  const db = open();
  addPlayer(db, 'late', 'Tarde');
  addAttempt(db, 'late', 1, 365, 6, 'complete', 'Lima', 30);
  addPlayer(db, 'early', 'Temprano');
  addAttempt(db, 'early', 1, 365, 6, 'complete', 'Lima', 10);
  addPlayer(db, 'combo', 'Combo');
  addAttempt(db, 'combo', 1, 365, 7, 'complete', 'Lima', 50);

  const rows = db.query(TOP).all(1, '') as (Listed & { name: string; rank: number })[];
  expect(splitTop(rows).top.map((e) => [e.rank, e.name])).toEqual([
    [1, 'Combo'],
    [2, 'Temprano'],
    [3, 'Tarde'],
  ]);
  db.close();
});

test('splitTop puts everyone in top when the board is smaller than 50', () => {
  const rows: Listed[] = [
    { you: 1, position: 1, rank: 1 },
    { you: 0, position: 2, rank: 2 },
  ];
  const { top, you } = splitTop(rows);
  expect(top).toHaveLength(2);
  expect(you).toBeNull();
  expect(top[0]!.you).toBe(true);
});

test('TOP_SIZE stays at 50', () => {
  expect(TOP_SIZE).toBe(50);
});

test('free ranking keeps only each player best, breaks ties by who got there first, and drops released players', () => {
  const db = open();
  addPlayer(db, 'p1', 'Ana');
  addPlayer(db, 'p2', 'Luis');
  addPlayer(db, 'p3', 'Sofia');
  addPlayer(db, 'old', 'Retirado');

  // Ana scores 400, then submits a worse 120 (must NOT overwrite), then 450 (MUST overwrite).
  db.run(UPSERT_FREE_BEST, ['p1', 400, 210, 11, 'Lima', 100]);
  db.run(UPSERT_FREE_BEST, ['p1', 120, 70, 12, 'Cusco', 200]);
  db.run(UPSERT_FREE_BEST, ['p1', 450, 230, 13, 'Lima', 300]);

  // Luis and Sofia tie at 300; Luis reached it first.
  db.run(UPSERT_FREE_BEST, ['p2', 300, 160, 21, 'Iquitos', 150]);
  db.run(UPSERT_FREE_BEST, ['p3', 300, 155, 22, 'Tarapoto', 250]);

  // Released player should disappear from the free leaderboard.
  db.run(UPSERT_FREE_BEST, ['old', 999, 500, 31, 'Lima', 50]);
  db.run(RELEASE_PLAYER, [RELEASED_NAME, 'old']);

  const rows = db.query(FREE_TOP).all('p3') as (Listed & { name: string; eaten: number; pieces: number })[];
  const { top, you } = splitTop(rows);
  expect(you).toBeNull();
  expect(top.map((r) => [r.name, r.eaten, r.rank, r.you])).toEqual([
    ['Ana', 450, 1, false],
    ['Luis', 300, 2, false],
    ['Sofia', 300, 3, true],
  ]);

  const standing = db.query(FREE_VIEWER_STANDING).get('p1') as { rank: number; total: number; below: number };
  expect(standing).toEqual({ rank: 1, total: 3, below: 2 });

  const submitStanding = db.query(FREE_STANDING).get('p1') as { eaten: number; pieces: number; rank: number; total: number };
  expect(submitStanding).toEqual({ eaten: 450, pieces: 230, rank: 1, total: 3 });
  db.close();
});

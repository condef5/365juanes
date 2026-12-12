# 365 juanes

Daily puzzle inspired by the Peruvian Amazon: there are 365 juanes in the pot and every player gets the same dishes. Match 3 or more of the same kind, chain combos, and try to empty the pot.

Play at [365juanes.tingo.pe](https://365juanes.tingo.pe).

<p align="center">
  <img src="docs/screenshots/mesa.png" width="200" alt="Today's table, with dishes ready to serve">
  <img src="docs/screenshots/tutorial.png" width="200" alt="Tutorial: empty the pot of 365 juanes">
  <img src="docs/screenshots/ranking.png" width="200" alt="Today's challenge leaderboard">
  <img src="docs/screenshots/olla-vacia.png" width="200" alt="Olla vacía Hall of Fame">
</p>

## How to play

- Dishes arrive in pairs (*patarashca*, *inchicapi*, *juane*, and *tacacho*). Tap a cell on the 6×6 table to serve them—nothing falls or shifts on its own.
- Three or more matching dishes in a row or column disappear. Every dish you clear is one fewer juane in the pot.
- Clearing dishes on consecutive turns builds your combo. At ×5, you earn a random helper.
- You start the day with 2 *charapitas* (burn a 3×3 area) and 1 *giro* (lets you rotate dishes for 5 turns).
- Every 8 hours, 2 more attempts are cooked (00:00, 08:00, and 16:00 Lima time); you can hold up to 4. Your best attempt of the day goes to the leaderboard.

## Features

- A new daily challenge every day, identical for everyone (resets at midnight Lima time).
- Daily leaderboard with arrows to browse previous days and your percentile standing.
- **Olla vacía** (Empty Pot) Hall of Fame: players who ate all 365 juanes in a single attempt.
- Transfer code to use the same player profile on another device.
- Server-side move replay validates every run so scores can't be forged.

## Stack

- Frontend: Vite, Solid, TypeScript, and Tailwind CSS.
- API and leaderboard: Cloudflare Worker with D1.
- Tests and scripts: Bun.

## Local development

```bash
bun install
bun run db:migrate:local
bun run dev          # app on :5174
bun run dev:server   # API on :8787 (Vite proxies /api)
```

Other useful commands:

```bash
bun test src
bun run typecheck
bun run build
```

The `DEV` button (bottom-left) only appears with `bun run dev`. `.dev.vars` (`DEV=1`) enables the worker's development endpoints and is not deployed to production.

## Deploy

You need to be logged in with Wrangler (`npx wrangler login`). The `juanes` D1 database and the `365juanes.tingo.pe` domain are already configured in `wrangler.jsonc`. `.env.production` sets `VITE_SITE_URL` for link-sharing previews.

```bash
bun run db:migrate   # only if there are new migrations
bun run deploy       # bun run build && wrangler deploy
```

## Structure

```
src/            frontend and game engine
src/engine/     pure daily puzzle logic (no DOM or Solid)
src/ui/         user interface
worker/         leaderboard and transfer API
migrations/     D1 schema
public/         images, sounds, and manifest
scripts/        brand art (share image and icons)
```

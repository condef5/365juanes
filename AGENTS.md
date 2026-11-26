# Agents

## ui-sdk

Before using ui-sdk, follow the `ui-sdk` skill if it's installed, and read `node_modules/@ui-sdk/solid/docs/llms.txt`.
To build a new component, also search `node_modules/@ui-sdk/solid/docs/core.md` by heading, and read `rendering.md` next to it.

## Project

365 juanes: a daily (Wordle-style) take on 337 juanes, on Solid 2. A pot of 365 juanes counts down as you clear foods; players get 2 attempts in each of three 8-hour Lima windows (00:00, 08:00, 16:00; unused attempts do not carry over) with the same pieces and the ranking keeps the attempt that ate the most that day (no points); pieces arrive in a fixed orientation and items (charapita 3x3 burn, giro) come from a daily kit plus combo x5 rewards.

- `src/engine/` is the pure game: seeded daily puzzle, actions (place, chili, activate), matches, combos, items, scoring. The leaderboard server replays submitted moves through it, so scores can't be forged. Keep it free of DOM and Solid imports.
- `worker/index.ts` is the leaderboard, a Cloudflare Worker on D1 (`wrangler.jsonc`, schema in `migrations/`, one row per attempt, ranking keeps each player's best of the day, with the approximate city from `request.cf.city`). Player ids never leave the server: `?me=<id>` only flags the viewer's row with `you`, and `POST /api/name` claims or changes a name. Names are unique per `players.name_key` (no case, accents, spaces or punctuation), checked against a blocked-word list, and freed after 30 days without playing; the rules live in `src/names.ts`, shared with the game. Run `bun run db:migrate` before deploying a Worker that needs a new migration. Only `/api/*` runs the Worker; Workers Assets serves `dist/`. The Worker and engine must stay free of Bun and Node APIs.
- Run `bun run db:migrate:local` once, then `bun run dev` (app on :5174) and `bun run dev:server` (`wrangler dev`, API on :8787; Vite proxies `/api` to it). `bun test src` runs the tests.
- Ranking dialog: "Hoy" (one challenge, arrows to past days, viewer's place and "mejor que el X%"), "Olla vacía" (everyone who ate all 365 in an attempt; fair across days, unlike raw scores, because each day's platos differ) and "Tus stats". There is no all-time score ranking on purpose: daily difficulty varies about 4x.
- Dev panel (`src/ui/DevPanel.tsx`, DEV button bottom-left, only in `bun run dev`): show a toast, +1 giro or charapita (a dev-only `grant` action the server rejects), add a fake ranking player (`/api/dev/fake-player`, enabled by `.dev.vars` which only `wrangler dev` reads) and reset local data. Restart `dev:server` after changing `.dev.vars`.
- Deploy: `npx wrangler login`, `npx wrangler d1 create juanes` (id already in `wrangler.jsonc`), `bun run db:migrate`, then `bun run deploy`. Production is https://365juanes.tingo.pe (custom domain in `wrangler.jsonc`; `.env.production` sets `VITE_SITE_URL`).
- `scripts/render-brand-art.sh` regenerates the share image (`public/images/og.png`) and app icons from `scripts/brand-art.html` with headless Chrome. Set `VITE_SITE_URL` (see `.env`) before a production build so link previews get an absolute image URL.

## Design rules

- Colors come only from the tokens in `src/index.css` `@theme`: `bg`, `surface`, `raised`, `line`, `ink`, `muted`, one `accent` (green) and `danger` (red, also the charapita's burn area). Food art supplies the rest of the color; don't add new hues.
- Text is sans (`font-sans`); numbers, counters and the logo are mono (`font-mono tabular-nums`). Sizes come from Tailwind's scale (`text-xs` to `text-6xl`), no arbitrary `text-[Npx]`.
- Every state that uses color also changes shape: dashed vs solid borders, stripes for "won't fit", text like "Agotado" for spent helpers.
- Player-facing words: *platos* (never *fichas*), *mesa* (never *tablero*), *ayudas* for charapita (never picante) and giro. The waiting platos are drawn at the mesa's `--cell-size` (set on `.play`).
- Sprite sizes are normalized per figure in `src/ui/sprite.ts`; use `spriteStyle()` instead of setting `--figure` by hand.

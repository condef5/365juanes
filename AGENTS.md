# Agents

## ui-sdk

Before using ui-sdk, follow the `ui-sdk` skill if it's installed, and read `node_modules/@ui-sdk/solid/docs/llms.txt`.
To build a new component, also search `node_modules/@ui-sdk/solid/docs/core.md` by heading, and read `rendering.md` next to it.

## Project

365 juanes: a daily (Wordle-style) take on 337 juanes, on Solid 2. A pot of 365 juanes counts down as you clear foods; players get 3 attempts per day with the same pieces and the ranking keeps the attempt that ate the most (no points); pieces arrive in a fixed orientation and items (picante 3x3 burn, giro) come from a daily kit plus combo x5 rewards.

- `src/engine/` is the pure game: seeded daily puzzle, actions (place, chili, activate), matches, combos, items, scoring. The leaderboard server replays submitted moves through it, so scores can't be forged. Keep it free of DOM and Solid imports.
- `server/index.ts` is the leaderboard (Bun + SQLite, one best-of-3 row per player per day). Vite proxies `/api` to it.
- Run `bun run dev` (app on :5174) and `bun run dev:server` (API on :8787). `bun test src` runs the tests.
- `scripts/render-brand-art.sh` regenerates the share image (`public/images/og.png`) and app icons from `scripts/brand-art.html` with headless Chrome. Set `VITE_SITE_URL` (see `.env`) before a production build so link previews get an absolute image URL.

## Design rules

- Colors come only from the tokens in `src/index.css` `@theme`: `bg`, `surface`, `raised`, `line`, `ink`, `muted`, one `accent` (green) and `danger` (red, also the picante). Food art supplies the rest of the color; don't add new hues.
- Text is sans (`font-sans`); numbers, counters and the logo are mono (`font-mono tabular-nums`). Sizes come from Tailwind's scale (`text-xs` to `text-6xl`), no arbitrary `text-[Npx]`.
- Every state that uses color also changes shape: dashed vs solid borders, stripes for "won't fit", text like "Agotado" for spent helpers.
- Player-facing words: *platos* (never *fichas*), *mesa* (never *tablero*), *ayudas* for picante and giro. The waiting platos are drawn at the mesa's `--cell-size` (set on `.play`).
- Sprite sizes are normalized per figure in `src/ui/sprite.ts`; use `spriteStyle()` instead of setting `--figure` by hand.

# 365 juanes

Reto diario inspirado en la selva peruana: hay 365 juanes en la olla y todos los jugadores reciben los mismos platos. Junta 3 o más iguales, encadena combos y trata de vaciarla.

Juega en [365juanes.tingo.pe](https://365juanes.tingo.pe).

<p align="center">
  <img src="docs/screenshots/mesa.png" width="200" alt="La mesa del día, con los platos listos para servir">
  <img src="docs/screenshots/tutorial.png" width="200" alt="Tutorial: la olla de 365 juanes">
  <img src="docs/screenshots/ranking.png" width="200" alt="Ranking del reto de hoy">
  <img src="docs/screenshots/olla-vacia.png" width="200" alt="Salón de la fama Olla vacía">
</p>

## Cómo se juega

- Los platos llegan de a dos (patarashca, inchicapi, juane y tacacho). Toca una casilla de la mesa (6×6) para servirlos: nada cae ni se acomoda solo.
- Tres o más iguales en fila o columna desaparecen. Cada plato que eliminas es un juane menos en la olla.
- Cada turno seguido en que limpias algo sube tu combo. Al llegar a ×5 ganas una ayuda al azar.
- Empiezas el día con 2 charapitas (queman un área de 3×3) y 1 giro (durante 5 turnos puedes rotar los platos).
- Tienes 2 intentos cada 8 horas (00:00, 08:00 y 16:00, hora de Lima) con los mismos platos. Los que no uses no pasan al siguiente tramo. Al ranking va el intento en que más juanes comiste en el día.

## Características

- Un reto nuevo cada día, igual para todos (el día cambia a medianoche en hora de Lima).
- Ranking de hoy, con flechas a días anteriores y tu lugar en el percentil.
- Salón de la fama **Olla vacía**: quienes se comieron los 365 juanes en un solo intento.
- Código de transferencia para usar el mismo jugador en otro dispositivo.
- El servidor vuelve a reproducir cada jugada, así no se pueden falsificar los resultados.

## Stack

- Frontend: Vite, Solid, TypeScript y Tailwind CSS.
- API y ranking: Cloudflare Worker con D1.
- Tests y scripts: bun.

## Desarrollo local

```bash
bun install
bun run db:migrate:local
bun run dev          # app en :5174
bun run dev:server   # API en :8787 (Vite proxifica /api)
```

Otras tareas útiles:

```bash
bun test src
bun run typecheck
bun run build
```

El botón DEV (abajo a la izquierda) solo aparece con `bun run dev`. `.dev.vars` (`DEV=1`) habilita los endpoints de desarrollo del worker; no se despliega a producción.

## Deploy

Hace falta haber iniciado sesión con Wrangler (`npx wrangler login`). La base D1 `juanes` y el dominio `365juanes.tingo.pe` ya están en `wrangler.jsonc`. `.env.production` define `VITE_SITE_URL` para las previews al compartir el enlace.

```bash
bun run db:migrate   # solo si hay migraciones nuevas
bun run deploy       # bun run build && wrangler deploy
```

## Estructura

```
src/            frontend y motor del juego
src/engine/     lógica pura del puzzle diario (sin DOM ni Solid)
src/ui/         interfaz
worker/         API del ranking y de las transferencias
migrations/     esquema de D1
public/         imágenes, sonidos y manifest
scripts/        arte de marca (imagen para compartir e iconos)
```

import { createMemo, createSignal, For, Show } from 'solid-js';
import { BOARD_SIZE, canPlace, chiliArea, FIGURES, placementCells } from '../engine/game';
import { click } from '../sound';
import { cellAtBoardLocal } from './board-hit';
import type { PlayableGame } from './game-controller';
import { spriteStyle } from './sprite';

function cellLabel(index: number, figure: number | null) {
  const row = Math.floor(index / BOARD_SIZE) + 1;
  const col = (index % BOARD_SIZE) + 1;
  const content = figure === null ? 'vacía' : FIGURES[figure];
  return `Fila ${row}, columna ${col}, ${content}`;
}

export function Board(props: { game: PlayableGame }) {
  const game = () => props.game;
  const [hovered, setHovered] = createSignal<number | null>(null);
  const cells = Array.from({ length: BOARD_SIZE * BOARD_SIZE }, (_, i) => i);

  const preview = createMemo(() => {
    const cell = hovered();
    if (cell === null || game().busy()) return null;
    if (game().chiliArmed()) {
      const area = chiliArea(cell);
      return { cells: area, ok: area.some((c) => game().board()[c] !== null), chili: true };
    }
    const target = placementCells(cell, game().orientation());
    if (!target) return null;
    return { cells: target, ok: canPlace(game().board(), cell, game().orientation()), chili: false };
  });

  const floatAt = createMemo(() => {
    const turn = game().clearing();
    // Charapita burns clear space but are not eaten, so they get no +N float.
    if (!turn || turn.kind !== 'place' || turn.cleared.length === 0) return null;
    const avg = (pick: (c: number) => number) =>
      turn.cleared.reduce((sum, c) => sum + pick(c), 0) / turn.cleared.length;
    return {
      x: `${((avg((c) => c % BOARD_SIZE) + 0.5) / BOARD_SIZE) * 100}%`,
      y: `${((avg((c) => Math.floor(c / BOARD_SIZE)) + 0.5) / BOARD_SIZE) * 100}%`,
      label: `+${turn.cleared.length}`,
      combo: turn.combo,
      lines: turn.lines,
    };
  });

  function hover(cell: number, withSound = false) {
    if (hovered() === cell || game().busy()) return;
    setHovered(cell);
    if (withSound) click('hover');
  }

  let boardEl: HTMLDivElement | undefined;

  function cellFromCoords(clientX: number, clientY: number): number | null {
    if (!boardEl) return null;
    const rect = boardEl.getBoundingClientRect();
    const style = getComputedStyle(boardEl);
    const gap = parseFloat(style.rowGap || style.gap) || 0;
    const padLeft = parseFloat(style.paddingLeft) || 0;
    const padTop = parseFloat(style.paddingTop) || 0;
    const padRight = parseFloat(style.paddingRight) || 0;
    const inner = rect.width - padLeft - padRight;
    const cell = (inner - gap * (BOARD_SIZE - 1)) / BOARD_SIZE;
    return cellAtBoardLocal(clientX - rect.left - padLeft, clientY - rect.top - padTop, {
      cell,
      gap,
      size: BOARD_SIZE,
    });
  }

  let touch: { pointer: number; cell: number } | null = null;

  const cellFrom = (element: Element | null) => {
    const cell = element?.closest<HTMLElement>('[data-cell]')?.dataset.cell;
    return cell === undefined ? null : Number(cell);
  };

  function endTouch() {
    touch = null;
    setHovered(null);
  }

  // A finger previews while it is down and places on release, so one tap is enough;
  // releasing capture lets the preview follow the finger across cells.
  function idle() {
    return game().finished() || game().state().status !== 'playing';
  }

  function press(event: PointerEvent, cell: number) {
    if (game().busy() || idle()) return;
    click('place', 'press');
    setHovered(cell);
    if (event.pointerType !== 'touch') return;
    touch = { pointer: event.pointerId, cell };
    const target = event.currentTarget as Element;
    if (target.hasPointerCapture(event.pointerId)) target.releasePointerCapture(event.pointerId);
  }

  function drag(event: PointerEvent) {
    if (!touch || event.pointerId !== touch.pointer) return;
    const cell = cellFrom(document.elementFromPoint(event.clientX, event.clientY)) ?? cellFromCoords(event.clientX, event.clientY);
    if (cell === null || cell === touch.cell) return;
    touch.cell = cell;
    hover(cell, true);
  }

  function movePointer(event: PointerEvent) {
    if (event.pointerType === 'touch') {
      drag(event);
      return;
    }
    const cell = cellFromCoords(event.clientX, event.clientY);
    // In the gap, keep the current origin so the preview does not jump mid-way.
    if (cell === null) return;
    hover(cell);
  }

  function release(event: PointerEvent) {
    if (event.pointerType === 'touch') {
      const cell = touch?.pointer === event.pointerId ? touch.cell : null;
      endTouch();
      if (cell !== null) game().tapCell(cell);
      return;
    }
    const cell = cellFrom(event.target as Element);
    if (cell === null) return;
    // The cell just got filled; hide the preview until the pointer moves to another cell.
    setHovered(null);
    game().tapCell(cell);
  }

  function onKeyDown(event: KeyboardEvent, cell: number) {
    const moves: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -BOARD_SIZE,
      ArrowDown: BOARD_SIZE,
    };
    const delta = moves[event.key];
    if (delta === undefined) return;
    event.preventDefault();
    const target = cell + delta;
    const sameRow = Math.floor(target / BOARD_SIZE) === Math.floor(cell / BOARD_SIZE);
    if (target < 0 || target >= BOARD_SIZE * BOARD_SIZE || (Math.abs(delta) === 1 && !sameRow)) return;
    document.querySelector<HTMLButtonElement>(`[data-cell="${target}"]`)?.focus();
  }

  return (
    <div
      ref={(el) => { boardEl = el; }}
      class="board"
      data-shake={
        game().clearing()?.kind === 'chili' || (floatAt()?.combo ?? 0) >= 3 || (floatAt()?.lines ?? 0) >= 2
          ? 'true'
          : 'false'
      }
      data-chili={game().chiliArmed() ? '' : undefined}
      // Only a live board captures touch; otherwise vertical swipes scroll the page.
      data-idle={game().state().status !== 'playing' || game().finished() ? '' : undefined}
      onPointerMove={movePointer}
      onPointerUp={release}
      onPointerLeave={endTouch}
      onPointerCancel={endTouch}
      onContextMenu={(event) => {
        event.preventDefault();
        game().rotate();
      }}
    >
      <For each={cells}>
        {(index) => {
          const figure = () => game().board()[index] ?? null;
          const previewState = () => {
            const p = preview();
            if (!p || !p.cells.includes(index)) return undefined;
            if (p.chili) return p.ok ? 'chili' : 'blocked';
            return p.ok ? 'ok' : 'blocked';
          };
          const ghostFigure = () => {
            const p = preview();
            const piece = game().currentPiece();
            if (!p?.ok || p.chili || !piece) return null;
            const slot = p.cells.indexOf(index);
            return slot === -1 ? null : piece[slot]!;
          };
          return (
            <button
              type="button"
              class="cell"
              data-cell={index}
              data-preview={previewState()}
              data-invalid={game().rejected().includes(index) ? '' : undefined}
              data-clearing={game().clearing()?.cleared.includes(index) ? '' : undefined}
              aria-label={cellLabel(index, figure())}
              disabled={idle()}
              onPointerDown={(event) => press(event, index)}
              onFocus={(event) => event.currentTarget.matches(':focus-visible') && hover(index)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  if (!event.repeat) click('place', 'press');
                  setHovered(null);
                  game().tapCell(index);
                } else {
                  onKeyDown(event, index);
                }
              }}
            >
              <Show when={figure() !== null}>
                <div class="sprite" style={spriteStyle(figure() ?? 0)} />
              </Show>
              <Show when={ghostFigure() !== null}>
                <div class="sprite ghost" style={spriteStyle(ghostFigure() ?? 0)} />
              </Show>
            </button>
          );
        }}
      </For>
      <Show when={floatAt()}>
        {(f) => (
          <div class="float-score" style={{ '--x': f().x, '--y': f().y }}>
            <div class="text-2xl text-accent">{f().label}</div>
            <Show when={f().combo > 1 || f().lines > 1}>
              <div class="text-sm text-accent">
                {f().combo > 1 ? `COMBO x${f().combo}` : ''}
                {f().combo > 1 && f().lines > 1 ? ' · ' : ''}
                {f().lines > 1 ? `${f().lines} líneas` : ''}
              </div>
            </Show>
          </div>
        )}
      </Show>
    </div>
  );
}

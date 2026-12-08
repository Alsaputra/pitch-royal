// Keyboard and pointer input. Held keys give a movement vector and a sprint flag; the pointer gives
// the aim; the shot key charges while held and strikes on release, and one-shot presses (start or
// rematch, pause) are queued as bit flags so a press between two frames is never lost.
import { FIELD } from './config.js';

export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;

const LEFT = new Set(['ArrowLeft', 'KeyA']);
const RIGHT = new Set(['ArrowRight', 'KeyD']);
const UP = new Set(['ArrowUp', 'KeyW']);
const DOWN = new Set(['ArrowDown', 'KeyS']);
const SPRINT = new Set(['ShiftLeft', 'ShiftRight']);
const CONFIRM = new Set(['Space', 'Enter']);
const PAUSE = new Set(['KeyP', 'Escape']);
const PASS = new Set(['KeyC', 'KeyJ', 'KeyE']);

export function createInput(canvas) {
  const held = new Set();
  let actions = 0;
  let pointer = { x: FIELD.width / 2, y: FIELD.height / 2, seen: false };
  let pressStart = -1;
  let release = 0;
  let pass = 0;
  let view = { scale: 1, x: 0, y: 0 };
  let confirmOnPointer = false;

  function any(set) {
    for (const code of held) if (set.has(code)) return 1;
    return 0;
  }

  window.addEventListener('keydown', (event) => {
    if (event.code === 'Space') {
      if (!event.repeat) {
        actions |= ACTION_CONFIRM;
        if (pressStart < 0) pressStart = performance.now();
      }
      event.preventDefault();
      return;
    }
    if (PAUSE.has(event.code)) {
      if (!event.repeat) actions |= ACTION_PAUSE;
      held.add(event.code);
      event.preventDefault();
      return;
    }
    if (PASS.has(event.code)) {
      if (!event.repeat) pass = 1;
      held.add(event.code);
      event.preventDefault();
      return;
    }
    if (!CONFIRM.has(event.code) && !LEFT.has(event.code) && !RIGHT.has(event.code) && !UP.has(event.code) && !DOWN.has(event.code) && !SPRINT.has(event.code)) return;
    held.add(event.code);
    event.preventDefault();
  });
  window.addEventListener('keyup', (event) => {
    held.delete(event.code);
    if (event.code === 'Space' && pressStart >= 0) {
      release = performance.now() - pressStart;
      pressStart = -1;
    }
  });
  window.addEventListener('blur', () => {
    held.clear();
    pressStart = -1;
  });

  /** The canvas is scaled to fit the window: convert a pointer event to field coordinates. */
  function toField(event) {
    const rect = canvas.getBoundingClientRect();
    const sx = canvas.width ? rect.width / canvas.width : 1;
    const sy = canvas.height ? rect.height / canvas.height : 1;
    const px = (event.clientX - rect.left) / sx;
    const py = (event.clientY - rect.top) / sy;
    pointer = { x: (px - view.x) / view.scale, y: (py - view.y) / view.scale, seen: true };
  }
  canvas.addEventListener('pointermove', toField);
  canvas.addEventListener('pointerdown', (event) => {
    toField(event);
    actions |= ACTION_CONFIRM;
    confirmOnPointer = true;
    if (pressStart < 0) pressStart = performance.now();
  });
  canvas.addEventListener('pointerup', () => {
    if (pressStart >= 0) {
      release = performance.now() - pressStart;
      pressStart = -1;
    }
  });

  return {
    /** Lets the input map the pointer through the same scale the renderer uses. */
    setView(next) {
      view = next;
    },
    /** The movement vector, sprint flag and aim each frame, and the one-shot presses once. */
    read(player, maxChargeMs) {
      const x = any(RIGHT) - any(LEFT);
      const y = any(DOWN) - any(UP);
      const sprint = any(SPRINT) === 1;
      const aim = pointer.seen && player ? Math.atan2(pointer.y - player.y, pointer.x - player.x) : player ? player.facing : 0;
      const charging = pressStart >= 0 && !confirmOnPointer;
      const charge = charging ? Math.min(1, (performance.now() - pressStart) / maxChargeMs) : 0;
      const output = { x, y, sprint, aim, charge, kick: 0, pass: false, actions };
      actions = 0;
      if (release > 0) {
        output.kick = 250 + Math.min(1, release / maxChargeMs) * 610;
        release = 0;
        confirmOnPointer = false;
      }
      if (pass > 0) {
        output.pass = true;
        pass = 0;
      }
      return output;
    },
  };
}

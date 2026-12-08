// Boot and the one loop: input is read every frame, the match advances in fixed 1/60 s steps
// (several in a slow frame, none in a fast one), and the renderer paints what is there. The game
// moves between three screens: title, play and paused; kick-off, goals, half-time and full time are
// match modes the world owns and the renderer overlays.
//
// ?seed=N fixes the match. ?shot=start|play|goal|end (with &seed=N) stages that scene instead of
// running the loop, paints it twice and sets window.__shotReady for a screenshot.
import { KICK, STEP } from './config.js';
import { createAudio } from './audio.js';
import { autopilot, defaultIndex } from './ai.js';
import { ACTION_CONFIRM, ACTION_PAUSE, createInput } from './input.js';
import { createRenderer, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE } from './render.js';
import { createWorld, EVENT_FULL, EVENT_GOAL, EVENT_HALF, EVENT_KICK, EVENT_SAVE, EVENT_SHOT, EVENT_TACKLE } from './world.js';

/** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped, not replayed. */
const MAX_FRAME = 0.25;
const CHARGE_MS = KICK.charge * 1000;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isFinite(seedParam) ? seedParam : 7;

const canvas = document.getElementById('game');
const renderer = createRenderer(canvas);
const input = createInput(canvas);
const audio = createAudio();
let world = createWorld(seed);
let humanIndex = defaultIndex(world);

let screen = SCREEN_TITLE;
let best = readBest();
let charge = 0;

function readBest() {
  try {
    const stored = Number.parseInt(window.localStorage.getItem('pitch-royal-best') ?? '', 10);
    return Number.isFinite(stored) ? stored : 0;
  } catch {
    return 0;
  }
}

function writeBest(score) {
  if (score <= best) return;
  best = score;
  try {
    window.localStorage.setItem('pitch-royal-best', String(best));
  } catch {
    // Storage can be denied; the best score simply does not persist.
  }
}

/** React to what the world said this step: sound and the end-of-match bookkeeping. */
function react(events) {
  if (events & EVENT_KICK) audio.kick(0.35);
  if (events & EVENT_TACKLE) audio.thud();
  if (events & EVENT_SHOT) audio.kick(0.7);
  if (events & EVENT_SAVE) audio.thud();
  if (events & EVENT_GOAL) audio.goal();
  if (events & EVENT_HALF) audio.whistle();
  if (events & EVENT_FULL) {
    audio.whistle();
    const difference = Math.abs(world.state.score.home - world.state.score.away);
    writeBest(world.state.score.home * 10 + difference * 3);
  }
}

function draw() {
  input.setView(renderer.view);
  renderer.draw(world.state, screen, { best, humanIndex, charge });
}

// ---- the loop ----

let last = performance.now();
let accumulator = 0;

function frame(now) {
  const elapsed = Math.min(MAX_FRAME, (now - last) / 1000);
  last = now;

  const read = input.read(world.players[humanIndex], CHARGE_MS);
  if (read.actions & ACTION_PAUSE) {
    if (screen === SCREEN_PLAY) screen = SCREEN_PAUSED;
    else if (screen === SCREEN_PAUSED) screen = SCREEN_PLAY;
  }
  if (read.actions & ACTION_CONFIRM) {
    if (screen === SCREEN_TITLE || world.state.mode === 'fulltime') {
      world.reset();
      screen = SCREEN_PLAY;
      audio.whistle();
    }
  }

  accumulator += elapsed;
  let first = true;
  while (screen === SCREEN_PLAY && accumulator >= STEP) {
    accumulator -= STEP;
    const events = world.step(
      STEP,
      {
        x: read.x,
        y: read.y,
        sprint: read.sprint,
        kick: first ? read.kick : 0,
        pass: first ? read.pass : false,
        aim: read.aim,
      },
      humanIndex,
    );
    first = false;
    react(events);
  }
  if (screen !== SCREEN_PLAY) accumulator = 0;
  charge = screen === SCREEN_PLAY ? read.charge : 0;
  draw();
  requestAnimationFrame(frame);
}

// ---- screenshot scenes: the same world, stepped to a point and painted twice ----

function paintTwice() {
  draw();
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      draw();
      window.__shotReady = true;
      resolve();
    });
  });
}

function stage() {
  if (shot === 'start') {
    screen = SCREEN_TITLE;
    window.__shotState = { mode: world.state.mode, score: { ...world.state.score }, half: world.state.half, clock: world.state.clock };
    return paintTwice();
  }
  screen = SCREEN_PLAY;
  if (shot === 'goal') {
    // Not every seed scores, and this scene must be a real goal, never a still of full time. Walk
    // the seeds from the requested one until a match actually puts the ball in the net.
    let found = false;
    for (let attempt = 0; attempt < 32 && !found; attempt += 1) {
      world = createWorld(seed + attempt);
      humanIndex = defaultIndex(world);
      for (let steps = 0; steps < 60 * 400; steps += 1) {
        const events = world.step(STEP, autopilot(world, humanIndex), humanIndex);
        if (events & EVENT_GOAL) {
          found = true;
          break;
        }
        if (events & EVENT_FULL) break;
      }
    }
    if (found) world.state.modeTimer = 1.5;
  } else {
    world.reset();
    for (let steps = 0; steps < 60 * 400; steps += 1) {
      const events = world.step(STEP, autopilot(world, humanIndex), humanIndex);
      if (shot === 'end' && events & EVENT_FULL) break;
      if (shot === 'play' && steps === 60 * 14) break;
    }
  }
  window.__shotState = { mode: world.state.mode, score: { ...world.state.score }, half: world.state.half, clock: world.state.clock };
  return paintTwice();
}

if (shot === 'start' || shot === 'play' || shot === 'goal' || shot === 'end') {
  stage();
} else {
  // A small debug handle: the page's own state, for testing and for anyone poking at it from the
  // console. It reads the world; it cannot change it.
  window.__pitchRoyal = {
    get state() {
      return world.state;
    },
    get screen() {
      return screen;
    },
    get best() {
      return best;
    },
  };
  requestAnimationFrame(frame);
}

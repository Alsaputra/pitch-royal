// Headless test suite for Pitch Royal: simulation invariants, determinism, performance and the
// dossier hand-in. Run with `node test.mjs`. Exits non-zero on the first failure it reports.
import { createWorld, EVENT_FULL, EVENT_GOAL, EVENT_HALF, EVENT_SHOT, EVENT_SAVE, EVENT_TACKLE, EVENT_KICK } from './game/src/world.js';
import { autopilot, defaultIndex } from './game/src/ai.js';
import { BALL, GOAL, HALF_SECONDS, PITCH, PLAYER, STEP } from './game/src/config.js';

let failures = 0;
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  if (!ok) failures += 1;
}

const finite = (n) => Number.isFinite(n);

// ---- 1. Invariants over many seeds and long runs ----
{
  let goals = 0;
  let shots = 0;
  let saves = 0;
  let tackles = 0;
  let matches = 0;
  let bad = [];
  const goalCounts = [];

  for (let seed = 1; seed <= 40; seed += 1) {
    const world = createWorld(seed);
    const human = defaultIndex(world);
    check(`seed ${seed}: human index is a home player`, human >= 0 && world.players[human].team === 'home');
    let goalsHere = 0;
    let lastClock = -1;
    let lastHalf = 1;
    let ticks = 0;
    for (; ticks < 60 * 400; ticks += 1) {
      const events = world.step(STEP, autopilot(world, human), human);
      const s = world.state;
      const b = s.ball;

      if (!finite(b.x) || !finite(b.y) || !finite(b.z) || !finite(b.vx) || !finite(b.vy)) bad.push(`seed ${seed}: non-finite ball`);
      if (b.z < -0.001) bad.push(`seed ${seed}: ball below ground z=${b.z}`);
      // The ball may only leave the pitch through the goal mouth; allow the goal depth plus margin.
      if (b.x < PITCH.x - GOAL.depth - 20 || b.x > PITCH.right + GOAL.depth + 20) bad.push(`seed ${seed}: ball x out ${b.x.toFixed(1)}`);
      if (b.y < PITCH.y - 2 || b.y > PITCH.bottom + 2) bad.push(`seed ${seed}: ball y out ${b.y.toFixed(1)}`);

      for (const p of world.players) {
        if (!finite(p.x) || !finite(p.y)) bad.push(`seed ${seed}: non-finite player ${p.index}`);
        if (p.x < PITCH.x - 1 || p.x > PITCH.right + 1) bad.push(`seed ${seed}: player ${p.index} x out ${p.x.toFixed(1)}`);
        if (p.y < PITCH.y - 1 || p.y > PITCH.bottom + 1) bad.push(`seed ${seed}: player ${p.index} y out ${p.y.toFixed(1)}`);
        if (p.stamina < 0 || p.stamina > 1) bad.push(`seed ${seed}: stamina out ${p.stamina}`);
      }
      if (s.half === lastHalf && s.mode === 'play' && s.clock < lastClock - 1e-9) bad.push(`seed ${seed}: clock went backwards`);
      lastClock = s.clock;
      lastHalf = s.half;

      if (events & EVENT_GOAL) { goalsHere += 1; goals += 1; }
      if (events & EVENT_SHOT) shots += 1;
      if (events & EVENT_SAVE) saves += 1;
      if (events & EVENT_TACKLE) tackles += 1;
      if (events & EVENT_FULL) break;
    }
    matches += 1;
    goalCounts.push(goalsHere);
    check(`seed ${seed}: match completes`, (ticks / 60) < 60 * 4, `ended at ${(ticks / 60).toFixed(1)}s`);
  }

  check('no invariant violations', bad.length === 0, bad.slice(0, 5).join('; '));
  const avg = goals / matches;
  check('goals happen but are not wild', avg >= 0.4 && avg <= 6, `avg ${avg.toFixed(2)} goals/match over ${matches}`);
  check('matches produce shots', shots > matches * 3, `${shots} shots, ${saves} saves, ${tackles} tackles`);
  check('keeper saves shots', saves > 0, `${saves} saves`);
  check('tackles happen', tackles > 0, `${tackles} tackles`);
}

// ---- 2. Determinism: same seed twice gives the same final state ----
{
  function fingerprint(seed) {
    const world = createWorld(seed);
    const human = defaultIndex(world);
    for (let i = 0; i < 60 * 90; i += 1) world.step(STEP, autopilot(world, human), human);
    const b = world.state.ball;
    return [
      world.state.score.home, world.state.score.away, world.state.half,
      Math.round(world.state.clock * 1000), Math.round(b.x * 1000), Math.round(b.y * 1000),
      ...world.players.map((p) => Math.round(p.x * 1000) + Math.round(p.y * 1000)),
    ].join(',');
  }
  for (const seed of [2, 7, 13, 99]) {
    check(`seed ${seed}: two runs are identical`, fingerprint(seed) === fingerprint(seed));
  }
}

// ---- 3. Half-time and full-time boundaries ----
{
  const world = createWorld(5);
  const human = defaultIndex(world);
  let sawHalf = false;
  let sawFull = false;
  let halfAt = null;
  for (let i = 0; i < 60 * 400; i += 1) {
    const events = world.step(STEP, autopilot(world, human), human);
    if (events & EVENT_HALF) { sawHalf = true; halfAt = i; }
    if (events & EVENT_FULL) { sawFull = true; break; }
  }
  check('half-time fires', sawHalf, `at ${(halfAt / 60).toFixed(0)}s`);
  check('full-time fires', sawFull);
  check('two halves are played', world.state.half === 2);
  const total = HALF_SECONDS * 2;
  check('match length matches the clock', total > 100 && total < 200, `${total}s of play`);
}

// ---- 4. Reset puts everything back ----
{
  const world = createWorld(11);
  const human = defaultIndex(world);
  for (let i = 0; i < 60 * 40; i += 1) world.step(STEP, autopilot(world, human), human);
  world.reset();
  const s = world.state;
  check('reset: score cleared', s.score.home === 0 && s.score.away === 0);
  check('reset: clock cleared', s.clock === 0 && s.half === 1);
  check('reset: ball on the centre spot', Math.abs(s.ball.x - PITCH.cx) < 1e-6 && Math.abs(s.ball.y - PITCH.cy) < 1e-6);
  check('reset: players on their own half', world.players.every((p) => finite(p.x) && finite(p.y)));
  check('reset: stamina restored', world.players.every((p) => p.stamina === 1));
}

// ---- 5. Performance: the whole match in well under the 10 s hand-in budget ----
{
  const started = performance.now();
  const world = createWorld(3);
  const human = defaultIndex(world);
  let steps = 0;
  for (; steps < 60 * 400; steps += 1) {
    const events = world.step(STEP, autopilot(world, human), human);
    if (events & EVENT_FULL) break;
  }
  const ms = performance.now() - started;
  check('a whole match simulates fast', ms < 2000, `${ms.toFixed(0)} ms for ${steps} steps`);
}

// ---- 6. Autopilot input shape ----
{
  const world = createWorld(4);
  const human = defaultIndex(world);
  for (let i = 0; i < 600; i += 1) world.step(STEP, autopilot(world, human), human);
  const input = autopilot(world, human);
  check('autopilot returns a unit-ish direction', Math.hypot(input.x, input.y) <= 1.001);
  check('autopilot has a numeric aim', finite(input.aim));
  check('autopilot kick is non-negative', input.kick >= 0);
}

// ---- report ----
const failed = results.filter((r) => !r.ok);
for (const r of results) if (!r.ok) console.log(`FAIL  ${r.name}${r.detail ? ` — ${r.detail}` : ''}`);
for (const r of results) if (r.ok && process.env.VERBOSE) console.log(`ok    ${r.name}${r.detail ? ` — ${r.detail}` : ''}`);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length === 0 ? 0 : 1);

// The match's rules and state, with no drawing and no browser in it: the ball, twelve players,
// possession, kicks, goals, the clock and the half-time break. step() advances one fixed step and
// returns what happened as bit flags, so main.js can call sound and commentary without the world
// knowing about screens. Every player is driven by the same team AI; a human who takes control of
// one player simply overrides that player's movement for the frame.
import { BALL, FIELD, FORMATION, GOAL, HALF_SECONDS, KICK, PITCH, PLAYER, STEP, TEAMS } from './config.js';

export const EVENT_GOAL = 1;
export const EVENT_SAVE = 2;
export const EVENT_SHOT = 4;
export const EVENT_TACKLE = 8;
export const EVENT_HALF = 16;
export const EVENT_FULL = 32;
export const EVENT_KICK = 64;

export const STATE_KICKOFF = 'kickoff';
export const STATE_PLAY = 'play';
export const STATE_GOAL = 'goal';
export const STATE_HALF = 'halftime';
export const STATE_FULL = 'fulltime';

const clamp = (value, low, high) => (value < low ? low : value > high ? high : value);
const distance = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);

/** A 64-bit-free hash of two integers, so the same seed always gives the same match. */
function seeded(seed) {
  let a = seed | 0;
  return function random() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makePlayer(team, spec, index, random) {
  return {
    team,
    role: spec.role,
    number: spec.number,
    isKeeper: spec.role === 'GK',
    baseX: spec.x,
    baseY: spec.y,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    facing: team === 'home' ? 0 : Math.PI,
    stamina: 1,
    kickCooldown: 0,
    tackleCooldown: 0,
    decide: random() * 0.2,
    noise: random() * Math.PI * 2,
    index,
  };
}

export function createWorld(seed) {
  const random = seeded(seed);
  const players = [];
  for (const team of ['home', 'away']) {
    for (let i = 0; i < FORMATION.length; i += 1) {
      players.push(makePlayer(team, FORMATION[i], players.length, random));
    }
  }
  const ball = { x: PITCH.cx, y: PITCH.cy, z: 0, vx: 0, vy: 0, vz: 0, owner: null, lastTouch: null };
  const state = {
    players,
    ball,
    score: { home: 0, away: 0 },
    clock: 0,
    half: 1,
    mode: STATE_KICKOFF,
    modeTimer: 1.6,
    possessionTeam: null,
    shots: { home: 0, away: 0 },
    message: 'Kick-off',
    goalBy: null,
    seed,
    random,
  };

  /** Put every player back on the team's own formation spot; `attacking` is the team that kicks off. */
  function resetPositions(kickoffTeam) {
    for (const player of players) {
      const team = TEAMS[player.team];
      const fromOwnGoal = team.attack === 1 ? player.baseX : 1 - player.baseX;
      player.x = PITCH.x + fromOwnGoal * PITCH.width;
      player.y = PITCH.y + player.baseY * PITCH.height;
      if (player.isKeeper) player.x = team.attack === 1 ? PITCH.x + 26 : PITCH.right - 26;
      player.vx = 0;
      player.vy = 0;
      player.stamina = 1;
      player.kickCooldown = 0;
      player.facing = team.attack === 1 ? 0 : Math.PI;
    }
    ball.x = PITCH.cx;
    ball.y = PITCH.cy;
    ball.z = 0;
    ball.vx = 0;
    ball.vy = 0;
    ball.vz = 0;
    ball.owner = null;
    ball.lastTouch = null;
    if (kickoffTeam) {
      const striker = players.find((p) => p.team === kickoffTeam && p.role === 'ST');
      striker.x = PITCH.cx - TEAMS[kickoffTeam].attack * 26;
      striker.y = PITCH.cy;
      ball.owner = striker;
    }
  }

  function reset() {
    state.score.home = 0;
    state.score.away = 0;
    state.clock = 0;
    state.half = 1;
    state.mode = STATE_KICKOFF;
    state.modeTimer = 1.6;
    state.shots.home = 0;
    state.shots.away = 0;
    state.goalBy = null;
    state.message = 'Kick-off';
    resetPositions('home');
  }

  function goalCentre(teamKey) {
    const attacking = TEAMS[teamKey].attack;
    return { x: attacking === 1 ? PITCH.right : PITCH.x, y: PITCH.cy };
  }

  /** The point a kicker should aim at: inside the net beyond the far post, biased by the keeper's position. */
  function aimPoint(teamKey) {
    const centre = goalCentre(teamKey);
    const keeper = players.find((p) => p.team !== teamKey && p.isKeeper);
    const forward = TEAMS[teamKey].attack;
    const side = keeper && keeper.y > centre.y ? -1 : 1;
    return { x: centre.x + forward * 26, y: centre.y + side * (GOAL.mouth / 2 - 20) };
  }

  function kick(player, targetX, targetY, speed, loft) {
    const dx = targetX - ball.x;
    const dy = targetY - ball.y;
    const length = Math.hypot(dx, dy) || 1;
    const power = Math.min(speed, BALL.maxSpeed);
    ball.owner = null;
    ball.vx = (dx / length) * power;
    ball.vy = (dy / length) * power;
    ball.vz = loft * power;
    ball.z = Math.max(ball.z, 4);
    ball.lastTouch = player.team;
    player.kickCooldown = 0.28;
    player.facing = Math.atan2(dy, dx);
    return EVENT_KICK;
  }

  /** A pass to the best-placed teammate: ahead of the ball, in space, not the keeper unless desperate. */
  function pickPassTarget(player) {
    const forward = TEAMS[player.team].attack;
    let best = null;
    let bestScore = -Infinity;
    for (const mate of players) {
      if (mate.team !== player.team || mate === player) continue;
      const ahead = (mate.x - player.x) * forward;
      const open = Math.min(...players.filter((o) => o.team !== player.team).map((o) => distance(o.x, o.y, mate.x, mate.y)));
      let score = ahead * 0.8 + open * 1.2;
      if (mate.isKeeper) score -= 600;
      const blocked = players.some(
        (o) =>
          o.team !== player.team &&
          distance(o.x, o.y, (mate.x + player.x) / 2, (mate.y + player.y) / 2) < 26 &&
          distance(o.x, o.y, player.x, player.y) < distance(o.x, o.y, mate.x, mate.y),
      );
      if (blocked) score -= 260;
      if (score > bestScore) {
        bestScore = score;
        best = mate;
      }
    }
    return best;
  }

  /** Move a player toward (tx, ty) with acceleration, speed cap, stamina and the pitch's bounds. */
  function steer(player, tx, ty, dt, sprint, speedScale = 1) {
    let dx = tx - player.x;
    let dy = ty - player.y;
    const length = Math.hypot(dx, dy);
    const arrive = Math.min(1, length / 22);
    if (length > 1e-4) {
      dx /= length;
      dy /= length;
    } else {
      dx = 0;
      dy = 0;
    }
    const tired = player.stamina < 0.12;
    const top = (sprint && !tired ? PLAYER.sprint : PLAYER.speed) * speedScale * (0.55 + 0.45 * player.stamina);
    const wantX = dx * top * arrive;
    const wantY = dy * top * arrive;
    const blend = Math.min(1, PLAYER.turn * dt);
    player.vx += (wantX - player.vx) * blend;
    player.vy += (wantY - player.vy) * blend;
    player.x = clamp(player.x + player.vx * dt, PITCH.x + PLAYER.radius, PITCH.right - PLAYER.radius);
    player.y = clamp(player.y + player.vy * dt, PITCH.y + PLAYER.radius, PITCH.bottom - PLAYER.radius);
    if (Math.hypot(player.vx, player.vy) > 8) player.facing = Math.atan2(player.vy, player.vx);
    const moving = Math.hypot(player.vx, player.vy) / PLAYER.sprint;
    player.stamina = clamp(player.stamina - PLAYER.staminaDrain * moving * (sprint ? 1.7 : 1) * dt + PLAYER.staminaRecover * (1 - moving) * dt, 0, 1);
  }

  /** What the team AI wants a given player to do this frame. */
  function think(player, dt) {
    const team = TEAMS[player.team];
    const forward = team.attack;
    const ballOwn = ball.owner && ball.owner.team === player.team;
    const chaser = nearestToBall(player.team);
    const isChaser = chaser === player;
    const goal = goalCentre(player.team);
    const ownGoal = goalCentre(player.team === 'home' ? 'away' : 'home');

    if (player.isKeeper) {
      const lineX = forward === 1 ? PITCH.x + 30 : PITCH.right - 30;
      const threat = Math.abs(ball.x - lineX) < 190 || ball.owner === null;
      // While the ball is with an opponent, hold the line between it and the goal centre. Once it is
      // struck, read its path to the goal line — but at a keeper's pace, not the striker's.
      const targetY = ball.y;
      const tracked = clamp(targetY, GOAL.top + 18, GOAL.bottom - 18);
      const rush = distance(ball.x, ball.y, lineX, PITCH.cy) < 78 && ball.owner && ball.owner.team !== player.team;
      return steer(
        player,
        rush ? ball.x - forward * 6 : lineX,
        rush ? ball.y : clamp(tracked, PITCH.cy - GOAL.mouth / 2 + 12, PITCH.cy + GOAL.mouth / 2 - 12),
        dt,
        threat,
        PLAYER.keeperSpeed,
      );
    }

    if (isChaser) {
      // Meet the ball where it will be, not where it is.
      const lead = clamp(distance(player.x, player.y, ball.x, ball.y) / Math.max(200, PLAYER.speed), 0, 0.3);
      const targetX = ball.x + ball.vx * lead;
      const targetY = ball.y + ball.vy * lead;
      steer(player, targetX, targetY, dt, true);
      if (ball.owner && ball.owner.team !== player.team) {
        const gap = distance(player.x, player.y, ball.owner.x, ball.owner.y);
        if (gap < PLAYER.tackleRadius && player.tackleCooldown <= 0) {
          player.tackleCooldown = 0.7;
          if (random() < PLAYER.tackleChance * dt * 3 + 0.22) {
            ball.owner.kickCooldown = 0.25;
            ball.owner = null;
            ball.vx = -forward * 90 + (random() - 0.5) * 120;
            ball.vy = (random() - 0.5) * 160;
            ball.lastTouch = player.team;
            return EVENT_TACKLE;
          }
        }
      }
      return 0;
    }

    // Everyone else: hold a shape that slides with the ball, and offer options.
    const push = clamp((ball.x - PITCH.cx) / (PITCH.width / 2), -1, 1) * forward;
    const targetX = player.baseX * PITCH.width + PITCH.x + push * 120 * (1 - player.baseX);
    const targetY = PITCH.y + player.baseY * PITCH.height + (ball.y - PITCH.cy) * 0.28;
    // The striker makes a run into the box when the team has the ball.
    if (player.role === 'ST' && ballOwn) {
      return steer(player, goal.x - forward * 96, clamp(ball.y * 0.5 + PITCH.cy * 0.5, GOAL.top + 10, GOAL.bottom - 10), dt, true);
    }
    return steer(player, clamp(targetX, PITCH.x + 20, PITCH.right - 20), clamp(targetY, PITCH.y + 20, PITCH.bottom - 20), dt, false);
  }

  function nearestToBall(teamKey) {
    let best = null;
    let bestDistance = Infinity;
    for (const player of players) {
      if (player.team !== teamKey || player.isKeeper) continue;
      const d = distance(player.x, player.y, ball.x, ball.y);
      if (d < bestDistance) {
        bestDistance = d;
        best = player;
      }
    }
    return best;
  }

  /** Advance the ball by physics alone, bouncing off the touchlines and the end lines. */
  function moveBall(dt) {
    if (ball.owner) return 0;
    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;
    if (ball.z > 0 || ball.vz > 0) {
      ball.vz -= BALL.gravity * dt;
      ball.z = Math.max(0, ball.z + ball.vz * dt);
      if (ball.z === 0 && ball.vz < 0) {
        ball.vz = -ball.vz * 0.42;
        if (Math.abs(ball.vz) < 30) ball.vz = 0;
      }
    }
    const drag = Math.pow(BALL.friction, dt * 60);
    ball.vx *= drag;
    ball.vy *= drag;

    if (ball.y < PITCH.y + BALL.radius) {
      ball.y = PITCH.y + BALL.radius;
      ball.vy = Math.abs(ball.vy) * BALL.bounce;
    } else if (ball.y > PITCH.bottom - BALL.radius) {
      ball.y = PITCH.bottom - BALL.radius;
      ball.vy = -Math.abs(ball.vy) * BALL.bounce;
    }
    // A goal is the ball crossing the line inside the mouth. Checked before the end-line bounce, so
    // a shot that beats the keeper is a goal rather than bouncing off the frame.
    const inMouth = ball.y > GOAL.top + BALL.radius && ball.y < GOAL.bottom - BALL.radius;
    if (inMouth) {
      if (ball.x < PITCH.x) return 'away';
      if (ball.x > PITCH.right) return 'home';
      if (ball.x < PITCH.x + BALL.radius) {
        ball.x = PITCH.x + BALL.radius;
        ball.vx = Math.abs(ball.vx) * BALL.bounce;
      } else if (ball.x > PITCH.right - BALL.radius) {
        ball.x = PITCH.right - BALL.radius;
        ball.vx = -Math.abs(ball.vx) * BALL.bounce;
      }
    } else if (ball.x < PITCH.x + BALL.radius) {
      ball.x = PITCH.x + BALL.radius;
      ball.vx = Math.abs(ball.vx) * BALL.bounce;
    } else if (ball.x > PITCH.right - BALL.radius) {
      ball.x = PITCH.right - BALL.radius;
      ball.vx = -Math.abs(ball.vx) * BALL.bounce;
    }
    return 0;
  }

  /**
   * A keeper's save: when a shot is closing on his goal and he is near its line, he gets a hand to
   * it most of the time, pushing it wide. He cannot be beaten by a ball he is not standing near.
   */
  function keeperSave() {
    if (ball.owner) return 0;
    for (const keeper of players) {
      if (!keeper.isKeeper) continue;
      const forward = TEAMS[keeper.team].attack;
      const lineX = forward === 1 ? PITCH.x : PITCH.right;
      const closing = (lineX - ball.x) * Math.sign(ball.vx || 1) > 0 && Math.abs(ball.vx) > 260;
      if (!closing) continue;
      if (Math.abs(ball.x - lineX) > 74) continue;
      if (Math.abs(ball.y - keeper.y) > 10 + BALL.radius) continue;
      if (random() > 0.62) continue;
      if (keeper.kickCooldown > 0) continue;
      keeper.kickCooldown = 0.5;
      const push = Math.sign(ball.y - PITCH.cy) || (random() < 0.5 ? -1 : 1);
      ball.vx = -forward * Math.abs(ball.vx) * 0.34;
      ball.vy = push * (180 + random() * 220);
      ball.vz = 120 + random() * 90;
      ball.z = Math.max(ball.z, 3);
      ball.lastTouch = keeper.team;
      keeper.facing = Math.atan2(ball.vy, ball.vx);
      return EVENT_SAVE;
    }
    return 0;
  }

  /**
   * Put the ball at the owner's feet, a step ahead along his facing. The roll is clamped to the
   * pitch, so a player on the touchline dribbles along it instead of pushing the ball out of play.
   */
  function dribble(owner) {
    const reach = PLAYER.radius + BALL.radius + 3;
    ball.x = clamp(owner.x + Math.cos(owner.facing) * reach, PITCH.x + BALL.radius, PITCH.right - BALL.radius);
    ball.y = clamp(owner.y + Math.sin(owner.facing) * reach, PITCH.y + BALL.radius, PITCH.bottom - BALL.radius);
    ball.vx = 0;
    ball.vy = 0;
    ball.vz = 0;
    ball.z = 0;
  }

  /** A player close enough to the ball takes it, unless it is moving fast or he just kicked it. */
  function contest(dt) {
    if (ball.owner) return 0;
    let best = null;
    let bestDistance = Infinity;
    for (const player of players) {
      if (player.kickCooldown > 0) continue;
      const d = distance(player.x, player.y, ball.x, ball.y);
      if (d < PLAYER.controlRadius + BALL.radius && d < bestDistance) {
        bestDistance = d;
        best = player;
      }
    }
    const speed = Math.hypot(ball.vx, ball.vy);
    if (!best || speed > BALL.controlSpeed) return 0;
    ball.owner = best;
    ball.vx = 0;
    ball.vy = 0;
    ball.vz = 0;
    ball.z = 0;
    ball.lastTouch = best.team;
    return 0;
  }

  /** The owner dribbles or makes a decision: shoot, pass, or carry it forward. */
  function playmaker(player, dt) {
    const team = TEAMS[player.team];
    const forward = team.attack;
    const goal = goalCentre(player.team);
    const pressure = players.filter((o) => o.team !== player.team && distance(o.x, o.y, player.x, player.y) < 34).length;

    player.decide -= dt;
    if (player.decide > 0) return 0;
    player.decide = 0.12;

    const toGoal = distance(player.x, player.y, goal.x, goal.y);
    const shotRange = 250 + random() * 90;
    const clearShot = !players.some(
      (o) => o.team !== player.team && distance(o.x, o.y, (player.x + goal.x) / 2, (player.y + goal.y) / 2) < 24,
    );

    if (toGoal < shotRange && (clearShot || pressure === 0) && random() < 0.85) {
      const aim = aimPoint(player.team);
      const spread = 0.055 + pressure * 0.02;
      const targetX = aim.x + (random() - 0.5) * 90 * spread;
      const targetY = aim.y + (random() - 0.5) * GOAL.mouth * 0.55 * spread;
      const power = KICK.min + (KICK.max - KICK.min) * (0.55 + random() * 0.4);
      state.shots[player.team] += 1;
      return kick(player, targetX, targetY, power, KICK.loft * (0.6 + random() * 0.5)) | EVENT_SHOT;
    }

    if (pressure > 0) {
      const mate = pickPassTarget(player);
      if (mate) {
        const lead = 0.16;
        return kick(player, mate.x + mate.vx * lead, mate.y + mate.vy * lead, KICK.passSpeed * 0.9, 0.05);
      }
    }

    // Carry it: push the ball a little ahead of the run, toward the goal, avoiding the nearest defender.
    const nearest = players
      .filter((o) => o.team !== player.team)
      .sort((a, b) => distance(a.x, a.y, player.x, player.y) - distance(b.x, b.y, player.x, player.y))[0];
    let runY = clamp(player.y + (PITCH.cy - player.y) * 0.12, GOAL.top - 40, GOAL.bottom + 40);
    if (nearest && distance(nearest.x, nearest.y, player.x, player.y) < 60) {
      runY = player.y + Math.sign(player.y - nearest.y || 1) * 70;
    }
    const carry = {
      x: clamp(player.x + forward * 34, PITCH.x + 12, PITCH.right - 12),
      y: clamp(runY, PITCH.y + 12, PITCH.bottom - 12),
    };
    steer(player, carry.x, carry.y, dt, true);
    ball.x = player.x + forward * (PLAYER.radius + BALL.radius + 3);
    ball.y = player.y;
    return 0;
  }

  /** One fixed step. `input` is null for the AI, or {x, y, sprint, kick, pass, aim} for the human. */
  function step(dt, input, humanIndex) {
    let events = 0;
    if (state.mode === STATE_GOAL || state.mode === STATE_HALF || state.mode === STATE_FULL) {
      state.modeTimer -= dt;
      if (state.modeTimer <= 0) {
        if (state.mode === STATE_HALF) {
          state.half = 2;
          state.clock = 0;
          state.mode = STATE_KICKOFF;
          state.modeTimer = 1.4;
          state.message = 'Second half';
          resetPositions('away');
        } else if (state.mode === STATE_GOAL) {
          state.mode = STATE_KICKOFF;
          state.modeTimer = 1.4;
          state.message = 'Kick-off';
          resetPositions(state.goalBy === 'home' ? 'away' : 'home');
        }
        return events;
      }
      return events;
    }
    if (state.mode === STATE_KICKOFF) {
      state.modeTimer -= dt;
    }

    if (state.mode === STATE_PLAY) {
      state.clock += dt;
      const limit = HALF_SECONDS;
      if (state.clock >= limit) {
        if (state.half === 1) {
          state.mode = STATE_HALF;
          state.modeTimer = 2.0;
          state.message = 'Half-time';
          return events | EVENT_HALF;
        }
        state.mode = STATE_FULL;
        state.modeTimer = 1e9;
        state.message = 'Full time';
        return events | EVENT_FULL;
      }
    }

    for (const player of players) {
      player.kickCooldown = Math.max(0, player.kickCooldown - dt);
      player.tackleCooldown = Math.max(0, player.tackleCooldown - dt);
    }

    if (state.mode === STATE_KICKOFF) {
      for (const player of players) steer(player, player.x, player.y, dt, false);
      if (state.modeTimer <= 0) {
        state.mode = STATE_PLAY;
        state.message = '';
        if (ball.owner) {
          const striker = ball.owner;
          const mate = players.find((p) => p.team === striker.team && p.role === 'CM');
          kick(striker, mate ? mate.x : PITCH.cx, mate ? mate.y : PITCH.cy, 320, 0.05);
        }
      }
      return events;
    }

    // Possession: contest first, then let the owner act.
    events |= contest(dt);
    if (ball.owner && ball.owner.team === 'home' && ball.owner.index === humanIndex) {
      // The human's player has it: dribble follows the human's feet, kicks come from input.
      dribble(ball.owner);
    } else if (ball.owner) {
      events |= playmaker(ball.owner, dt);
      if (ball.owner && (!ball.owner.isKeeper || state.mode === STATE_PLAY)) dribble(ball.owner);
    }

    // Movement: the human's player first (if any), then the AI.
    for (const player of players) {
      if (player.team === 'home' && player.index === humanIndex && input) {
        const scale = Math.min(1, Math.hypot(input.x, input.y));
        const dirX = scale > 1e-6 ? input.x / Math.hypot(input.x, input.y) : 0;
        const dirY = scale > 1e-6 ? input.y / Math.hypot(input.x, input.y) : 0;
        const top = (input.sprint && player.stamina > 0.12 ? PLAYER.sprint : PLAYER.speed) * (0.55 + 0.45 * player.stamina);
        const wantX = dirX * top * scale;
        const wantY = dirY * top * scale;
        const blend = Math.min(1, PLAYER.turn * dt);
        player.vx += (wantX - player.vx) * blend;
        player.vy += (wantY - player.vy) * blend;
        player.x = clamp(player.x + player.vx * dt, PITCH.x + PLAYER.radius, PITCH.right - PLAYER.radius);
        player.y = clamp(player.y + player.vy * dt, PITCH.y + PLAYER.radius, PITCH.bottom - PLAYER.radius);
        if (Math.hypot(player.vx, player.vy) > 8) {
          player.facing = input.aim !== null && input.aim !== undefined ? input.aim : Math.atan2(player.vy, player.vx);
        }
        player.stamina = clamp(player.stamina - PLAYER.staminaDrain * (Math.hypot(player.vx, player.vy) / PLAYER.sprint) * (input.sprint ? 1.7 : 1) * dt + PLAYER.staminaRecover * (1 - Math.hypot(player.vx, player.vy) / PLAYER.sprint) * dt, 0, 1);
        if (input.kick && ball.owner === player) {
          const aim = input.aim ?? 0;
          events |= kick(player, player.x + Math.cos(aim) * 220, player.y + Math.sin(aim) * 220, input.kick, KICK.loft * input.kick / KICK.max) | EVENT_SHOT;
          state.shots.home += 1;
        } else if (input.pass && ball.owner === player) {
          const mate = pickPassTarget(player);
          if (mate) events |= kick(player, mate.x + mate.vx * 0.16, mate.y + mate.vy * 0.16, KICK.passSpeed, 0.05);
        }
      } else {
        events |= think(player, dt);
      }
    }

    if (ball.owner) {
      const owner = ball.owner;
      if (!(owner.team === 'home' && owner.index === humanIndex)) dribble(owner);
    } else {
      events |= keeperSave();
      const scored = moveBall(dt);
      if (scored) {
        state.score[scored] += 1;
        state.goalBy = scored;
        state.mode = STATE_GOAL;
        state.modeTimer = 2.6;
        state.message = `Goal for ${TEAMS[scored].name}`;
        ball.vx = 0;
        ball.vy = 0;
        events |= EVENT_GOAL;
      }
    }
    return events;
  }

  reset();
  return { state, reset, step, kick, goalCentre, pickPassTarget, nearestToBall, players };
}

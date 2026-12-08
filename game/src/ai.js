// The soccer brain that plays both teams and the players nearest the ball. It is the same code
// that drives the shot scenes and the live demo's autopilot, so the screenshots show what the
// game really does: hold a shape, press the ball, tackle, pass into space and shoot for the far post.
import { FORMATION, KICK, PITCH, TEAMS } from './config.js';

const distance = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);

/** The human-controlled player's index; the AI leaves that player to the player. */
export function defaultIndex(world) {
  return world.players.findIndex((p) => p.team === 'home' && p.role === 'CM');
}

/**
 * The input object the human's player would send, decided by looking at the ball and the goal:
 * dribble toward the far post when there is space, pass under pressure, shoot in range.
 */
export function autopilot(world, humanIndex) {
  const { state, players } = world;
  const ball = state.ball;
  const me = players[humanIndex];
  const team = TEAMS[me.team];
  const goal = world.goalCentre(me.team);
  const dx = goal.x - me.x;
  const dy = goal.y - me.y;
  const aim = Math.atan2(dy, dx);
  const owns = ball.owner === me;

  if (!owns) {
    // Chase where the ball will be in a moment.
    const lead = Math.min(0.35, distance(me.x, me.y, ball.x, ball.y) / 340);
    const tx = ball.x + ball.vx * lead;
    const ty = ball.y + ball.vy * lead;
    const vx = tx - me.x;
    const vy = ty - me.y;
    const length = Math.hypot(vx, vy) || 1;
    return { x: vx / length, y: vy / length, sprint: true, kick: 0, pass: false, aim: Math.atan2(vy, vx) };
  }

  const pressure = players.filter((o) => o.team !== me.team && distance(o.x, o.y, me.x, me.y) < 32).length;
  const toGoal = distance(me.x, me.y, goal.x, goal.y);
  if (toGoal < 260 && pressure <= 1) {
    return { x: 0, y: 0, sprint: false, kick: KICK.max, pass: false, aim };
  }
  if (pressure > 0) {
    const mate = world.pickPassTarget(me);
    if (mate) return { x: 0, y: 0, sprint: false, kick: 0, pass: true, aim };
  }
  // Run at goal, drifting toward the centre when wide.
  const ty = PITCH.cy + (me.y - PITCH.cy) * 0.35;
  const vx = PITCH.x + goal.x > 0 ? goal.x - me.x : 0;
  const vy = ty - me.y;
  const length = Math.hypot(vx, vy) || 1;
  return { x: vx / length, y: vy / length, sprint: true, kick: 0, pass: false, aim };
}

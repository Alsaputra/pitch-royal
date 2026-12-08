// Drawing only: the match's state in, pixels out. The 1280x720 playfield is scaled to fit the
// window and centred, and a static pitch (mown stripes, markings, goals, crowd) is painted once
// into an offscreen canvas, so a frame only draws the players, the ball and the scoreboard.
import { FIELD, FONT, GOAL, HALF_SECONDS, MATCH_MINUTES, PALETTE, PITCH, TEAMS } from './config.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';

const CROWD_ROWS = 5;
const BALL_HALO = 'rgba(255,255,255,0.35)';

function roundRect(context, x, y, width, height, radius) {
  context.beginPath();
  context.moveTo(x + radius, y);
  context.arcTo(x + width, y, x + width, y + height, radius);
  context.arcTo(x + width, y + height, x, y + height, radius);
  context.arcTo(x, y + height, x, y, radius);
  context.arcTo(x, y, x + width, y, radius);
  context.closePath();
}

/** Minutes and seconds on the match clock, from the half's real seconds. */
export function matchClock(state) {
  const within = Math.min(1, state.clock / HALF_SECONDS);
  const minutes = within * MATCH_MINUTES + (state.half === 2 ? MATCH_MINUTES : 0);
  const whole = Math.floor(minutes);
  const seconds = Math.floor((minutes - whole) * 60);
  return `${String(whole).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function paintCrowd(context) {
  const bands = [
    { y: 0, height: PITCH.y - 8, seed: 7 },
    { y: PITCH.bottom + 8, height: FIELD.height - PITCH.bottom - 8, seed: 23 },
  ];
  for (const band of bands) {
    const shade = context.createLinearGradient(0, band.y, 0, band.y + band.height);
    shade.addColorStop(0, '#121a26');
    shade.addColorStop(1, '#0d131c');
    context.fillStyle = shade;
    context.fillRect(0, band.y, FIELD.width, band.height);
    let seed = band.seed;
    const next = () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x7fffffff;
    };
    const rowHeight = band.height / CROWD_ROWS;
    for (let row = 0; row < CROWD_ROWS; row += 1) {
      for (let x = 8; x < FIELD.width; x += 13) {
        const r = next();
        const team = r > 0.55 ? TEAMS.home.kit : r > 0.16 ? TEAMS.away.kit : '#d7dee8';
        context.globalAlpha = 0.35 + next() * 0.55;
        context.fillStyle = team;
        context.beginPath();
        context.arc(x + next() * 8, band.y + rowHeight * (row + 0.5) + next() * 4, 2.4 + next() * 1.2, 0, Math.PI * 2);
        context.fill();
      }
    }
    context.globalAlpha = 1;
    // A rail and advertising boards between the crowd and the pitch.
    const rail = band.y < PITCH.y ? band.y + band.height : band.y;
    context.fillStyle = '#0a1017';
    context.fillRect(0, band.y < PITCH.y ? rail - 16 : rail, FIELD.width, 16);
    const boards = ['RIVERSIDE PARK', 'MAKEFUN CUP', 'THE ROYALS', 'MATCHDAY', 'NORTHGATE'];
    for (let i = 0; i < boards.length; i += 1) {
      const width = FIELD.width / boards.length;
      context.fillStyle = i % 2 === 0 ? '#12314f' : '#3a1620';
      context.fillRect(i * width + 4, band.y < PITCH.y ? rail - 16 : rail, width - 8, 16);
      context.fillStyle = 'rgba(255,255,255,0.72)';
      context.font = `9px ${FONT}`;
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillText(boards[i], i * width + width / 2, (band.y < PITCH.y ? rail - 16 : rail) + 8);
    }
  }
}

/** One goal: the net, the frame and the shadow of the crossbar, drawn behind or in front of play. */
function paintGoal(context, side) {
  const forward = side === 'left' ? -1 : 1;
  const lineX = side === 'left' ? PITCH.x : PITCH.right;
  const backX = lineX + forward * GOAL.depth;
  const top = GOAL.top;
  const height = GOAL.mouth;
  const x0 = Math.min(lineX, backX);
  const width = GOAL.depth;

  const net = context.createLinearGradient(x0, 0, x0 + width, 0);
  net.addColorStop(0, 'rgba(230,244,255,0.18)');
  net.addColorStop(1, 'rgba(230,244,255,0.34)');
  context.fillStyle = net;
  context.fillRect(x0, top, width, height);

  context.strokeStyle = 'rgba(240,248,255,0.55)';
  context.lineWidth = 1;
  for (let y = top + 8; y < top + height; y += 10) {
    context.beginPath();
    context.moveTo(x0, y);
    context.lineTo(x0 + width, y);
    context.stroke();
  }
  for (let x = x0 + 8; x < x0 + width; x += 10) {
    context.beginPath();
    context.moveTo(x, top);
    context.lineTo(x, top + height);
    context.stroke();
  }
  context.strokeStyle = '#f4f8ff';
  context.lineWidth = 5;
  context.beginPath();
  context.moveTo(lineX, top);
  context.lineTo(lineX, top + height);
  context.stroke();
  context.lineWidth = 4;
  context.beginPath();
  context.moveTo(x0, top);
  context.lineTo(x0 + width, top);
  context.moveTo(x0, top + height);
  context.lineTo(x0 + width, top + height);
  context.stroke();
}

function paintMarkings(context) {
  context.strokeStyle = PALETTE.line;
  context.fillStyle = PALETTE.line;
  context.lineWidth = 3;
  context.strokeRect(PITCH.x, PITCH.y, PITCH.width, PITCH.height);

  // Halfway line and centre circle.
  context.beginPath();
  context.moveTo(PITCH.cx, PITCH.y);
  context.lineTo(PITCH.cx, PITCH.bottom);
  context.stroke();
  context.beginPath();
  context.arc(PITCH.cx, PITCH.cy, 72, 0, Math.PI * 2);
  context.stroke();
  context.beginPath();
  context.arc(PITCH.cx, PITCH.cy, 4, 0, Math.PI * 2);
  context.fill();

  for (const side of [-1, 1]) {
    const lineX = side === -1 ? PITCH.x : PITCH.right;
    // Penalty area 132 deep, 300 tall; goal area 52 deep, 150 tall.
    context.strokeRect(side === -1 ? lineX : lineX - 132, PITCH.cy - 150, 132, 300);
    context.strokeRect(side === -1 ? lineX : lineX - 52, PITCH.cy - 75, 52, 150);
    context.beginPath();
    context.arc(lineX + side * 96, PITCH.cy, 4, 0, Math.PI * 2);
    context.fill();
    // The penalty arc, only the part outside the box.
    context.beginPath();
    context.arc(lineX + side * 96, PITCH.cy, 70, side === -1 ? -0.62 : Math.PI - 0.62, side === -1 ? 0.62 : Math.PI + 0.62);
    context.stroke();
    // Corner arcs.
    for (const corner of [-1, 1]) {
      context.beginPath();
      context.arc(lineX, corner === -1 ? PITCH.y : PITCH.bottom, 12, 0, Math.PI * 2);
      context.stroke();
    }
  }
}

function buildPitchLayer() {
  const layer = document.createElement('canvas');
  layer.width = FIELD.width;
  layer.height = FIELD.height;
  const context = layer.getContext('2d');
  context.fillStyle = PALETTE.backdrop;
  context.fillRect(0, 0, FIELD.width, FIELD.height);
  paintCrowd(context);

  // Mown stripes, then a soft vignette so the pitch reads as lit from above.
  const stripes = 9;
  context.fillStyle = PALETTE.grass;
  context.fillRect(PITCH.x, PITCH.y, PITCH.width, PITCH.height);
  for (let i = 0; i < stripes; i += 1) {
    context.fillStyle = i % 2 === 0 ? PALETTE.grassDark : PALETTE.grassLight;
    context.fillRect(PITCH.x + (i * PITCH.width) / stripes, PITCH.y, PITCH.width / stripes, PITCH.height);
  }
  const glow = context.createRadialGradient(PITCH.cx, PITCH.cy, 80, PITCH.cx, PITCH.cy, PITCH.width * 0.65);
  glow.addColorStop(0, 'rgba(255,255,255,0.10)');
  glow.addColorStop(1, 'rgba(0,0,0,0.22)');
  context.fillStyle = glow;
  context.fillRect(PITCH.x, PITCH.y, PITCH.width, PITCH.height);

  paintGoal(context, 'left');
  paintGoal(context, 'right');
  paintMarkings(context);
  return layer;
}

/** A player: shadow, kit disc, trim ring, number. The human's player gets a bright marker. */
function drawPlayer(context, player, controlled) {
  const team = TEAMS[player.team];
  const kit = player.isKeeper ? team.keeper : team.kit;
  const shorts = player.isKeeper ? team.keeperShorts : team.shorts;
  context.fillStyle = PALETTE.shadow;
  context.beginPath();
  context.ellipse(player.x, player.y + 5, 12, 6, 0, 0, Math.PI * 2);
  context.fill();

  if (controlled) {
    context.strokeStyle = 'rgba(255,255,255,0.9)';
    context.lineWidth = 2;
    context.beginPath();
    context.arc(player.x, player.y, 17, 0, Math.PI * 2);
    context.stroke();
  }
  context.fillStyle = kit;
  context.beginPath();
  context.arc(player.x, player.y, 11, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = shorts;
  context.beginPath();
  context.arc(player.x, player.y + 4.5, 8.2, 0, Math.PI * 2);
  context.fill();
  context.strokeStyle = team.trim;
  context.lineWidth = 1.6;
  context.beginPath();
  context.arc(player.x, player.y, 11, 0, Math.PI * 2);
  context.stroke();

  // Facing notch, so a run has direction.
  context.fillStyle = team.trim;
  context.beginPath();
  context.arc(player.x + Math.cos(player.facing) * 8.5, player.y + Math.sin(player.facing) * 8.5, 2.4, 0, Math.PI * 2);
  context.fill();

  context.fillStyle = team.trim;
  context.font = `bold 9px ${FONT}`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(String(player.number), player.x, player.y - 0.5);
}

function drawBall(context, ball) {
  const lift = Math.min(1, ball.z / 60);
  const shadowScale = 1 - lift * 0.4;
  context.fillStyle = 'rgba(0,0,0,0.32)';
  context.beginPath();
  context.ellipse(ball.x, ball.y + 7 + ball.z * 0.35, 7 * shadowScale, 4 * shadowScale, 0, 0, Math.PI * 2);
  context.fill();

  const x = ball.x;
  const y = ball.y - ball.z * 0.55;
  context.fillStyle = BALL_HALO;
  context.beginPath();
  context.arc(x, y, 11.5, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = PALETTE.ball;
  context.beginPath();
  context.arc(x, y, 7.5, 0, Math.PI * 2);
  context.fill();
  context.strokeStyle = '#b9c4d2';
  context.lineWidth = 1;
  context.beginPath();
  context.arc(x, y, 7.5, 0, Math.PI * 2);
  context.stroke();
  context.fillStyle = PALETTE.ballInk;
  for (const [ox, oy, r] of [
    [0, -2.4, 1.7],
    [-2.6, 1.8, 1.5],
    [2.6, 1.8, 1.5],
  ]) {
    context.beginPath();
    context.arc(x + ox, y + oy, r, 0, Math.PI * 2);
    context.fill();
  }
}

/** The scoreboard: two kits, the score, the half and the match clock, centred over the stand. */
function drawScoreboard(context, state) {
  const width = 430;
  const height = 56;
  const x = (FIELD.width - width) / 2;
  const y = 16;
  context.fillStyle = PALETTE.panel;
  roundRect(context, x, y, width, height, 12);
  context.fill();
  context.strokeStyle = PALETTE.panelEdge;
  context.lineWidth = 1.4;
  context.stroke();

  const home = TEAMS.home;
  const away = TEAMS.away;
  context.fillStyle = home.kit;
  roundRect(context, x + 14, y + 16, 26, 24, 6);
  context.fill();
  context.fillStyle = away.kit;
  roundRect(context, x + width - 40, y + 16, 26, 24, 6);
  context.fill();
  context.fillStyle = home.trim;
  context.font = `bold 11px ${FONT}`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(home.short, x + 27, y + 28.5);
  context.fillStyle = away.trim;
  context.fillText(away.short, x + width - 27, y + 28.5);

  context.fillStyle = PALETTE.text;
  context.font = `bold 30px ${FONT}`;
  context.fillText(`${state.score.home}  -  ${state.score.away}`, x + width / 2, y + 30);

  context.fillStyle = PALETTE.muted;
  context.font = `10px ${FONT}`;
  context.fillText(state.half === 1 ? '1ST HALF' : '2ND HALF', x + width / 2, y + 48);
  context.fillStyle = PALETTE.accent;
  context.font = `bold 15px ${FONT}`;
  context.textAlign = 'right';
  context.fillText(matchClock(state), x + width - 52, y + 28);
  context.textAlign = 'left';
  context.fillStyle = PALETTE.muted;
  context.font = `10px ${FONT}`;
  context.fillText('SHOTS', x + 52, y + 30);
}

function drawStats(context, state, humanIndex, charge) {
  const height = 34;
  const y = FIELD.height - height - 10;
  context.fillStyle = PALETTE.panel;
  roundRect(context, 16, y, FIELD.width - 32, height, 10);
  context.fill();
  context.strokeStyle = PALETTE.panelEdge;
  context.stroke();

  const me = state.players[humanIndex];
  context.fillStyle = PALETTE.muted;
  context.font = `11px ${FONT}`;
  context.textAlign = 'left';
  context.textBaseline = 'middle';
  context.fillText(`YOU  #${me ? me.number : 8} ${me ? me.role : 'CM'}`, 32, y + height / 2);

  // Stamina bar.
  const barX = 150;
  const barWidth = 150;
  context.fillStyle = 'rgba(255,255,255,0.14)';
  roundRect(context, barX, y + 12, barWidth, 10, 5);
  context.fill();
  context.fillStyle = me && me.stamina < 0.25 ? '#ff8b6b' : '#7ee08a';
  roundRect(context, barX, y + 12, Math.max(6, barWidth * (me ? me.stamina : 1)), 10, 5);
  context.fill();
  context.fillStyle = PALETTE.muted;
  context.fillText('STAMINA', barX, y + 8);

  context.fillStyle = PALETTE.text;
  context.font = `bold 13px ${FONT}`;
  context.fillText(`SHOTS  ${state.shots.home} - ${state.shots.away}`, 340, y + height / 2);

  if (charge > 0) {
    const cx = 560;
    context.fillStyle = 'rgba(255,255,255,0.14)';
    roundRect(context, cx, y + 12, 120, 10, 5);
    context.fill();
    context.fillStyle = '#ffd166';
    roundRect(context, cx, y + 12, Math.max(6, 120 * charge), 10, 5);
    context.fill();
    context.fillStyle = PALETTE.muted;
    context.fillText('POWER', cx, y + 8);
  }

  context.textAlign = 'right';
  context.fillStyle = PALETTE.muted;
  context.font = `12px ${FONT}`;
  const hint = 'WASD / ARROWS move    SHIFT sprint    SPACE hold to shoot    C pass    MOUSE aims';
  context.fillText(hint, FIELD.width - 30, y + height / 2);
}

function drawOverlayPanel(context, title, lines, prompt, accent) {
  const width = 620;
  const lineHeight = 30;
  const height = 150 + lines.length * lineHeight;
  const x = (FIELD.width - width) / 2;
  const y = (FIELD.height - height) / 2;
  context.fillStyle = 'rgba(6,10,16,0.78)';
  roundRect(context, x, y, width, height, 18);
  context.fill();
  context.strokeStyle = accent ?? PALETTE.panelEdge;
  context.lineWidth = 2;
  context.stroke();

  context.textAlign = 'center';
  context.textBaseline = 'alphabetic';
  context.fillStyle = PALETTE.text;
  context.font = `bold 46px ${FONT}`;
  context.fillText(title, FIELD.width / 2, y + 78);
  context.font = `17px ${FONT}`;
  context.fillStyle = PALETTE.muted;
  for (let i = 0; i < lines.length; i += 1) context.fillText(lines[i], FIELD.width / 2, y + 118 + i * lineHeight);
  context.fillStyle = accent ?? PALETTE.accent;
  context.font = `bold 18px ${FONT}`;
  context.fillText(prompt, FIELD.width / 2, y + height - 22);
}

/** The confetti that falls after a goal, drawn from the goal's own seed so it repeats. */
function drawConfetti(context, state) {
  if (state.mode !== 'goal') return;
  const team = TEAMS[state.goalBy ?? 'home'];
  context.save();
  context.globalAlpha = 0.9;
  for (let i = 0; i < 90; i += 1) {
    const t = (state.modeTimer + i * 0.017) % 1;
    const x = ((i * 97) % FIELD.width) + Math.sin(i) * 20;
    const y = t * FIELD.height;
    context.fillStyle = i % 3 === 0 ? '#ffd166' : i % 3 === 1 ? team.kit : '#f4f8ff';
    context.fillRect(x, y, 4, 8);
  }
  context.restore();
}

export function createRenderer(canvas) {
  const context = canvas.getContext('2d');
  const view = { scale: 1, x: 0, y: 0 };
  let pitchLayer = null;

  function resize() {
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(window.innerWidth * ratio);
    const height = Math.round(window.innerHeight * ratio);
    canvas.width = width;
    canvas.height = height;
    view.scale = Math.min(width / FIELD.width, height / FIELD.height);
    view.x = (width - FIELD.width * view.scale) / 2;
    view.y = (height - FIELD.height * view.scale) / 2;
  }

  function draw(state, screen, extras) {
    if (!pitchLayer) pitchLayer = buildPitchLayer();
    const { best = 0, humanIndex = -1, charge = 0 } = extras ?? {};
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = PALETTE.backdrop;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);
    context.drawImage(pitchLayer, 0, 0);

    for (const player of state.players) {
      if (player.team === 'away' || player.isKeeper) continue;
      drawPlayer(context, player, player.index === humanIndex);
    }
    for (const player of state.players) {
      if (player.team !== 'away' && !player.isKeeper) continue;
      drawPlayer(context, player, false);
    }
    drawBall(context, state.ball);
    drawConfetti(context, state);

    drawScoreboard(context, state);
    drawStats(context, state, humanIndex, charge);

    if (screen === SCREEN_TITLE) {
      drawOverlayPanel(
        context,
        'PITCH ROYAL',
        [
          'A five-a-side football match under the lights at Riverside Park.',
          'Hold SPACE to charge a shot, release to strike it where the mouse points.',
          `Best final score so far: ${best}`,
        ],
        'PRESS SPACE OR CLICK TO KICK OFF',
        'rgba(255,209,102,0.85)',
      );
    } else if (screen === SCREEN_PAUSED) {
      drawOverlayPanel(context, 'PAUSED', ['The referee holds the whistle.'], 'PRESS P TO PLAY ON');
    }

    if (state.mode === 'halftime') {
      drawOverlayPanel(context, 'HALF-TIME', [`${TEAMS.home.name}  ${state.score.home} - ${state.score.away}  ${TEAMS.away.name}`, 'The teams switch ends after the break.'], 'SECOND HALF KICKS OFF SHORTLY');
    } else if (state.mode === 'fulltime') {
      const home = state.score.home;
      const away = state.score.away;
      const result = home > away ? `${TEAMS.home.name} win!` : away > home ? `${TEAMS.away.name} win!` : 'A share of the points.';
      drawOverlayPanel(
        context,
        'FULL TIME',
        [`${TEAMS.home.short} ${home} - ${away} ${TEAMS.away.short}`, result, `Shots: ${state.shots.home} - ${state.shots.away}`],
        'PRESS SPACE FOR A REMATCH',
        'rgba(126,224,138,0.85)',
      );
    } else if (state.mode === 'goal') {
      const team = TEAMS[state.goalBy ?? 'home'];
      context.save();
      context.textAlign = 'center';
      context.font = `bold 110px ${FONT}`;
      context.lineWidth = 8;
      context.strokeStyle = 'rgba(0,0,0,0.5)';
      context.strokeText('GOAL!', FIELD.width / 2, PITCH.cy + 10);
      context.fillStyle = team.kit;
      context.fillText('GOAL!', FIELD.width / 2, PITCH.cy + 10);
      context.fillStyle = '#fff';
      context.font = `bold 24px ${FONT}`;
      context.fillText(team.name, FIELD.width / 2, PITCH.cy + 56);
      context.restore();
    }
  }

  resize();
  window.addEventListener('resize', resize);
  return { draw, resize, view };
}

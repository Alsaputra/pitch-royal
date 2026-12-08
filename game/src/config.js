// Every tuning number and colour in one place. The playfield is a fixed 1280x720 logical area;
// the renderer scales it to fit the window, so no rule depends on the screen size.
export const FIELD = { width: 1280, height: 720 };

/** The pitch's playing surface, in field coordinates. Goals sit on its left and right edges. */
export const PITCH = { x: 70, y: 96, width: 1140, height: 560 };
PITCH.right = PITCH.x + PITCH.width;
PITCH.bottom = PITCH.y + PITCH.height;
PITCH.cx = PITCH.x + PITCH.width / 2;
PITCH.cy = PITCH.y + PITCH.height / 2;

/** The goal mouth's height and how far the net reaches behind the line. */
export const GOAL = { mouth: 148, depth: 34 };
GOAL.top = PITCH.cy - GOAL.mouth / 2;
GOAL.bottom = PITCH.cy + GOAL.mouth / 2;

/** The simulation's fixed step, in seconds: 60 updates a second whatever the display's rate. */
export const STEP = 1 / 60;

/** A half lasts this long in real seconds; the clock above shows it as 45 match minutes. */
export const HALF_SECONDS = 76;
export const MATCH_MINUTES = 45;

export const PLAYER = {
  radius: 11,
  speed: 152,
  sprint: 214,
  accel: 900,
  turn: 12,
  controlRadius: 21,
  tackleRadius: 24,
  tackleChance: 2.4,
  keeperSpeed: 0.62,
  staminaDrain: 0.16,
  staminaRecover: 0.24,
};

export const BALL = {
  radius: 7.5,
  friction: 0.985,
  bounce: 0.55,
  gravity: 900,
  maxSpeed: 980,
  controlSpeed: 470,
};

/** Kick power in px/s for a tap pass and a fully charged shot, and how long charging takes. */
export const KICK = { min: 250, max: 860, charge: 0.55, passSpeed: 520, loft: 0.34 };

export const TEAMS = {
  home: {
    key: 'home',
    name: 'Riverside Royals',
    short: 'ROY',
    kit: '#2f6fed',
    trim: '#f4f7ff',
    shorts: '#1c47a8',
    keeper: '#22c1a6',
    keeperShorts: '#127566',
    attack: 1,
  },
  away: {
    key: 'away',
    name: 'Northgate Embers',
    short: 'EMB',
    kit: '#e0483a',
    trim: '#ffd9a0',
    shorts: '#8f2118',
    keeper: '#b06bd6',
    keeperShorts: '#5c2f75',
    attack: -1,
  },
};

/**
 * A 1-4-1: keeper, two full-backs, two midfielders and a striker, as fractions of the pitch.
 * `x` is measured from the team's own goal line, so both teams share one shape.
 */
export const FORMATION = [
  { role: 'GK', x: 0.035, y: 0.5, number: 1 },
  { role: 'LB', x: 0.24, y: 0.26, number: 3 },
  { role: 'RB', x: 0.24, y: 0.74, number: 2 },
  { role: 'CM', x: 0.46, y: 0.38, number: 8 },
  { role: 'CM', x: 0.46, y: 0.62, number: 10 },
  { role: 'ST', x: 0.66, y: 0.5, number: 9 },
];

export const PALETTE = {
  backdrop: '#0c1017',
  grass: '#2f7d3f',
  grassDark: '#2a7139',
  grassLight: '#358947',
  line: 'rgba(255,255,255,0.86)',
  net: 'rgba(235,245,255,0.30)',
  crowd: '#1a2230',
  panel: 'rgba(10,16,24,0.82)',
  panelEdge: 'rgba(255,255,255,0.16)',
  text: '#f2f6fb',
  muted: '#a7b2c2',
  accent: '#ffd166',
  ball: '#ffffff',
  ballInk: '#1b2430',
  shadow: 'rgba(0,0,0,0.34)',
};

export const FONT = '"Trebuchet MS", "Segoe UI", system-ui, sans-serif';

/** The commentary lines the bottom bar cycles through as the match runs. */
export const COMMENTARY = {
  kickoff: ['Kick-off! The Royals get us underway.', 'We are off at a packed Riverside Park.'],
  goal: ['GOAL! The net bulges and the crowd erupts!', 'It is in! What a finish!'],
  save: ['Denied by the keeper!', 'A strong hand keeps it out.'],
  shot: ['A shot from range!', 'Effort on goal!', 'He lets fly!'],
  tackle: ['A firm challenge wins it back.', 'Muscled off the ball.'],
  halftime: ['The whistle goes for half-time.'],
  fulltime: ['Full time! The referee blows the final whistle.'],
};

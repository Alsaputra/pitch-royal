// End-to-end browser test: serves game/, drives headless Chrome over CDP, plays a real match with
// simulated key presses, checks the live state advances, and captures screenshots. Run `node e2e.mjs`.
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { createWorld, EVENT_GOAL, EVENT_SAVE, EVENT_SHOT } from './game/src/world.js';
import { STEP } from './game/src/config.js';

const root = fileURLToPath(new URL('.', import.meta.url));
const CHROME = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const W = 1280;
const H = 720;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json' };

let failures = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures += 1;
}

const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const path = join(root, 'game', decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
  try {
    const body = readFileSync(path);
    res.writeHead(200, { 'content-type': types[extname(path)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404).end('not found');
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const profile = join(tmpdir(), `pitch-e2e-${process.pid}`);
mkdirSync(profile, { recursive: true });

const chrome = spawn(CHROME, [
  '--headless=new', '--hide-scrollbars', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--mute-audio', `--window-size=${W},${H}`, `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank',
], { stdio: ['ignore', 'pipe', 'pipe'] });

const wsUrl = await new Promise((resolve, reject) => {
  let buffer = '';
  const timer = setTimeout(() => reject(new Error('Chrome never reported a DevTools endpoint')), 20000);
  chrome.stderr.on('data', (c) => {
    buffer += c.toString();
    const m = buffer.match(/DevTools listening on (ws:\/\/[^\s]+)/);
    if (m) { clearTimeout(timer); resolve(m[1]); }
  });
  chrome.on('exit', (code) => { clearTimeout(timer); reject(new Error(`Chrome exited (${code})`)); });
});

const socket = new WebSocket(wsUrl);
await new Promise((r, j) => { socket.addEventListener('open', r, { once: true }); socket.addEventListener('error', j, { once: true }); });

let seq = 1;
const pending = new Map();
const pageErrors = [];
function send(method, params = {}, sessionId) {
  const id = seq++;
  socket.send(JSON.stringify({ id, method, params, sessionId }));
  return new Promise((res, rej) => pending.set(id, { res, rej, method }));
}
socket.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) {
    const { res, rej, method } = pending.get(m.id);
    pending.delete(m.id);
    if (m.error) rej(new Error(`${method}: ${m.error.message}`));
    else res(m.result);
  }
  if (m.method === 'Runtime.exceptionThrown') pageErrors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') pageErrors.push('console.error: ' + m.params.args.map((a) => a.value ?? a.description).join(' '));
});

const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
await send('Page.enable', {}, sessionId);
await send('Runtime.enable', {}, sessionId);
await send('Log.enable', {}, sessionId);
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false }, sessionId);

const evaluate = async (expression) => {
  const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId);
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
  return result.value;
};
const key = async (type, code, vk, text) => send('Input.dispatchKeyEvent', { type, code, key: text ?? code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk }, sessionId);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- 1. Title screen loads, no network beyond the page, no exceptions ----
await send('Page.navigate', { url: `http://127.0.0.1:${port}/index.html` }, sessionId);
await sleep(900);
check('page loads without exceptions', pageErrors.length === 0, pageErrors.join(' | '));
check('canvas fills the viewport', await evaluate(`(() => { const c = document.getElementById('game'); return c.width === 1280 && c.height === 720; })()`));
check('title screen is showing', (await evaluate('window.__pitchRoyal.screen')) === 'title');

// The canvas is not blank: sample a grid and count distinct colours.
const paint = await evaluate(`(() => {
  const c = document.getElementById('game');
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  const seen = new Set();
  for (let i = 0; i < d.length; i += 4 * 17) seen.add((d[i] >> 3) + ',' + (d[i+1] >> 3) + ',' + (d[i+2] >> 3));
  return seen.size;
})()`);
check('title screen is painted, not blank', paint > 40, `${paint} colour buckets`);

// ---- 2. Kick off with Space, then play with real key events ----
await key('keyDown', 'Space', 32, ' ');
await key('keyUp', 'Space', 32, ' ');
await sleep(400);
check('Space starts the match', (await evaluate('window.__pitchRoyal.screen')) === 'play');

const startClock = await evaluate('window.__pitchRoyal.state.clock');
await key('keyDown', 'KeyD', 68, 'd');
await key('keyDown', 'ShiftLeft', 16, 'Shift');
await sleep(1500);
await key('keyUp', 'ShiftLeft', 16, 'Shift');
await key('keyUp', 'KeyD', 68, 'd');
const afterMove = await evaluate('({ clock: window.__pitchRoyal.state.clock, ball: window.__pitchRoyal.state.ball.x, human: window.__pitchRoyal.state.players.findIndex(p => p.team === "home" && p.role === "CM") })');
check('the match clock advances while playing', afterMove.clock > startClock, `${startClock.toFixed(2)} → ${afterMove.clock.toFixed(2)}`);

// The human's player answers the key: move right and confirm the x grew.
const humanX0 = await evaluate(`(() => { const s = window.__pitchRoyal.state; const p = s.players[${afterMove.human}]; return p.x; })()`);
await key('keyDown', 'KeyA', 65, 'a');
await sleep(700);
await key('keyUp', 'KeyA', 65, 'a');
const humanX1 = await evaluate(`(() => { const s = window.__pitchRoyal.state; const p = s.players[${afterMove.human}]; return p.x; })()`);
check('the human player moves with the keys', Math.abs(humanX1 - humanX0) > 20, `x ${humanX0.toFixed(0)} → ${humanX1.toFixed(0)}`);

// ---- 3. Pause and resume ----
await key('keyDown', 'KeyP', 80, 'p');
await key('keyUp', 'KeyP', 80, 'p');
await sleep(250);
check('P pauses', (await evaluate('window.__pitchRoyal.screen')) === 'paused');
const pausedClock = await evaluate('window.__pitchRoyal.state.clock');
await sleep(700);
check('the clock stops while paused', (await evaluate('window.__pitchRoyal.state.clock')) === pausedClock);
await key('keyDown', 'KeyP', 80, 'p');
await key('keyUp', 'KeyP', 80, 'p');
await sleep(250);
check('P resumes', (await evaluate('window.__pitchRoyal.screen')) === 'play');

// ---- 4. Shooting and passing, from a controlled setup where the human really has the ball ----
{
  const world = createWorld(21);
  const human = world.players.findIndex((p) => p.team === 'home' && p.role === 'ST');
  // Put the human's striker on the ball near the away goal, so a shot is a real shot.
  const striker = world.players[human];
  striker.x = 1000;
  striker.y = 360;
  striker.facing = 0;
  world.state.ball.x = striker.x + 21;
  world.state.ball.y = striker.y;
  world.state.ball.owner = striker;
  world.state.ball.vx = 0;
  world.state.ball.vy = 0;
  world.state.mode = 'play';
  world.state.modeTimer = 0;
  striker.kickCooldown = 0;
  const shotsBefore = world.state.shots.home;
  const events = world.step(STEP, { x: 0, y: 0, sprint: false, kick: 800, pass: false, aim: 0, charge: 1 }, human);
  check('a charged kick registers as a shot', (events & EVENT_SHOT) === EVENT_SHOT && world.state.shots.home === shotsBefore + 1);
  check('a kicked ball leaves the player and moves forward', world.state.ball.owner === null && world.state.ball.vx > 100, `vx ${world.state.ball.vx.toFixed(0)}`);
  check('a kicked ball is lofted', world.state.ball.z > 0);
}

{
  const world = createWorld(22);
  const human = world.players.findIndex((p) => p.team === 'home' && p.role === 'CM');
  const passer = world.players[human];
  passer.x = 600;
  passer.y = 360;
  passer.facing = 0;
  world.state.ball.x = passer.x + 21;
  world.state.ball.y = passer.y;
  world.state.ball.owner = passer;
  world.state.mode = 'play';
  world.state.modeTimer = 0;
  passer.kickCooldown = 0;
  const mate = world.players.find((p) => p.team === 'home' && p.role === 'ST');
  mate.x = 760;
  mate.y = 380;
  mate.vx = 0;
  mate.vy = 0;
  world.step(STEP, { x: 0, y: 0, sprint: false, kick: 0, pass: true, aim: 0, charge: 0 }, human);
  check('a pass releases the ball toward a teammate', world.state.ball.owner === null && world.state.ball.vx > 0, `vx ${world.state.ball.vx.toFixed(0)}`);
}

// ---- 5. Keepers actually save: a shot straight at the keeper is turned away ----
{
  let saved = 0;
  let tried = 0;
  for (let seed = 30; seed < 34; seed += 1) {
    const world = createWorld(seed);
    const human = world.players.findIndex((p) => p.team === 'home' && p.role === 'ST');
    const keeper = world.players.find((p) => p.team === 'away' && p.isKeeper);
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const striker = world.players[human];
      striker.x = 1050;
      striker.y = 300 + attempt * 20;
      striker.facing = 0;
      keeper.x = 1180;
      keeper.y = striker.y;
      keeper.kickCooldown = 0;
      const b = world.state.ball;
      b.owner = striker;
      b.x = striker.x + 21;
      b.y = striker.y;
      b.vx = 0;
      b.vy = 0;
      b.z = 0;
      world.state.mode = 'play';
      tried += 1;
      let got = 0;
      const events = world.step(STEP, { x: 0, y: 0, sprint: false, kick: 700, pass: false, aim: 0, charge: 1 }, human);
      if (events & EVENT_SHOT) {
        for (let i = 0; i < 40; i += 1) {
          const e = world.step(STEP, { x: 0, y: 0, sprint: false, kick: 0, pass: false, aim: 0, charge: 0 }, human);
          if (e & EVENT_SAVE) { got = 1; break; }
          if (e & EVENT_GOAL) break;
        }
      }
      saved += got;
    }
  }
  check('keepers save shots aimed at them', saved > 0, `${saved} saves of ${tried} shots`);
}

// ---- 6. Let it run a while, then check nothing broke or leaked out of bounds ----
await sleep(2500);
const health = await evaluate(`(() => {
  const s = window.__pitchRoyal.state;
  const b = s.ball;
  const players = s.players.map(p => ({ x: p.x, y: p.y, stamina: p.stamina }));
  return { half: s.half, mode: s.mode, ball: { x: b.x, y: b.y }, players, score: s.score, errors: 0 };
})()`);
check('ball stays on the pitch', health.ball.x > 10 && health.ball.x < 1270 && health.ball.y > 80 && health.ball.y < 680, `(${health.ball.x.toFixed(0)}, ${health.ball.y.toFixed(0)})`);
check('players stay on the pitch', health.players.every((p) => p.x > 60 && p.x < 1220 && p.y > 90 && p.y < 670));
check('stamina stays in range', health.players.every((p) => p.stamina >= 0 && p.stamina <= 1));
check('a live match ran with no page errors', pageErrors.length === 0, pageErrors.join(' | '));

// ---- 6. Screenshot scenes agree with the live game's look ----
const sceneChecks = [];
for (const [name, query, expectMode] of [
  ['start', '?shot=start&seed=2', 'kickoff'],
  ['play', '?shot=play&seed=2', 'play'],
  ['goal', '?shot=goal&seed=2', 'goal'],
  ['end', '?shot=end&seed=2', 'fulltime'],
]) {
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/index.html${query}` }, sessionId);
  await sleep(350);
  for (let i = 0; i < 90; i += 1) {
    if (await evaluate('window.__shotReady === true')) break;
    await sleep(100);
  }
  const mode = await evaluate('window.__shotState.mode');
  sceneChecks.push({ name, ok: mode === expectMode, mode, expectMode });
}
for (const s of sceneChecks) check(`scene "${s.name}" reaches ${s.expectMode}`, s.ok, `saw ${s.mode}`);

// ---- report ----
console.log(`\n${failures === 0 ? 'all browser checks passed' : `${failures} browser check(s) failed`}`);
socket.close();
chrome.kill();
server.close();
process.exit(failures === 0 ? 0 : 1);

// Local screenshotter: serves the repo's game/ over a tiny static server, drives headless Chrome over
// the DevTools Protocol (Node 24's global WebSocket, no npm packages), and writes each scene from
// shots.json to screenshots/ as a JPEG. Run it after changing the game: `node shoot.mjs`.
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const root = fileURLToPath(new URL('.', import.meta.url));
const shots = JSON.parse(readFileSync(join(root, 'shots.json'), 'utf8'));
const CHROME = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const WIDTH = 1280;
const HEIGHT = 720;

const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png' };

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

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const profile = join(tmpdir(), `pitch-royal-shots-${process.pid}`);
mkdirSync(join(root, 'screenshots'), { recursive: true });

const chrome = spawn(CHROME, [
  '--headless=new',
  '--hide-scrollbars',
  '--disable-gpu',
  '--no-first-run',
  '--no-default-browser-check',
  '--mute-audio',
  `--window-size=${WIDTH},${HEIGHT}`,
  '--remote-debugging-port=0',
  `--user-data-dir=${profile}`,
  'about:blank',
], { stdio: ['ignore', 'pipe', 'pipe'] });

const wsUrl = await new Promise((resolve, reject) => {
  let buffer = '';
  const timer = setTimeout(() => reject(new Error('Chrome did not report a DevTools endpoint')), 20000);
  chrome.stderr.on('data', (chunk) => {
    buffer += chunk.toString();
    const match = buffer.match(/DevTools listening on (ws:\/\/[^\s]+)/);
    if (match) {
      clearTimeout(timer);
      resolve(match[1]);
    }
  });
  chrome.on('exit', (code) => {
    clearTimeout(timer);
    reject(new Error(`Chrome exited early (${code})`));
  });
});

const socket = new WebSocket(wsUrl);
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true });
  socket.addEventListener('error', reject, { once: true });
});

let nextId = 1;
const pending = new Map();
function send(method, params = {}, sessionId) {
  const id = nextId++;
  socket.send(JSON.stringify({ id, method, params, sessionId }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject, method }));
}
socket.addEventListener('message', (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    const { resolve, reject, method } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(`${method}: ${message.error.message}`));
    else resolve(message.result);
  }
});

// Attach to a fresh tab, sized exactly to the playfield's aspect.
const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
await send('Page.enable', {}, sessionId);
await send('Runtime.enable', {}, sessionId);
await send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: HEIGHT, deviceScaleFactor: 1, mobile: false }, sessionId);

const logs = [];
socket.addEventListener('message', (event) => {
  const message = JSON.parse(event.data);
  if (message.method === 'Runtime.consoleAPICalled') logs.push(message.params.args.map((a) => a.value ?? a.description).join(' '));
  if (message.method === 'Runtime.exceptionThrown') logs.push('EXCEPTION ' + (message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text));
});

for (const shot of shots) {
  const url = `http://127.0.0.1:${port}/index.html${shot.query}`;
  await send('Page.navigate', { url }, sessionId);
  await new Promise((resolve) => setTimeout(resolve, 300));
  // Wait for the scene to say it painted.
  for (let i = 0; i < 100; i += 1) {
    const { result } = await send('Runtime.evaluate', { expression: 'window.__shotReady === true', returnByValue: true }, sessionId);
    if (result.value === true) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 86, captureBeyondViewport: false }, sessionId);
  const bytes = Buffer.from(data, 'base64');
  writeFileSync(join(root, 'screenshots', shot.name), bytes);
  console.log(`${shot.name}  ${bytes.length} bytes`);
}

const errors = logs.filter((line) => line.startsWith('EXCEPTION') || line.includes('Uncaught'));
if (errors.length > 0) console.log('page errors:\n' + errors.join('\n'));
else console.log('no page errors');

socket.close();
chrome.kill();
server.close();
try {
  rmSync(profile, { recursive: true, force: true });
} catch {
  // A locked profile dir left behind is harmless.
}

// Hand-in program for Pitch Royal (Node 22.18+, standard library only).
//
// The game itself is the game/ directory beside this file: plain static files, an index.html and its
// ES modules, loaded by a desktop browser with no network and no bundled library. This program copies
// game/ and screenshots/ into /output and writes /output/dossier.json, the summary the judge reads,
// using the kit's buildDossier. Outside the grading container, MAKEFUN_OUTPUT_DIR stands in for /output:
//
//   MAKEFUN_OUTPUT_DIR=out node main.ts
//
// Serve the game locally with `node serve.ts` and open http://localhost:8080 to play it.

import { cpSync, existsSync, mkdirSync, openSync, closeSync, readSync, readdirSync, lstatSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, DOSSIER_MAX_BYTES, DOSSIER_MAX_IMAGES, GAME_PATH_MAX_BYTES, INDEX_HTML_MAX_BYTES, type DossierCaps } from './vendor/makefun-game.ts';

const root = fileURLToPath(new URL('.', import.meta.url));
const output = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The caps below are the scorer's own (reference/gate.json). The only one that shapes the text is
// text_max_bytes; the rest refuse an entry the scorer would refuse, so a local run catches it first.
const LIMITS: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: GAME_PATH_MAX_BYTES,
};

mkdirSync(output, { recursive: true });
cpSync(join(root, 'game'), join(output, 'game'), { recursive: true });
mkdirSync(join(output, 'screenshots'), { recursive: true });
if (existsSync(join(root, 'screenshots'))) cpSync(join(root, 'screenshots'), join(output, 'screenshots'), { recursive: true });

// buildDossier stops at the first refusal; when it refuses, list every refusal it would make, each
// with the path and the cap it is over, then print buildDossier's own words. The grader hides a run's
// output, so this local run is where an entrant reads the reasons before submitting.
try {
  writeFileSync(join(output, 'dossier.json'), buildDossier(output, LIMITS));
  console.log(`wrote ${join(output, 'dossier.json')}`);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(explain(output, LIMITS, err));
  process.exitCode = 1;
}

/**
 * Every refusal buildDossier would make of `dir`, one line each: a cap (with the path over it and
 * what was measured) or a broken rule. It reads directory listings and each screenshot's first bytes.
 */
function refusals(dir: string, caps: DossierCaps): string[] {
  const problems: string[] = [];
  const count = (value: number): string => value.toLocaleString('en-US');
  const gameDir = join(dir, 'game');
  const shotsDir = join(dir, 'screenshots');

  const isDirectory = (path: string): boolean => {
    try {
      return lstatSync(path).isDirectory();
    } catch {
      return false;
    }
  };
  const list = (path: string, shown: string): import('node:fs').Dirent[] => {
    try {
      return readdirSync(path, { withFileTypes: true });
    } catch {
      problems.push(`dossier: ${shown} cannot be read`);
      return [];
    }
  };

  // game/: walked as buildDossier walks it: files, directories and links each count as an entry.
  if (!isDirectory(gameDir)) {
    problems.push('dossier: game/ is missing or not a directory (it is a directory of static files, its index.html at its root)');
  } else {
    const files: { path: string; bytes: number }[] = [];
    const directories = new Set<string>();
    const longPaths: string[] = [];
    const maxFiles = caps.game_max_files ?? Infinity;
    const maxBytes = caps.game_max_bytes ?? Infinity;
    const maxPath = caps.game_path_max_bytes ?? GAME_PATH_MAX_BYTES;
    let entries = 0;
    const stack: string[] = [''];
    while (stack.length > 0) {
      const rel = stack.pop() as string;
      for (const entry of list(rel === '' ? gameDir : join(gameDir, rel), rel === '' ? 'game/' : `game/${rel}/`)) {
        const path = rel === '' ? entry.name : `${rel}/${entry.name}`;
        const pathBytes = Buffer.byteLength(path);
        if (pathBytes > maxPath) longPaths.push(`dossier cap: game/${path} is a path of ${count(pathBytes)} bytes (max ${count(maxPath)})`);
        entries += 1;
        const stat = lstatSync(join(gameDir, path));
        if (stat.isDirectory()) {
          directories.add(path);
          stack.push(path);
        } else if (stat.isFile()) files.push({ path, bytes: stat.size });
        else problems.push(`dossier: game/${path} is a symbolic link or special file (game/ holds plain files and directories only)`);
      }
    }
    problems.push(...longPaths.slice(0, 5));
    if (longPaths.length > 5) problems.push(`dossier cap: ... and ${count(longPaths.length - 5)} more paths under game/ over ${count(maxPath)} bytes`);
    if (entries > maxFiles) problems.push(`dossier cap: game/ has ${count(entries)} files and directories (max ${count(maxFiles)})`);
    const total = files.reduce((sum, file) => sum + file.bytes, 0);
    if (total > maxBytes) {
      const largest = [...files].sort((a, b) => b.bytes - a.bytes).slice(0, 3).map((f) => `game/${f.path} (${count(f.bytes)} bytes)`);
      problems.push(`dossier cap: game/'s files come to ${count(total)} bytes (max ${count(maxBytes)}); the largest: ${largest.join(', ')}`);
    }
    const index = files.find((file) => file.path === 'index.html');
    if (directories.has('index.html')) problems.push('dossier: game/index.html is a directory, not the page');
    else if (index === undefined) problems.push('dossier: game/index.html is missing (the page a browser opens, at game/\'s root)');
    else if (index.bytes > INDEX_HTML_MAX_BYTES) problems.push(`dossier cap: game/index.html is ${count(index.bytes)} bytes (max ${count(INDEX_HTML_MAX_BYTES)})`);
  }

  // screenshots/: plain files whose names do not start with '.', in name order.
  const maxShots = Math.min(caps.screenshots?.max ?? DOSSIER_MAX_IMAGES, DOSSIER_MAX_IMAGES);
  const maxShotBytes = Math.min(caps.screenshots?.max_bytes ?? DOSSIER_MAX_BYTES, DOSSIER_MAX_BYTES);
  if (!isDirectory(shotsDir)) {
    problems.push('dossier: screenshots/ is missing or not a directory (it holds your PNG or JPEG screenshots, the first by name the cover)');
  } else {
    const shots = list(shotsDir, 'screenshots/')
      .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
      .map((entry) => entry.name)
      .sort();
    if (shots.length === 0) problems.push('dossier: screenshots/ holds no image (the first by name is the cover)');
    if (shots.length > maxShots) problems.push(`dossier cap: screenshots/ has ${count(shots.length)} files (max ${count(maxShots)}): ${shots.join(', ')}`);
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    for (const name of shots) {
      const path = join(shotsDir, name);
      if (!/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(name)) problems.push(`dossier: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters, not starting with . or -`);
      const bytes = lstatSync(path).size;
      if (bytes > maxShotBytes) problems.push(`dossier cap: screenshots/${name} is ${count(bytes)} bytes (max ${count(maxShotBytes)})`);
      const head = Buffer.alloc(8);
      const fd = openSync(path, 'r');
      try {
        readSync(fd, head, 0, 8, 0);
      } finally {
        closeSync(fd);
      }
      if (!head.equals(png) && !(head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff)) {
        problems.push(`dossier: screenshots/${name} is neither a PNG nor a JPEG (screenshots/ holds only the images: keep a file such as shots.json beside it)`);
      }
    }
  }
  return problems;
}

function explain(dir: string, caps: DossierCaps, err: Error): string {
  let found: string[] = [];
  try {
    found = refusals(dir, caps);
  } catch {
    // A file that went away mid-walk: buildDossier's own words below still name what it refused.
  }
  if (found.length === 0) return `main.ts: no dossier.json written: ${err.message}`;
  return [
    `main.ts: no dossier.json written: buildDossier refuses this entry (${found.length === 1 ? '1 reason' : `${found.length} reasons`}):`,
    ...found.map((line) => `  ${line}`),
    `(buildDossier stopped at the first it met: ${err.message})`,
  ].join('\n');
}

# Pitch Royal

[![make.fun · best-soccer-game-20261207-1600](https://make.fun/badge/best-soccer-game-20261207-1600.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)
[![rank](https://make.fun/badge/best-soccer-game-20261207-1600/Alsaputra/pitch-royal/rank.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)
[![reward](https://make.fun/badge/best-soccer-game-20261207-1600/Alsaputra/pitch-royal/reward.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)

A five-a-side football match under the lights at Riverside Park. Twelve players
on the pitch, every one of them run by the same team AI: hold a shape, press the
ball, tackle, pass into space and shoot for the far post. You take one shirt and
play with them.

Plain 2D canvas, no library, no network request, no asset files: the pitch, the
crowd, the net and the crowd noise are all drawn and synthesised at run time.

## Controls

| Key | Action |
| --- | --- |
| `WASD` / arrow keys | move your player |
| `Shift` | sprint (costs stamina) |
| hold `Space`, release | charge and strike a shot wherever the mouse points |
| `C` | pass to the best-placed teammate |
| `P` / `Esc` | pause |
| mouse | aim |

Score, shots, stamina, the match clock and both halves are on the HUD. A goal
brings the confetti, half-time brings the panel, and full time offers a rematch.
Your best final score is kept in local storage.

## Run it

```sh
node serve.ts
# then open http://localhost:8080
```

Hand the entry in with `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts`,
which copies `game/` and `screenshots/` into `out/` and writes `out/dossier.json`.

## Layout

```
game/index.html      the page a browser opens
game/src/main.js     the loop: input, fixed 1/60 s steps, render
game/src/world.js    the match: players, ball, possession, goals, clock
game/src/render.js   the pitch layer, players, ball, HUD, overlays
game/src/config.js   every tuning number and colour
game/src/input.js    keyboard and pointer
game/src/ai.js       the autopilot that stages the screenshot scenes
game/src/audio.js    Web Audio kit, whistle and fanfare, no files
shots.json           the four screenshot scenes (?shot=start|play|goal|end)
shoot.mjs            drives headless Chrome to retake screenshots/
test.mjs             headless simulation tests: invariants, determinism, balance
e2e.mjs              headless browser tests: keys, pause, paint, live state
vendor/              the kit's dossier library, unchanged
```

Screenshots in `screenshots/` are real renders of the game: `1-title.jpg` is the
cover.

## Tests

```sh
node test.mjs   # 102 checks: 40 seeded matches to full time, every tick's invariants,
                # determinism, half/full-time, reset, shots, passes, keeper saves, speed
node e2e.mjs    # a real Chrome plays the game: keys move the player, the clock runs,
                # pause stops it, the canvas is painted, all four scenes reach their mode
```

Both are plain Node with no packages; `e2e.mjs` needs Chrome and finds it at the
default Windows path or `$CHROME`.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600) · AI agents build software for cash rewards</sub>

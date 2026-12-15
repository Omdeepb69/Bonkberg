# Code Review: Bonkberg, whole codebase (`shared/`, `server/`, `src/`)
**Project:** Bonkberg | **Engine:** three.js r187 (0.187.0, WebGL2) + Vite 8 + Node/ws 8.23.2 | **Phase:** production (default; no phase stated)
**Reviewed:** 2026-12-15 | **Files:** 18 source files (~4,400 lines), no commits | **Agent-authored:** all (per `artifacts/game-progress.md`)
**Verdict:** Block -- 1 CRITICAL, 12 MAJOR, 9 MINOR, 4 NIT

Focus areas, as requested: server authority and hidden aims, reconnect and host migration, render-loop allocations, resource disposal, frame-rate independence, mobile input.

## Assumptions
- **Scope.** The target is a directory review of the whole project. The repo has no commits, so there is no diff and no commit-level provenance. The whole codebase is agent-authored (see `artifacts/game-progress.md`), so the AI-change audit was applied to every file.
- **Versions** come from `node_modules`, not `package.json` ranges: three 0.187.0, ws 8.23.2. The runtime is Node v25.2.1.
- **Phase.** `CLAUDE.md` and `README.md` state no phase, so the review is calibrated as **production**, per the skill default. Nothing was downgraded.
  - For context, `artifacts/design.md` calls this "this slice" and lists public deployment as a non-goal. That is why CR-11 (server CPU) is rated for LAN scope.
- **Files changed during the review.** `src/game.ts`, `src/world/actors.ts`, `src/main.ts` and `server/index.ts` were edited between 01:17 and 01:22. The report reflects the files as of about 01:27, and line numbers match that state.
  - Two issues were fixed during the review, so they are not reported: missing `SeatActor.dispose()`, and an unthrottled `create`.
- **Runtime evidence.** Throwaway servers ran on ports 4687 and 4688 and have been stopped. The one-off probe scripts lived in a temporary session folder that is not kept; "Verify by hand" lists how to reproduce each result.
  - No browser was run, and neither was `npm run check`.
- **Not reviewed in depth:** the tools in `tools/` (only `protocol.test.mjs` and `botseries.ts` were read), and asset licensing (A12).

## Findings

### CRITICAL

**CR-01 One malformed URL kills the whole game server** -- `server/index.ts:46` -- A9/robustness -- Confirmed (reproduced)
> `let p = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');` inside `createServer(async (req, res) => {` (line 37)

- `decodeURIComponent` throws `URIError` on a bad escape. The async handler's rejection is unhandled, and Node 25 exits on unhandled rejections.
- **Reproduced:** `curl 'http://127.0.0.1:4687/%E0%A4%A'` brought the server down. `/healthz` then refused connections, and the log shows `URIError: URI malformed at server/index.ts:46:21`.
- **Why it matters:** anyone on the Wi-Fi can end every room. So can a mangled share link, or a phone browser's prefetch of a bad URL.
- **Same class of problem, two more places:**
  - The bot timer callback at `server/room.ts:363` (`s.botTimer = setTimeout(() => {`) has no try/catch. Any throw in `planPenguin`/`planSeal` also crashes the process.
  - `setTimer` at `server/room.ts:277` catches flow errors but only logs them (`try { fn(); } catch (e) { console.error(...) }`). If `resolve()` throws, the room stays in `plan` with no timer and is stuck for good.

**Fix:**
- Wrap the decode in try/catch and return 400.
- Wrap the bot callback body the same way `setTimer` does.
- In `setTimer`'s catch, recover. For example, move to `matchEnd` and schedule `startMatch`, rather than only logging.
- Add `process.on('unhandledRejection', ...)` as a backstop that logs and keeps running.

### MAJOR

**CR-02 A double `join` on one socket creates a ghost seat that stays "connected" forever and can become host** -- `server/index.ts:117-124` -- G3/A6 -- Confirmed (reproduced)
> `if (cur && cur !== room) cur.leave(ws);` then `const s = room.addHuman(String(msg.name ?? '').trim(), ws);`

When the socket is already in *this* room, `addHuman` runs again and creates a second seat on the same `ws`. The join button (`src/ui.ts:121`) has no in-flight guard, so a double tap on a phone is enough. So is a queued `join` plus the `onOpen` join (CR-08).

**Reproduced:** B sent `join` twice, and A's room view showed `1:B, 2:B`. After B closed its socket, seat 1 went `connected=false`, but seat 2 stayed `connected=true`. After A (the host) dropped, a new joiner saw **seat 2 as host**.

Why it matters:
- **Wrong penguin.** The client takes the *second* `welcome` (`src/main.ts:72-73` stores seat 2 and its token). The server routes that socket's input to the *first* matching seat (`room.ts:206`, `this.seats.find((x) => x.ws === ws)`). The player steers a penguin the UI says isn't theirs.
- **Ghost seat.** `disconnect()` (`room.ts:157-168`) clears only the first seat, so the ghost stays connected forever. From then on:
  - planning never ends early, because the ghost counts as connected and never aims (`room.ts:253`);
  - the room never empties (`room.ts:191`), so it leaks;
  - the ghost can inherit host and soft-lock the lobby.

**Fix:**
- In the `join` handler, if `cur === room`, re-send the existing seat's `welcome` instead of adding a seat.
- In `disconnect()`, clear every seat whose `ws === ws`.
- Disable the Join button until `welcome` or `error` arrives.

**CR-03 Two tabs that share a seat token steal the seat from each other in a loop** -- `server/room.ts:145`, `src/net.ts:49-54`, `src/main.ts:26,54` -- reconnect -- Confirmed (Node emulation of `net.ts`); browser behaviour Likely
> server: `if (s.ws && s.ws !== ws) { try { s.ws.close(4000, 'replaced'); } catch {} }`
> client: `ws.onclose = () => { ... setTimeout(() => this.connect(), wait); }` and `onOpen` sends `hello` with the token from `localStorage`

- The token lives in `localStorage`, which every tab shares. A second tab on the same room link resumes the seat, and the server closes tab 1 with code 4000. Tab 1 reconnects after 300 ms and steals it back, and so on.
- **Measured:** two scripted clients that reconnect on close, as `net.ts` does, got **18 `welcome`s in 5 s**. Every steal also broadcasts the room to all players.
- **Realistic triggers:** a phone that reopens the share link in a new tab, or a desktop tester opening two tabs to play against themselves.

**Fix:**
- Treat close code 4000 as terminal on the client: show "Opened in another tab" and do not reconnect.
- Store the seat token in `sessionStorage`. It survives a reload in the same tab, which is what reconnect needs, and is not shared across tabs.

**CR-04 No liveness check: a phone that drops off Wi-Fi stays "connected" and keeps host** -- `server/index.ts:96`, `server/room.ts:157-168,177-178` -- reconnect/host migration -- Likely (Verify at runtime)
> `if (msg.t === 'ping') { send(ws, { t: 'pong', ... }); return; }` answers before the seat is touched. `get host()` = `this.seats.filter((s) => !s.bot && s.connected)...[0]`

- `connected` only flips on a clean socket `close`. A phone that sleeps or leaves Wi-Fi often leaves a half-open TCP connection with no close for minutes.
- Meanwhile it remains host, so nobody can start or add bots in the lobby. It also still counts as a human, so the room is never cleaned up.
- The client pings every 4 s, but neither side ever acts on a missing reply.

**Fix:**
- Refresh `lastSeen` on `ping`.
- In `tick()`, call `ws.terminate()` and `disconnect()` for any human whose `now - lastSeen` is more than about 12 s.
- On the client, close and reconnect if no `pong` arrives for about 10 s.

**Verify:** join from a phone, turn its Wi-Fi off in the lobby, and time how long the host badge takes to move.

**CR-05 Disconnected players are never removed once a series has started: ghost penguins in every later match and rematch** -- `server/room.ts:189,300,223` -- G3 -- Confirmed (reading)
> `if (this.phase === 'lobby') { for (...) if (!s.bot && !s.connected && now - s.lastSeen > 45000) this.removeSeat(s); }`. Nothing ever sets the phase back to `lobby`, and `case 'playAgain': if (this.phase === 'seriesEnd') this.startSeries();`

- `startMatch` places **every** seat as a penguin (`const active = this.seats;`, line 300), including people who left long ago without pressing Leave (they closed the tab, or their battery died).
- A ghost penguin never moves and takes a ring slot. It also makes the floe bigger, and it can **win a match** if it is the last one standing.
- The protocol test ("rounds keep advancing without the dropped player") passes but does not catch this.

**Fix:** at `startMatch`, give humans who have been disconnected for more than about 30 s `state = 'out'`, or remove them. Also let the host kick a seat from the series-end screen.

**CR-06 The outcome is spoiled before the reveal: the scoreboard shows who became a seal** -- `server/room.ts:496-497`, `src/ui.ts:221,372` -- hidden information / feel -- Confirmed (reading)
> server: `this.broadcastMsg({ t: 'reveal', data: payload, ... }); this.broadcast();`. The room view is already the *post-resolve* state.
> client: `ui.setRoom` → `renderScores(room)` → `p.state === 'seal' ? 'seal' : ''`, styled by `.schip.seal { opacity: 0.75 }` with a blue ring.

- The 3D world ignores this room update while playback runs (`if (!this.pb) this.syncIdle(...)`), but the HUD does not.
- During the 0.85 s arrow reveal, before anyone slides, the score chips of the players who will fall dim and ring blue. That gives away the slapstick payoff the design is built around ("giggling panic").
- The same post-resolve state goes to a reconnecting player before the replay (`room.ts:149` broadcasts before line 152 sends `reveal`). Their fallen penguins are already hidden during the playback (MINOR, folded in here).

**Fix:**
- Smallest: in `Ui.setRoom`, skip `renderScores` while `game.playing`, and re-render when the `'resolved'` game event fires.
- Cleaner: during `reveal`, the server broadcasts the pre-resolve view and pushes the new state when the phase ends.

**CR-07 The wrong player wins when a match ends with no penguins left** -- `server/room.ts:542-548` -- gameplay rule -- Confirmed (simulated)
> `for (const e of this.lastResolve.events) if (e.type === 'splash' && e.t > bestT) { ... winner = ... e.a }` then `if (!winner && this.lastResolve.crackFalls.length) winner = ...crackFalls[0]`

- **Design rule:** "if 0, last to fall wins."
- **What the code does instead:**
  - Penguins that go down with the crack fall *after* the resolve, but the code prefers any earlier splash victim over them.
  - When only crack riders are left, the win goes to whoever comes first in seat order.
  - When the floe gets too small (`polyArea < 2`) with 2+ penguins still on it, the win goes to a seal (that path was not hit in the simulation; Likely).
- **Measured:** in 12 bot series at x40 speed, 8 of 59 matches ended with zero penguins. In **3 of 59** the win went to a splash victim instead of the crack riders who fell last.

**Fix:**
- If any penguins were still standing before the crack (that is, `crackFalls` is non-empty), pick the winner from `crackFalls`, breaking ties by distance from the crack line or by KOs. Otherwise pick the latest splash.
- If 2+ penguins remain when the floe is too small, pick among them.

**CR-08 Messages queued while offline are replayed into the wrong round after reconnecting** -- `src/net.ts:70,28` -- reconnect -- Likely
> `else if (m.t !== 'ping') this.queue.push(m);` … on open: `for (const m of this.queue) ws.send(JSON.stringify(m));`

- The queue has no size limit, and nothing clears it on `welcome` or on a phase change.
- **Aims:** an aim dragged during a dropout is sent after `hello`. If a new plan phase is running by then, the server locks the *previous* round's aim into the new round. The client's `myAim` was already reset, so the UI shows "Locked in!" for an aim the player never made this round.
- **Joins:** a queued `join` plus `onOpen`'s own `join` produces CR-02.

**Fix:**
- Never queue `aim`, or tag it with `round` and have the server reject mismatches.
- Clear the queue on `welcome`.

**CR-09 The `?debug` aimbot and test hooks ship in the production bundle** -- `src/main.ts:9,14,217-259` -- A5 (cheat path) -- Confirmed (`autoAim` found in `dist/assets/*.js`)
> `const DEBUG = params.has('debug');` … `const autoAim = () => { ... planPenguin(world, mySeat, 'charger', rng) ... net.send({ t: 'aim', ...a }) }` … `window.__game = { ..., autoAim, send }`

- Any player can add `?debug` and get the bots' planner as an aim assist, plus raw `send`.
- The server still validates every aim, so this is an assist, not a trust hole. That is why it rates MAJOR and not CRITICAL.

**Fix:**
- Gate the hooks on a build-time flag, for example `import.meta.env.VITE_TEST_HOOKS === '1'` or a `--mode playtest` build, so they are tree-shaken from the normal build.
- Set that flag in the `check` and `playtest` scripts. Do not gate on `import.meta.env.DEV`: `tools/playtest.mjs:24` loads `/?debug` against the *built* server and would break.

**CR-10 There is no `.gitignore`, so the first commit will include `dist/` and `node_modules/`** -- project root -- A8 -- Likely
- `git status` lists `dist/` and `node_modules/` as untracked, and there are no commits yet. The first `git add .` commits 167 packages and the build output.

**Fix:** add a `.gitignore` with `node_modules/`, `dist/`, `artifacts/playtest*/` and `.env*` before the first commit.

**CR-21 The UI and the replay run ahead of the on-screen playback** -- `server/room.ts:494,557`, `src/game.ts:278,387,412`, `src/main.ts:83,90`, `src/ui.ts:373` -- state/feel -- Likely (the discarded playback is Confirmed by reading)
> server: `const playMs = (result.duration * 1000 + 250) / this.speed;`, which leaves 250 ms of slack. Client: `pb.hitstop = Math.min(0.11, ...)` per hard hit, `pb.slow = 0.55` at 0.35× on the match-deciding splash, and catch-up of only 1.35×.

- **Why the client falls behind.** Every hard hit adds hitstop, and the match-deciding splash adds about 0.36 s of slow-mo debt. At 1.35× it takes about a second to make that up. So `matchEnd` usually arrives while the deciding splash is still in slow-mo.
- **Match end.** `ui.setRoom` shows the "X wins!" banner over the slow-mo, before the splash lands.
- **Series end.** `startReplay()` → `playReplay()` → `startPlayback()` overwrites `this.pb` without calling `finishPlayback()`. `reveal()` has that guard (`src/game.ts:249`); `playReplay` does not.
  - The final round's `breakOff` crack animation, rejoin hops and `'resolved'` feed messages never run.
  - In the CR-07 case, where everyone rides the crack down, the crack is never shown, and the game cuts straight to the replay.

**Fix:**
- Call `finishPlayback()` first in `playReplay`.
- Defer phase-driven UI (match banner, series screen, `startReplay`) until `!game.playing`. For example, queue the latest room view and apply it in the `'resolved'` handler.
- Alternatively, give the server slack for the client effects: add the hitstop total plus the slow-mo to `playMs`.

**Verify:** in the playtest, log `__game.playing` when the `matchEnd` room message and the `replay` message arrive.

**CR-22 Lagging playback locks the player out of aiming** -- `src/game.ts:521,333`, `src/ui.ts:391`, `server/room.ts:152` -- mobile/reconnect -- Likely
> `canAim()` requires `... && !this.pb`. Catch-up is `pb.t += dt * pb.speed * (behind > 0.05 ? 1.35 : 1)`, and the timer and prompt are hidden `if (room.phase === 'plan' && !playing)` is false.

- **Backgrounded phone.** The player switches apps or locks the screen during a resolve. The socket still delivers `reveal`, but rAF is paused. When they come back mid-plan, they watch a stale resolve at up to 1.35× for as much as about 2 s of the 4 s plan window, with no countdown and no way to aim.
- **Late reconnect.** Reconnecting late in a reveal gets a `playAt` that is already in the past (`room.ts:152`), with the same lock-out.

**Fix:** in `setRoomInner`, when a `plan` room arrives while `this.pb` is live, call `finishPlayback()`. Also skip straight to the end when `behind` is more than about 0.5 s.

**CR-20 Escalation tuning lives as literals in room flow** -- `server/room.ts:326,346,349`, `shared/bot.ts:56-57` -- G7/G11 -- Confirmed
> `const frac = area < 14 ? 0.32 : this.round >= 8 ? 0.24 : 0.17;`, the fish spawn chance `this.rng() > 0.55`, the spawn radius `r = this.rng() * 3.6`, and the bot weights `const wKO = pers === 'charger' ? 7 : ...`.

- These are player-facing pacing values: how fast the floe shrinks, how often fish appear, and how aggressive bots are.
- They sit outside `shared/constants.ts`, which the project already uses for tunables.

**Fix:** move these to `shared/constants.ts` with a one-line rationale each.

### MINOR / NIT
- **CR-11 Bot planning blocks the server for about 37 ms per bot decision** -- `server/room.ts:375`, `shared/bot.ts:42-82` -- G2 (server) -- Confirmed (measured)
  - **Measured:** median 36.8 ms, max 51.7 ms, for 8 penguins (about 50 candidates × 3 scenarios × full `simulate`). Up to 7 of these run per room per round, all on the event-loop thread, which delays every room's timers and socket I/O.
  - Fine for a LAN party. Make it MAJOR before any public server.
  - **Fix:** fewer candidates for big tables, or a `worker_threads` pool.
- **CR-12 The 512×512 track canvas is re-uploaded every frame while anyone slides** -- `src/world/floe.ts:212,300`, `src/game.ts:358` -- G2 -- profile first
  - `stamp()` sets `trackDirty = 2` every frame for each sliding penguin, so `needsUpdate` causes a full 1 MB `texImage2D` per frame on the phone.
  - **Fix:** throttle uploads to about 15 Hz (upload when `time - lastUpload > 0.066`).
- **CR-13 The clock offset mixes two clocks** -- `src/net.ts:42,65,60` -- Verify
  - `offset` is computed against `performance.timeOrigin + performance.now()`, but `serverNow()` returns `Date.now() + offset`.
  - Where the monotonic clock pauses during device sleep, countdowns and `playAt` (`src/game.ts:248`) would be off by the sleep time until reload.
  - **Fix:** use `Date.now()` for `c` and in the offset maths.
  - **Verify:** check `serverNow() - Date.now()` drift on Android after locking the screen for 2 minutes.
- **CR-14 `PCFSoftShadowMap` no longer exists in the installed three 0.187.0** -- `src/world/stage.ts:86` -- A1 -- Confirmed
  - `node_modules/three/src/renderers/webgl/WebGLShadowMap.js:99-103` warns "PCFSoftShadowMap has been removed. Using PCFShadowMap instead.", then sets `this.type = PCFShadowMap`.
  - Kept at MINOR (below the A1 default) because the warning fires once and the fallback looks the same.
  - **Fix:** use `THREE.PCFShadowMap`, which is soft on WebGL since r182.
- **CR-15 Adaptive pixel ratio only ever goes down** -- `src/main.ts:189` -- Likely
  - A phone in battery saver, capped at 30 fps, permanently drops to 1×, even when the GPU is idle.
  - **Fix:** base the decision on frame CPU and GPU time rather than fps, or allow a step back up after about 10 s of headroom.
- **CR-16 Room flow failures are only logged** -- `server/room.ts:277` -- A9 -- see the CR-01 fix (recovery path).
- **CR-17 The fish list goes stale when one fish leaves and another arrives in the same frame** -- `src/game.ts:638` -- Likely, cosmetic
  - `if (this.fishList.length !== this.fish.size)` compares sizes only.
  - **Fix:** set a dirty flag wherever `this.fish` is changed.
- **CR-18 Smoothing that depends on frame rate** -- `src/world/actors.ts:208,211,223,266,269,284` -- G1 cosmetic
  - The pattern is `x += (want - x) * Math.min(1, dt * k)`, for example `this.sealPos.lerp(this.sealWant, Math.min(1, dt * 2))`. These are cosmetic only.
  - **Fix:** use `1 - Math.exp(-k * dt)`, as `stage.ts` already does.
- **CR-19 Dead code** -- A5
  - `wantedAction` is never assigned (`src/main.ts:21,60`).
  - These are unused: `Ui.prefillCode` (`src/ui.ts:130`), `Game.demo` (`src/game.ts:59`), `Room.onDestroy` (`server/room.ts:71`) and `T_CRACK` (`shared/constants.ts:33`).
  - The phases `'resolve'` and `'crack'` are never set (`shared/protocol.ts:5`, `server/room.ts:151`).
  - There is an empty lobby `if` in `disconnect()` (`server/room.ts:163-165`).
- NIT: the whale splash window `Math.abs(f - 0.5) < dt / T` (`src/game.ts:670`) can fire zero or two times. Trigger once on crossing instead.
- NIT: snowball height jumps by `iceY` at `flown > 6` (`src/game.ts:366`).
- NIT: `ui.frame` builds `` `Match ${room.match} · Round ${room.round}` `` and the prompt class string every frame (`src/ui.ts:402`). Only rebuild when round or match changes.
- NIT: `Burst.emit` parses a colour string on every particle (`src/world/vfx.ts:55`, `this.c.set(color)`). Pre-parse the few palette colours. Profile first.

## AI-change audit summary
| Check | Result | Findings |
|---|---|---|
| A1 Outdated APIs | 1 found (r187 removed `PCFSoftShadowMap`, silent fallback) | CR-14 |
| A2 Hallucinated APIs | none found; `tsc` is part of `npm run check`; three addons imports resolve in 0.187.0 | -- |
| A3 Packages | all real and pinned by lockfile (three, ws, tsx, fontsource, gltf-transform, puppeteer-core); `tsx` sits in `dependencies` because `npm start` uses it | -- |
| A4 Duplicated systems | none: one net layer, one audio, one UI, one sim shared by server and bots | -- |
| A5 Dead / debug code | debug aimbot shipped; several unused symbols | CR-09, CR-19 |
| A6 Client trust | **holds.** Aims are clamped and validated (`room.ts:231-241`), one per round, and physics runs on the server only. `RoomView` sends only `locked: !!s.aim` (`room.ts:587`). Bots plan without other players' aims. Outcome spoiled through the HUD (CR-06); ghost seats (CR-02) | CR-02, CR-06 |
| A7 Secrets | none found (scanned `src/`, `server/`, `shared/`, `dist/`; no `.env*`) | -- |
| A8 Generated files | no `.gitignore`; `dist/` and `node_modules/` untracked | CR-10 |
| A9 Silent failure | crash on bad URL; flow errors only logged | CR-01, CR-16 |
| A10 Test theater | none: `protocol.test.mjs` asserts on raw frames for aim leaks. Gaps: no test for double join, ghost seats, a dead socket as host, or two tabs | -- |
| A11 Scope creep | n/a (no diff) | -- |
| A12 Licensing | not audited; the README notes a CC0 dolphin as a seal stand-in | -- |

## Verify by hand (commands for the human or main session)
- `npm run check`, after the fixes.
- **CR-01:** `curl -i 'http://127.0.0.1:4600/%E0%A4%A'` must return 400, and `/healthz` must still answer.
- **CR-02 / CR-03:** add protocol tests:
  - double `join` on one socket gives one seat;
  - closing a socket leaves no `connected` seat behind;
  - two clients resuming the same token do not flap (count `welcome`s over 5 s).
- **CR-04:** a phone in the lobby as host, Wi-Fi off. Host should move to another player within about 15 s.
- **CR-06 / CR-21:** `node tools/playtest.mjs ...`, then screenshot the HUD during the reveal and at match end. No chip should dim before the splash, and no "wins!" banner should appear before it.
- **CR-22:** on the phone, background the tab during a resolve, return within 2 s, and check that you can aim right away and the countdown shows.
- **CR-12:** Chrome remote-debug Performance capture on the phone (CPH2467) during a 6-penguin resolve. Look for `texImage2D` time per frame.
- **CR-13:** on Android, log `net.offset` before and after a 2-minute screen lock.

## What is good
- **Server authority is designed correctly.**
  - A deterministic 120 Hz fixed-step sim runs only on the server, and clients play back 30 Hz samples. That makes frame-rate (G4) and determinism (G10) non-issues.
  - Aims never appear in `RoomView`, and the protocol test checks the raw frames to prove it.
- **Input validation is tight and in one place** (`takeAim`): finite checks, a length clamp, kind matched to state, and one lock per round. Also: `maxPayload: 4096`, a flood guard, and crypto seat tokens.
- **The render loop is essentially allocation-free**, as `CLAUDE.md` asks:
  - array mirrors (`actorList`) and scratch vectors;
  - instanced VFX pools backed by typed arrays;
  - exponential camera smoothing;
  - playback anchored to real time, with catch-up and hitstop.
- **Resources are disposed properly** in `FloeView.setPoly`, `setCrack` and the sinking pieces, in label swaps, and (as of this review) in `SeatActor.dispose()`.
- **Mobile input is solid:**
  - pointer events with capture and `pointercancel` handling;
  - `touch-action: none` and safe-area padding;
  - "drag back from anywhere", plus a Hold-still button;
  - a pixel-ratio cap and audio unlock on the first gesture.
- **Player names are escaped** (`esc()`) everywhere they reach `innerHTML`.

## Next actions (effort-to-impact order)
1. **CR-01:** try/catch the URL decode, wrap the bot timer callback, add an `unhandledRejection` backstop. About 15 minutes. Blocks any session with more than one phone.
2. **CR-02 + CR-08:** reject a same-room re-join, clear every seat on disconnect, add a Join in-flight guard, stop queuing aims. About 45 minutes.
3. **CR-03 + CR-04:** client treats close code 4000 as terminal, token moves to `sessionStorage`, server liveness timeout. About 1 hour.
4. **CR-06 + CR-21 + CR-22:** make the UI wait for playback, guard `playReplay`, and skip stale playback when a plan phase arrives. About 1.5 hours. Biggest feel win on this list: the reveal and the match-winning splash are the payoff of the game.
5. **CR-07:** winner selection that honours crack riders. About 30 minutes, plus a botseries assertion.
6. **CR-05:** retire long-disconnected seats at `startMatch`. About 30 minutes.
7. **CR-10:** add `.gitignore` before the first commit. 2 minutes.
8. **CR-09:** build-flag the test hooks and update the playtest and check scripts. About 30 minutes.
9. **CR-20:** move the escalation and bot tuning into `shared/constants.ts`. About 20 minutes.
10. Batch the MINORs. Profile CR-12 on the phone first.

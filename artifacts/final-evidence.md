# Bonkberg — evidence (2026-12-15)

## What ran
- `npm run check`: typecheck, Vite build, bot-only series (6 bots, 5 matches), protocol tests — all pass (17/17 protocol checks: aims hidden before reveal incl. raw WS frame scan, re-aim ignored, seat-token reconnect, wrong token refused, host migration, rounds continue without a dropped player, empty room cleanup).
- web-game-qa: smoke + devices suites 26/26 (iPhone/Android portrait+landscape, Chromebook, rotation mid-session, lobby→bots→plan→aim→reveal→next round, no page errors).
- Headless-Chrome playtests with real pointer drags (`tools/playtest.mjs`), full best-of-5 series: phone 390×844 (6 and 8 players), tablet 820×1180, desktop 1280×720, landscape 844×390, small 360×640. Zero console/page errors.
- Motion capture of reveal → launch → collisions → splash → crack (`screens/motion-resolve.png`).

## Decision-gap metric (my lock-in → my next decision)
- Final browser playtest (6 players, phone 390×844, full series + rematch): n 69, median 3.07 s, p95 4.50 s, max 4.91 s, including match-end banners. Under the 6 s target.
- Server log, bot-only series: median 3.2 s, p95 4.4 s, max 5.7 s.
- Analytic worst case, not seen in tests: lock in instantly while a slow human uses the full 4 s, then a long chain → (4 − t_lock) + 0.85 + up to 2.8 s ≈ 7.5 s. Planning ends as soon as everyone has locked, so this only happens when someone stalls.

## Match length (tuned after review)
- Before: 3–11 rounds (≈ 20–45 s); 2-player matches sometimes ended in round 1.
- Changes: full-power slide ≈ 4 m (LAUNCH_SPEED 5.8, ICE_DECEL 4.0), RESTITUTION 0.9, floe 4.9 + 0.18·n m, the floe shrinks 9 % per round until round 13.
- Bot sims: 2p 11–14, 4p 8–16, 6p 11–16, 8p 13–20 rounds. Browser playtest (6p): 46, 56, 57, 68, 70 s per match with instant-locking bots. Humans aiming for 2–4 s push this toward 1–2 min.

## Code review (game-code-review, docs/reviews/code-review-2026-12-15-bonkberg-full.md) — fixed
- CR-01: bad URL crashed the server → 400; bot/flow errors are caught and the room recovers. Protocol test added.
- CR-02: double Join made a ghost seat → the same seat gets a new welcome. Protocol test added.
- CR-03: tabs fought over one seat → the token is per tab (sessionStorage); "replaced" is terminal.
- CR-04: half-open sockets → server cuts sockets that go quiet for 15 s; the client reconnects when pongs stop.
- CR-05: ghost penguins → players gone for 30 s sit out the next match and are dropped at rematch.
- CR-06 / CR-21: the HUD spoiled outcomes and showed the win banner mid-slow-mo → the HUD shows the pre-resolve state until playback ends. Verified: the banner appears only after playback (`screens/match-win-banner.png`).
- CR-07: wrong winner when nobody was left → the crack riders (who fell last) win; if several remain on a tiny floe, most bonks wins.
- CR-08: stale queued aims → aims are never queued; only the latest join/create is.
- CR-09: aim-assist in production → test hooks are compiled out of `dist/` (grep for `autoAim`/`__game` in the bundle: 0 hits).
- CR-10: `.gitignore` added. CR-20: tunables moved to `shared/constants.ts`. CR-22: a lagging playback rushes or skips when the next plan starts.
- Also: falls are no longer cut off at playback end; actor GPU resources are disposed; room creation is rate-limited (3 s per socket, 500 rooms max).
- Not fixed (minor): bot planning costs ~37 ms of server CPU per bot decision with 8 penguins (fine on a LAN).

## Other verified behaviour
- Instant rematch: Play again → plan, round 1, wins reset, all penguins on ice, aim enabled (playtest `playAgain.ok`).
- Invite on plain HTTP over the LAN IP (`isSecureContext === false`): the copy fallback works, toast "Link copied — paste it to your friends" (`screens/invite-plain-http.png`).

## Renderer / perf (headless, SwiftShader — CPU-rendered, so fps is not meaningful)
- Draw calls: median 50–62, peak 92 (8 players + VFX). Triangles peak ~24k. JS heap 9–20 MB, stable.
- CPU (update + render submit) median 1.9–2.8 ms/frame on this desktop CPU.
- Pixel ratio capped at 2, auto-drops in 0.5 steps to 1 if < 45 fps for 2 s.
- Residual: 2–3 first-use shader compiles early in match 1 (150–300 ms in SwiftShader; expected much shorter on a phone GPU) despite boot warm-up.
- Pixel metrics (scorecard evidence): entropy 5.5–5.7 bits, dominant colour ≤ 0.11, contrast p95–p5 ≈ 145; edge density 0.025–0.093.

## Visual scorecard (mobile active play, honest)
| Category | Score | Evidence |
| --- | --- | --- |
| Art direction | 2 | ice/snow/sea palette drives world, VFX and UI (snow-block panels, ice-edge shadows) |
| Hero | 2 | CC0 round bird repainted as a penguin, per-player flippers/cap, belly-slide pose, squash/spin, fat when heavy |
| Obstacles/threats | 1.5 | crack telegraph is clear; seals are a stand-in (no CC0 seal) |
| Rewards | 2 | flopping fish, sparkle + gulp, visible heavier penguin |
| World | 2 | thick bevelled floe, foam collar, slide tracks, drifting ice chunks, sinking broken pieces, background icebergs/islet/whale |
| Materials | 1.5–2 | procedural snow texture, ice gradient walls, toon sea shader |
| Lighting | 2 | hemi + warm sun, soft shadows, neutral tone mapping |
| VFX/motion | 2 | splash crown + droplets + rings, impact stars, snow puffs, ice shards; wind-up → hitstop → slow-mo on deciding splash |
| UI/HUD | 2 | world-derived look, compact score pips, big timer, contextual prompts, callouts |
| Perf evidence | 2 | counts above; real-device fps NOT measured |
Average ≈ 1.9 — not "premium" yet; the seal is the biggest gap.

## Not verified
- Real phone: touch feel, frame rate on a real GPU, audio by ear, vibration, the native share sheet.
- Two real humans on two devices at once (protocol tests use raw sockets; browser tests use one human + bots).
- Whether your LAN or firewall lets the phone reach this machine.

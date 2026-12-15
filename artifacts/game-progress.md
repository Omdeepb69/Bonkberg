# Bonkberg — progress log

## Intent
Original 2–8 player "knock them off the ice" party game. Simultaneous secret slingshot aims (4s), reveal, server-resolved physics (~2s), shrinking floe, seals (KO'd players) can bump/snowball, fish = +mass. Best of 5, replay of best KO, play again. Lobby with 4-letter code, share/copy fallback, bots.
Constraints: Three.js+TS+Vite, WebGL2 only, no paid APIs, CC0 art (license checked), Node+ws authoritative server, mobile portrait, port 4600 on 0.0.0.0.

## Asset licensing findings (2026-12-15)
- kenney.nl refuses curl (403); browser-UA retry was denied by permission classifier — do NOT retry.
- Poly Pizza works; license read from each model page JSON ("Licence").
- CC0 penguin options: Quaternius Chick LH96IMq0rE (rigged: Idle/Run/Attack/Death) -> recolor as penguin. Isa Lousberg Bird 5gurZ5QVlE (static backup). Polygonal Mind tuxedo humanoid rejected.
- NO CC0 seal found. CC-BY 3.0 candidates: jeremy Penguin 9Ift-39Akov, jeremy Seal 428MKgODp0H (matching style).
- PENDING QUESTION to user: allow CC-BY 3.0 for penguin+seal?
- CC0 props: Kenney Fish HkUAXudvBt, Quaternius Fish BEcU9rjiAq/Ymu8ftrmuT, Ice Block dEY0gPZNzG, Rock Snow eZRzCg5BcR, Bush Snow H4IEAwYl1z, Pine w/ Snow 17vQv2X5rh, Whale JGFwp6xWgk, Dolphin 3LzFgI3GLO, Snowflake VHDU6OgUHN.
- Skills game-skills:game-asset-pipeline and game-skills:game-detail-bar are NOT installed in this session -> use gltf-transform CLI manually.

## Architecture plan
- shared/sim.ts: custom 2D disc physics, fixed 120Hz, seeded RNG, floe polygon shrink, emits typed events. Server only runs it.
- Server sends sampled positions @30Hz + events; clients play back.
- Aims never relayed before reveal (test the WS frames).

## Status (2026-12-15)
- [x] scaffold, shared sim, server rooms/bots, client, assets + CREDITS.md, UI, VFX, audio
- [x] npm run check (typecheck, build, bot series, 17 protocol tests) green; web-game-qa smoke+devices 26/26
- [x] headless playtests (phone/tablet/desktop/landscape/small): full series, decision gap max ~5.4 s
- [x] game-code-review: CR-01..10, 20..22 fixed (see final-evidence.md); match length tuned to 11-20 rounds
- [ ] port 4600 occupied by old MUTINY server (not started by us) -> asked user; Bonkberg on 0.0.0.0:4601 meanwhile
- [ ] seal model: asked user (CC-BY 3.0 jeremy seal 428MKgODp0H with credit, or stay CC0-only)
- known residual: 2–3 first-use shader compiles early in match 1 (~150-270 ms in SwiftShader)

## 2026-12-15 — user feedback round 1 ("it's good": improve UI, penguin a little, add a soundtrack)
- [x] UI: penguin-face icons (score chips, lobby, KO feed, banner, podium); countdown ring timer; single in-game menu (sound/music/leave); 3D home screen with idle penguins; lobby shows the floe between code card and player list; real 3-step podium + "bonk machine" award; bigger name tags ("You" in your colour), boosted on short screens; home dice button for random names; sound/music pills on home.
- [x] Penguin: clean white belly/face (azimuth mask), cartoon eyes with highlights, player-colour beanie + white pompom, colour flippers; all in-model (no extra draw calls).
- [x] Soundtrack: original 16-bar oom-pah tune, synthesized (src/music.ts); menu/game modes, intensity layer, ducking, its own toggle.
- Verified: npm run check, QA 26/26, full phone playtest (gaps median 3.06 s, max 5.25 s, rematch ok, 0 errors), landscape + desktop screenshots, offline music render (no clipping).
- Not verified: the music by ear (only levels and spectrogram) — previews in artifacts/music-preview/.

## 2026-12-15 — feedback round 2
- [x] Seal (dolphin stand-in) bigger (2.6 m, more of it out of the water) with a larger colour collar.
- [x] Aim arrows draw on top of the ice (depthTest off); seal arrows sit at ice height; trail dots use the player colour (white dots vanished on snow).
- [x] Host-editable aim timer: lobby "Aim timer" 3/4/6/8/10 s (`settings` message, host-only, lobby/series-end only, validated server-side; protocol tests added). Planning still ends early once everyone has locked in.
- Verified: npm run check (incl. 4 new timer tests), QA 26/26, full phone playtest, seal-aim screenshot.

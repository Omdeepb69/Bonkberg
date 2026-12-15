# Bonkberg

A 2–8 player browser party game: everyone is a round little penguin on a melting ice floe. Every round you all drag back a secret slingshot at the same time, the arrows are revealed together, and the server resolves the physics so everyone sees the same chain reaction. Fall in and you're a seal who can snowball or tip the ice to earn your way back. Best of 5 matches, instant rematch. No signup: share the 4-letter room link.

## Run

```bash
npm install
npm run build                 # typecheck + vite build -> dist/
npm start                     # Node server on 0.0.0.0:4600 (serves dist/ + WebSocket /ws)
```

Then open `http://<this-machine's-LAN-IP>:4600` on a phone on the same Wi-Fi. Room links look like `http://host:4600/ABCD`.

Dev with hot reload: `npm run server` (port 4600) and `npm run dev` (Vite on 5173, proxies `/ws`).

## Play

**https://bonkberg.onrender.com**: start a room, share the invite link. The free server sleeps when idle, so the first visit can take ~30–60 s.

## Put it online

There are two parts. The game page is static, so GitHub Pages can host it. Online rooms need the Node WebSocket server, and GitHub Pages can't run servers.

1. **GitHub Pages (this repo's Actions workflow, `.github/workflows/pages.yml`).** Every push to `main` runs the checks. Publishing a Pages copy to `https://<user>.github.io/Bonkberg/` happens only when you start the workflow by hand. One-time setup: repo **Settings → Pages → Source: GitHub Actions**. Without a server, the Pages copy runs **in the browser against bots**: same rules, physics and bots, no friends.
2. **Game server for online rooms with friends** (free): on [Render](https://render.com), choose **New → Blueprint** and pick this repo. `render.yaml` sets it up. The server also serves the full game, so `https://<your-app>.onrender.com` is already a complete online version you can share. Free instances sleep when idle, so the first visit takes ~30 s to wake.
3. **Optional: make the Pages copy use that server.** Repo **Settings → Secrets and variables → Actions → Variables**, add `BONKBERG_SERVER_URL` = `wss://<your-app>.onrender.com/ws`, then re-run the workflow.

Room links look like `…/?r=ABCD` and work on both hosts.

## Check

```bash
npm run check                 # typecheck, both builds, bot-only series sim, protocol tests (hidden aims, double join, bad URL, reconnect, host migration, cleanup)
npm run start:test            # test-build server on 127.0.0.1:4611 (serves dist-test/, which has the test hooks)
node tools/playtest.mjs http://127.0.0.1:4611 artifacts/playtest 5 390 844 540   # full series + rematch in headless Chrome: screenshots + metrics
WS_TARGET=ws://127.0.0.1:4611 bash ~/.claude/skills/web-game-qa/run.sh            # smoke + device suites
```

Test hooks (`window.__game`, bot auto-aim, art-review scene `?debug&lab`) exist only in the test build (`npm run build:test` → `dist-test/`), never in `dist/`. The `/stats` endpoint needs `DEBUG=1`.

## How it works

- `shared/sim.ts` — deterministic 2D disc physics (120 Hz fixed step) run only on the server; clients get 30 Hz samples + typed events (hit, splash, fish, bump, snowball) and play them back. Bots (`shared/bot.ts`) plan by simulating candidate aims against guesses of what others will do.
- `server/room.ts` — rooms, phases (plan 4 s → reveal 0.85 s → resolve ≤ 2.8 s), seat tokens for reconnect, host migration, empty-room cleanup after 60 s, aims never sent to anyone before the reveal.
- `src/` — Three.js (WebGL2) client: `world/` (stage, floe, actors, VFX, models), `game.ts` (sync, playback, slingshot input), `ui.ts` (DOM overlay), `audio.ts` (synthesized sound effects), `music.ts` (the soundtrack: an original tune sequenced and synthesized live; calmer on menus, drums in matches, busier as penguins drop out, ducked while a round resolves). Previews: `artifacts/music-preview/*.wav`.

## Known gaps

- Seals currently use a recoloured CC0 dolphin as a stand-in: there is no CC0 seal model on the sources we can reach. See the open question in `artifacts/game-progress.md`.

<h1 align="center">🐧 Bonkberg</h1>

<p align="center"><b>Fling your penguin. Bonk your friends into the sea.</b><br>
A 2–8 player party game that runs in the browser. No signup, no download: share a link and play.</p>

<p align="center"><a href="https://bonkberg.onrender.com"><b>▶ Play now: bonkberg.onrender.com</b></a></p>

<p align="center"><img src="docs/images/play.gif" width="280" alt="Penguins aiming at the same time, then sliding and bonking each other off the ice"></p>

<p align="center"><img src="docs/images/phones.jpg" alt="Home screen, lobby, aiming, seal mode and the podium on a phone"></p>

## How to play

Everyone stands on a melting ice floe. Every round:

1. **Aim in secret.** Drag back from anywhere on the screen, like a slingshot. A longer drag means a harder fling. Nobody can see anyone else's aim.
2. **Reveal.** When the timer runs out (or everyone has locked in), all the arrows appear at once.
3. **Watch the chaos.** Everyone launches at the same moment. Penguins slide, collide and bounce, and anyone pushed over the edge goes *splash*.

The last penguin on the ice wins the match. First to win 3 matches wins the game, and then **Play again** starts a rematch straight away.

**Falling in isn't the end.** You come back as a seal in the water. Seals can:
- **drag** to throw a snowball, or
- **tap the ice** to tip it under someone.

A seal that knocks a penguin into the water **climbs back on**, and that penguin takes its place in the sea.

**Other things to watch for:**
- 🐟 **Fish** wobble onto the ice. Eat one and you're heavier for the round: harder to push, with a bigger hit.
- 🧊 **The floe cracks.** The next piece to break off is shown in stripes during aiming. Don't be standing on it.
- ✋ **Hold still** is a move too: let everyone else crash into each other.

## Quick play

Tap **Quick play** and you're put into a public game with whoever else is playing. Bots fill the empty spots, the game starts after a short countdown, and a new game follows by itself after each podium. New people can hop in at any time: they start as a seal and bots make room for them.

## Playing with friends

1. Open **[bonkberg.onrender.com](https://bonkberg.onrender.com)** and tap **Room for friends**.
2. Tap **Invite friends** to share the link, or read out the 4-letter room code.
3. Short on people? **+ Add bot**. Bots aim like players and fill the room up to 8.
4. The room's host picks the **aim timer** (3–10 s) and taps **Start**.

<p align="center"><img src="docs/images/desktop-lobby.jpg" width="820" alt="The lobby on a desktop browser"></p>

On a phone, the game goes full screen when you start or join a room. For the cleanest view, use your browser's **Add to Home screen**: Bonkberg then opens like an app, without the address bar (this works on iPhone too). It plays upright or sideways, on phones, tablets and computers.

> The free server sleeps when nobody is playing, so the first visit after a quiet spell can take 30–60 seconds to load.

## Features

- **Quick play** with strangers, or a private room for friends. Shared invite links show a preview card in WhatsApp, Discord and the like.
- **Real multiplayer.** The server runs the physics, so everyone sees exactly the same chain reaction, and nobody can see or fake anyone else's aim.
- **Quick rounds.** A few seconds of aiming, a couple of seconds of mayhem, repeat.
- **Rejoin after a drop.** If your connection drops, you get your seat back. If the host leaves, someone else becomes host. Empty rooms clean themselves up.
- **Bots** that plan their shots by simulating where everyone might go.
- **Original soundtrack and sound effects**, generated live in the browser (no audio files). The music gets busier as penguins drop out. Sound and music each have their own switch.
- **Light enough for phones.** It runs smoothly on mid-range phones, with a 3D world built from free CC0 models.

## Run it yourself

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
npm install
npm run build      # builds the game into dist/
npm start          # serves the game and the multiplayer server on port 4600
```

Open `http://localhost:4600`. To play on phones on the same Wi-Fi, open `http://<your computer's IP>:4600`.

For development with hot reload, run `npm run server` and `npm run dev` side by side, then open the Vite address it prints.

### Put it online for free

This repo includes a [Render](https://render.com) blueprint (`render.yaml`):

1. In Render, choose **New → Blueprint** and pick your copy of this repository.
2. Render builds it and gives you a link like `https://your-app.onrender.com`. That link is the whole game, ready to share.

Every push to `main` then redeploys it, and GitHub Actions runs the tests on each push.

### See how many people play

- **Analytics ([GoatCounter](https://www.goatcounter.com), free, no cookies):** create a site (say `bonkberg`), then in Render set the environment variable `GOATCOUNTER=bonkberg`. No rebuild is needed. The dashboard shows visits and where they came from, plus these events: `quick-play`, `room-for-friends`, `join-with-code`, `invite-shared`, `game-started` (also split into `-public` and `-private`), `played-with-people`, `game-finished` and `play-again`. Visits from the itch.io copy show up under `/itch/`; for that build, run `GOATCOUNTER=bonkberg npm run build:itch`.
- **Right now:** `https://<your-app>/live` shows players online, players in a game and rooms. Its "since start" totals reset whenever the server restarts.

### itch.io

`npm run build:itch` makes `bonkberg-itch.zip`, an HTML5 upload that plays online through the Render server. The page setup, description, cover and screenshots are in [docs/itch](docs/itch/README.md).

## Tests

```bash
npm run check
```

This one command typechecks the code, builds both the game and a test build, and simulates a full bot-only game. It then runs the multiplayer protocol tests: hidden aims, reconnecting, host handover, room cleanup and bad input.

`node tools/playtest.mjs` plays a whole game, rematch included, in headless Chrome against a test server (`npm run start:test`). It saves screenshots and timing numbers.

## How it's built

| Part | What it does |
| --- | --- |
| `shared/sim.ts` | Deterministic 2D physics at 120 steps a second, run only on the server |
| `shared/bot.ts` | Bots: try candidate aims against guesses of what the others will do |
| `server/` | Node + `ws`: rooms, phases (aim → reveal → resolve), seats, reconnects, host handover |
| `src/world/` | Three.js (WebGL2) scene: the sea shader, cracking floe, penguins, seals and effects |
| `src/game.ts` | Syncs with the server, replays each round, handles the slingshot input |
| `src/ui.ts` | Menus, lobby, HUD and podium (plain DOM over the canvas) |
| `src/audio.ts`, `src/music.ts` | Sound effects and the soundtrack, synthesized with Web Audio |

Built with TypeScript, [three.js](https://threejs.org) and [Vite](https://vitejs.dev).

## Credits

All 3D models are **CC0** (public domain), from [Poly Pizza](https://poly.pizza):
- **Penguin:** reshaped and repainted from "Bird" by Isa Lousberg.
- **Fish:** Kenney.
- **Dolphin** (the seal's stand-in), whale and snowy trees, bushes and rocks: Quaternius.

The fonts are Lilita One and Nunito (SIL Open Font License). Everything else was made for this game: the game design, code, ice, music and sounds.

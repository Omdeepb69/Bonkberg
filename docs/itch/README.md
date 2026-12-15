# Publishing Bonkberg on itch.io

## Build the upload

```bash
npm run build:itch        # -> bonkberg-itch.zip (plays online through https://bonkberg.onrender.com)
```

Point it at a different server with `BONKBERG_SERVER=https://your-app.onrender.com npm run build:itch`.

## Create the page (itch.io → Dashboard → Create new project)

| Field | Value |
| --- | --- |
| Title | Bonkberg |
| Project URL | `bonkberg` |
| Short description | Fling your penguin. Bonk your friends into the sea. |
| Classification | Games |
| Kind of project | **HTML** |
| Release status | Released |
| Pricing | No payments (or "$0 or donate") |
| Uploads | `bonkberg-itch.zip`, tick **This file will be played in the browser** |
| Embed options | **Viewport 960 × 600**, tick **Mobile friendly** (orientation: Default), tick **Fullscreen button**, leave **Automatically start on page load** off |
| Frame options | tick **Click to launch in fullscreen** only if you want phones to open it full screen |
| Genre | Action |
| Tags | multiplayer, party-game, physics, penguins, cute, casual, 3d, funny, simultaneous-turns, browser |
| Cover image | `cover.png` (630 × 500) |
| Screenshots | `../images/play.gif`, `screenshot-1-aiming.png`, `screenshot-2-seal.png`, `screenshot-3-podium.png`, `screenshot-4-public-room.png` |
| Community | Comments on |
| Visibility | Draft first: open the page, play one Quick play round, then set **Public** |

## Description (paste into the page)

> **Fling your penguin. Bonk your friends into the sea.**
>
> Bonkberg is a quick, chaotic party game for 2–8 players. Everyone stands on a melting ice floe and drags back a secret slingshot shot at the same time. Then all the arrows are revealed together, everyone launches at once, and the chain reaction decides who goes *splash*.
>
> **Quick play** drops you straight into a public game with other players, with bots filling the empty spots. Or start a **room for friends** and send them the invite link (it works on phones too).
>
> **How to play**
> - Drag back anywhere to aim. A longer drag means a harder fling. Nobody sees your aim until the reveal.
> - Last penguin on the ice wins the match. First to 3 wins takes the game.
> - Fell in? You're a seal now. Throw snowballs or tip the ice. Knock a penguin in and you climb back on.
> - Eat a fish to get heavier for a round. Watch for the striped crack: that part of the ice is about to break off.
>
> Free, no signup, plays on phone or computer. The game server can take up to a minute to wake up if nobody has played for a while.
>
> Full screen link (best on phones): https://bonkberg.onrender.com

## After publishing

- Add the itch.io page link to the GitHub README.
- Post it to the itch.io community board "Release Announcements" and to r/WebGames / r/playmygame with `docs/images/play.gif`.

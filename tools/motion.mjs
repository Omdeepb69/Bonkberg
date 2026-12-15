// Captures a burst of frames through reveal -> resolve -> crack for feel review.
// usage: node tools/motion.mjs <url> <outDir> [bots] [rounds] [w] [h]
import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';
const [url = 'http://127.0.0.1:4611', out = 'motion', bots = '5', rounds = '2', w = '390', h = '844'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--mute-audio'] });
const p = await b.newPage();
await p.setViewport({ width: +w, height: +h, deviceScaleFactor: 1 });
p.on('pageerror', (e) => console.log('pageerror', e.message));
await p.goto(`${url}/?debug`);
await p.waitForFunction('window.__game && window.__game.ready', { timeout: 60000 });
await p.click('[data-a=create]');
await p.waitForFunction('__game.room && __game.room.phase === "lobby"');
for (let i = 0; i < +bots; i++) { await p.click('[data-a=addBot]'); await new Promise((r) => setTimeout(r, 100)); }
await p.click('[data-a=start]');
let done = 0, lastRound = -1;
while (done < +rounds) {
  const s = await p.evaluate('({ phase: __game.room?.phase, round: __game.room?.round, can: __game.canAim() })');
  if (s.phase === 'plan' && s.can && s.round !== lastRound) {
    lastRound = s.round;
    if (s.round < 2) { await p.evaluate('__game.autoAim()'); continue; }
    await p.evaluate('__game.autoAim()');
    await p.waitForFunction('__game.room.phase === "reveal"', { timeout: 10000 });
    for (let k = 0; k < 22; k++) {
      await p.screenshot({ path: `${out}/r${s.round}-${String(k).padStart(2, '0')}.png` });
      await new Promise((r) => setTimeout(r, 90));
    }
    done++;
  }
  await new Promise((r) => setTimeout(r, 50));
}
await b.close();

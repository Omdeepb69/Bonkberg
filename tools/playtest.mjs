// Automated playtest: one "human" headless-Chrome client (real pointer drags) + server bots.
// Plays a full series, captures screenshots at key moments, measures decision gaps and frame stats.
// usage: node tools/playtest.mjs <url> <outDir> [bots=5] [width=390] [height=844] [maxSeconds=240]
import puppeteer from 'puppeteer-core';
import { mkdirSync, writeFileSync } from 'node:fs';

const [url = 'http://127.0.0.1:4611', out = 'artifacts/playtest', botsArg = '5', wArg = '390', hArg = '844', maxArg = '240'] = process.argv.slice(2);
const W = +wArg, H = +hArg, BOTS = +botsArg, MAX = +maxArg * 1000;
mkdirSync(out, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME ?? '/usr/bin/google-chrome',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--enable-precise-memory-info'],
});
const page = await browser.newPage();
await page.setViewport({ width: W, height: H, deviceScaleFactor: 1, isMobile: W < 700, hasTouch: W < 700 });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
const longFrames = [];
let playAgain = null;
let metricsSnap = null;
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); if (m.text().startsWith('long ')) longFrames.push(m.text()); });
const shots = new Set();
const shot = async (name) => { if (shots.has(name)) return; shots.add(name); await page.screenshot({ path: `${out}/${name}.png` }); console.log('shot', name); };
const ev = (s) => page.evaluate(s);

await page.goto(`${url}/?debug`);
await page.waitForFunction('window.__game && window.__game.ready', { timeout: 60000 });
await new Promise((r) => setTimeout(r, 600));
await shot('01-home');
await page.click('[data-a=create]');
await page.waitForFunction('window.__game.room && window.__game.room.phase === "lobby"', { timeout: 10000 });
for (let i = 0; i < BOTS; i++) { await page.click('[data-a=addBot]'); await new Promise((r) => setTimeout(r, 120)); }
await new Promise((r) => setTimeout(r, 500));
await shot('02-lobby');
await page.click('[data-a=start]');

const t0 = Date.now();
let lastKey = '';
let aimedRound = '';
let matchShots = 0;
const frameSamples = [];
const phaseLog = [];
while (Date.now() - t0 < MAX) {
  const s = await ev(`(() => { const g = __game; const r = g.room; return r && { phase: r.phase, round: r.round, match: r.match, canAim: g.canAim(), playing: g.playing, me: r.players.find(p => p.seat === g.mySeat), stats: { ...g.stats, heap: performance.memory ? performance.memory.usedJSHeapSize : 0 } }; })()`);
  if (!s) { await new Promise((r) => setTimeout(r, 100)); continue; }
  const key = `${s.phase}-${s.match}-${s.round}-${s.playing}`;
  if (key !== lastKey) { phaseLog.push([Date.now() - t0, key]); lastKey = key; }
  frameSamples.push(s.stats);
  if (s.phase === 'plan' && s.canAim && aimedRound !== `${s.match}-${s.round}`) {
    aimedRound = `${s.match}-${s.round}`;
    // decide like a person would: let the bot brain choose, then perform it as a real drag
    const plan = await ev(`(() => {
      const g = __game, r = g.room, me = r.players.find(p => p.seat === g.mySeat);
      return { state: me.state, x: me.x, y: me.y };
    })()`);
    await new Promise((r) => setTimeout(r, 400 + Math.random() * 900)); // human think time
    if (plan.state === 'penguin') {
      const cx = W / 2, cy = H * 0.6;
      const ang = Math.random() * Math.PI * 2, len = 60 + Math.random() * 90;
      await page.mouse.move(cx, cy);
      await page.mouse.down();
      for (let k = 1; k <= 8; k++) { await page.mouse.move(cx - Math.cos(ang) * len * k / 8, cy - Math.sin(ang) * len * k / 8); await new Promise((r) => setTimeout(r, 30)); }
      if (s.match === 1 && s.round <= 2) await shot(`03-aiming-r${s.round}`);
      await page.mouse.up();
      await ev(`__game.metrics.lockedAt = performance.now()`);
    } else {
      await ev('__game.autoAim()');
      if (!shots.has('07-seal-plan')) { await new Promise((r) => setTimeout(r, 150)); await shot('07-seal-plan'); }
    }
  }
  if (s.phase === 'plan' && !s.playing && s.round === 3 && s.match === 1) await shot('04-plan-crack');
  if (s.phase === 'reveal' && !s.playing && s.match === 1) await shot(`05-reveal-m1`);
  if (s.playing) {
    const n = shots.size;
    if (!shots.has(`06-resolve-m${s.match}`)) { await new Promise((r) => setTimeout(r, 650)); await shot(`06-resolve-m${s.match}`); }
    void n;
  }
  if (s.phase === 'matchEnd' && matchShots < 2 && !shots.has(`08-matchend-${s.match}`)) { matchShots++; await new Promise((r) => setTimeout(r, 300)); await shot(`08-matchend-${s.match}`); }
  if (s.phase === 'seriesEnd') {
    await new Promise((r) => setTimeout(r, 1500));
    await shot('09-replay');
    await page.waitForFunction('!document.querySelector(".podium").classList.contains("hidden")', { timeout: 15000 }).catch(() => {});
    await new Promise((r) => setTimeout(r, 500));
    await shot('10-podium');
    metricsSnap = await ev('__game.metrics'); // before the rematch, so the podium wait isn't counted as a gap
    // instant rematch: one tap and we're aiming again with fresh scores
    const tPA = Date.now();
    await page.evaluate(() => document.querySelector('[data-a=again]').click());
    const rematch = await page.waitForFunction(() => {
      const g = window.__game; const r = g.room;
      return r && r.phase === 'plan' && r.match === 1 && r.round === 1 && r.players.every((p) => p.wins === 0 && p.state === 'penguin') && g.canAim();
    }, { timeout: 8000 }).then(() => true).catch(() => false);
    playAgain = { ok: rematch, seconds: (Date.now() - tPA) / 1000 };
    await new Promise((r) => setTimeout(r, 400));
    await shot('11-rematch');
    break;
  }
  await new Promise((r) => setTimeout(r, 60));
}
const metrics = metricsSnap ?? (await ev('__game.metrics'));
const gaps = metrics.decisions.map((d) => (d.nextPlanAt - d.lockedAt) / 1000).sort((a, b) => a - b);
const fps = frameSamples.map((f) => f.fps).filter((x) => x > 0);
const calls = frameSamples.map((f) => f.drawCalls);
const res = {
  seconds: (Date.now() - t0) / 1000,
  finished: lastKey.startsWith('seriesEnd'),
  playAgain,
  decisionGaps: { n: gaps.length, median: gaps[gaps.length >> 1], p95: gaps[Math.floor(gaps.length * 0.95)], max: gaps[gaps.length - 1] },
  fps: { median: fps.sort((a, b) => a - b)[fps.length >> 1], min: fps[0] },
  drawCalls: { max: Math.max(...calls), median: calls.sort((a, b) => a - b)[calls.length >> 1] },
  triangles: { max: Math.max(...frameSamples.map((f) => f.triangles)) },
  cpuMsPerFrame: { smoothedMedian: frameSamples.map((f) => f.cpuMs).sort((a, b) => a - b)[frameSamples.length >> 1], worstFrame: Math.max(...frameSamples.map((f) => f.cpuMax)) },
  heapMB: { min: Math.min(...frameSamples.map((f) => f.heap)) / 1e6, max: Math.max(...frameSamples.map((f) => f.heap)) / 1e6 },
  longFrames: longFrames.slice(0, 15),
  errors,
};
writeFileSync(`${out}/result.json`, JSON.stringify({ ...res, phaseLog }, null, 1));
console.log(JSON.stringify(res, null, 1));
await browser.close();

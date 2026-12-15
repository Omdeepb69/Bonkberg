// node tools/shot.mjs <url> <out.png> [w] [h] [waitMs]
import puppeteer from 'puppeteer-core';
const [url, out, w = '390', h = '844', wait = '2500'] = process.argv.slice(2);
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--mute-audio'] });
const p = await b.newPage();
await p.setViewport({ width: +w, height: +h, deviceScaleFactor: 1 });
p.on('pageerror', (e) => console.log('pageerror', e.message));
p.on('console', (m) => { if (m.type() === 'error') console.log('console', m.text()); });
await p.goto(url);
await new Promise((r) => setTimeout(r, +wait));
await p.screenshot({ path: out });
await b.close();

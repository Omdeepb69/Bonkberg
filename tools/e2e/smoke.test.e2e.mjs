// The game boots, shows a full-size canvas and throws nothing. Adapt READY and the start step to the game.
const { suite } = await import(process.env.WEB_GAME_QA);

// The game exposes itself as window.__game behind ?debug (web-game-capture: "Make the game capturable").
const READY = '!!window.__game && window.__game.ready'; // what tells us the game is loaded

await suite('smoke', { width: 1280, height: 720 }, async ({ page, ok, shot, url, noErrors }) => {
  ok('game loads', await page.goto(`${url}?debug`, { ready: READY, timeout: 60000 }));
  ok(
    'canvas fills the window',
    await page.ev(`(() => { const c = document.querySelector('canvas'); return !!c && Math.abs(c.clientWidth - innerWidth) < 2 && Math.abs(c.clientHeight - innerHeight) < 2; })()`),
    await page.ev('innerWidth + "x" + innerHeight'),
  );
  await shot('first-screen');
  // start a room the way a player does, add bots, start, and fling once with a real drag
  await page.ev(`document.querySelector('[data-a=create]').click(); true`);
  ok('lobby opens with a room code', await page.until(`__game.room && __game.room.phase === 'lobby' && /^[A-Z]{4}$/.test(__game.room.code)`, 10000));
  await page.ev(`(() => { for (let i = 0; i < 3; i++) document.querySelector('[data-a=addBot]').click(); return true; })()`);
  ok('bots join', await page.until(`__game.room.players.length === 4`, 5000));
  await page.ev(`document.querySelector('[data-a=start]').click(); true`);
  ok('planning phase starts', await page.until(`__game.room.phase === 'plan' && __game.canAim()`, 10000));
  ok('aim locks in', await page.ev(`__game.autoAim()`));
  ok('reveal + playback happen', await page.until(`__game.playing`, 10000));
  await shot('playing');
  ok('next planning phase arrives', await page.until(`__game.room.phase === 'plan' && __game.room.round >= 2 || __game.room.phase === 'matchEnd'`, 15000));
  noErrors();
});

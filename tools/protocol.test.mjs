// Protocol tests against a running server: hidden aims, reconnect, host migration, room cleanup.
// usage: node tools/protocol.test.mjs ws://127.0.0.1:4612/ws   (server started with EMPTY_ROOM_MS=3000)
import WebSocket from 'ws';
const URL = process.argv[2] ?? 'ws://127.0.0.1:4612/ws';
let fails = 0;
const ok = (name, cond, extra = '') => { console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); if (!cond) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function client() {
  const ws = new WebSocket(URL);
  const c = { ws, msgs: [], raw: [], room: null, welcome: null };
  ws.on('message', (d) => {
    const s = String(d);
    c.raw.push(s);
    const m = JSON.parse(s);
    c.msgs.push(m);
    if (m.t === 'room') c.room = m.room;
    if (m.t === 'welcome') c.welcome = m;
  });
  c.open = new Promise((r) => ws.on('open', r));
  // keepalive like the real client (the server cuts sockets that go quiet)
  const ka = setInterval(() => { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'ping', c: 0 })); }, 4000);
  ws.on('close', () => clearInterval(ka));
  c.send = (m) => ws.send(JSON.stringify(m));
  c.wait = async (pred, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (pred(c)) return true; await sleep(20); } return false; };
  return c;
}

const A = client(); await A.open;
A.send({ t: 'create', name: 'Alice' });
ok('create gives a welcome with a 4-letter code', await A.wait((c) => c.welcome && /^[A-Z]{4}$/.test(c.welcome.code)));
const code = A.welcome.code;
const B = client(); await B.open;
B.send({ t: 'join', code, name: 'Bob' });
ok('second player joins', await B.wait((c) => c.welcome && c.room?.players.length === 2));
// double-tapped Join must not create a ghost seat
B.send({ t: 'join', code, name: 'Bob' });
await sleep(300);
ok('a second join on the same socket keeps one seat', B.room.players.length === 2 && B.msgs.filter((m) => m.t === 'welcome').every((m) => m.seat === B.welcome.seat));
// a malformed URL must not take the server down
const http = URL.replace(/^ws/, 'http').replace(/\/ws$/, '');
const bad1 = await fetch(http + '/%E0%A4%A').then((r) => r.status).catch(() => 0);
const alive = await fetch(http + '/healthz').then((r) => r.text()).catch(() => '');
ok('a malformed URL gets 400 and the server stays up', bad1 === 400 && alive === 'ok');
A.send({ t: 'addBot' });
B.send({ t: 'addBot' }); // not host: ignored
await A.wait((c) => c.room?.players.length === 3);
ok('only the host can add bots', A.room.players.length === 3);
// aim timer: host only, from the allowed list
B.send({ t: 'settings', planMs: 10000 });
await sleep(200);
ok('a guest cannot change the aim timer', A.room.planMs === 4000);
A.send({ t: 'settings', planMs: 1234 });
await sleep(200);
ok('odd timer values are refused', A.room.planMs === 4000);
A.send({ t: 'settings', planMs: 6000 });
ok('the host sets the aim timer', await B.wait((c) => c.room?.planMs === 6000));
A.send({ t: 'start' });
ok('match starts in plan', await A.wait((c) => c.room?.phase === 'plan'));
ok('the plan phase uses the chosen timer', Math.abs((A.room.phaseEndsAt - Date.now()) - 6000) < 800, String(A.room.phaseEndsAt - Date.now()));

// --- hidden aims ---
B.raw.length = 0;
A.send({ t: 'aim', kind: 'slide', x: 0.6123, y: -0.4321, ang: 0 });
A.send({ t: 'aim', kind: 'slide', x: 0.1111, y: 0.2222, ang: 0 }); // second aim must be ignored
await B.wait((c) => c.msgs.some((m) => m.t === 'reveal'), 8000);
const beforeReveal = [];
for (const s of B.raw) { if (JSON.parse(s).t === 'reveal') break; beforeReveal.push(s); }
const leaked = beforeReveal.some((s) => s.includes('0.6123') || s.includes('-0.4321') || s.includes('"aims"') || s.includes('"aim"'));
ok('no aim data reaches other clients before the reveal', !leaked && beforeReveal.length > 0, `${beforeReveal.length} msgs checked`);
const rev = B.msgs.find((m) => m.t === 'reveal');
ok('reveal carries everyone\'s aims and the trajectories', rev && rev.data.aims.some((a) => Math.abs(a.x - 0.6123) < 1e-6) && rev.data.frameCount > 2);
ok('reveal gives a shared start time in the future', rev && rev.playAt > rev.now);
ok('A cannot re-aim after locking', rev && !rev.data.aims.some((a) => Math.abs(a.x - 0.1111) < 1e-6));

// --- reconnect with seat token ---
const tokenB = B.welcome.token, seatB = B.welcome.seat;
B.ws.close();
await sleep(300);
ok('disconnected player shows as away', await A.wait((c) => c.room?.players.find((p) => p.seat === seatB)?.connected === false));
const B2 = client(); await B2.open;
B2.send({ t: 'hello', token: tokenB, code, name: 'Bob' });
ok('reconnect with the seat token gets the same seat', await B2.wait((c) => c.welcome?.seat === seatB));
ok('reconnected player is connected again', await A.wait((c) => c.room?.players.find((p) => p.seat === seatB)?.connected === true));
const bad = client(); await bad.open;
bad.send({ t: 'hello', token: 'nope', code, name: 'X' });
ok('a wrong token is refused', await bad.wait((c) => c.msgs.some((m) => m.t === 'error' && m.msg === 'seat-expired')));
bad.ws.close();

// --- host migration ---
const seatA = A.welcome.seat;
ok('A is host', A.room.players.find((p) => p.seat === seatA).host);
A.ws.close();
ok('host migrates to B when A drops', await B2.wait((c) => c.room?.players.find((p) => p.seat === seatB)?.host === true));
B2.send({ t: 'addBot' });
ok('new host can act', await B2.wait((c) => c.room?.players.length === 4));

// --- the game keeps flowing with a disconnected player (no waiting on them) ---
const r0 = B2.room.round, m0 = B2.room.match;
ok('a dropped player shows as away', B2.room.players.find((p) => p.seat === seatA)?.connected === false);
ok('rounds keep advancing without the dropped player', await B2.wait((c) => c.room && (c.room.round > r0 + 1 || c.room.match > m0), 20000));

// --- quick play: strangers matched into one public room, bots fill, it starts by itself ---
const Q1 = client(); await Q1.open;
Q1.send({ t: 'quick', name: 'Quinn' });
ok('quick play puts you in a public room', await Q1.wait((c) => c.welcome && c.room?.public === true));
ok('bots top a public room up to 4', await Q1.wait((c) => c.room?.players.length === 4 && c.room.players.filter((p) => p.bot).length === 3));
const Q2 = client(); await Q2.open;
Q2.send({ t: 'quick', name: 'Robin' });
ok('a second quick player lands in the same room', await Q2.wait((c) => c.welcome?.code === Q1.welcome.code));
ok('a bot steps aside for the new person', await Q1.wait((c) => c.room?.players.length === 4 && c.room.players.filter((p) => !p.bot).length === 2));
Q1.send({ t: 'addBot' }); Q1.send({ t: 'start' });
await sleep(300);
ok('nobody controls a public room', Q1.room.players.length === 4 && Q1.room.phase === 'lobby');
ok('a public room starts by itself', await Q1.wait((c) => c.room?.phase === 'plan', 12000));
const Q3 = client(); await Q3.open;
Q3.send({ t: 'create', name: 'Private' });
await Q3.wait((c) => c.welcome);
const Q4 = client(); await Q4.open;
Q4.send({ t: 'quick', name: 'Sam' });
ok('quick play never drops you into a private room', await Q4.wait((c) => c.welcome && c.welcome.code !== Q3.welcome.code && c.room?.public));
const page = await fetch(`${http}/?r=${Q1.welcome.code}`).then((r) => r.text());
ok('invite links get a "you are invited" link preview', page.includes(`room ${Q1.welcome.code}`) && page.includes('og:image'));
for (const q of [Q1, Q2, Q3, Q4]) q.ws.close();

// --- room cleanup ---
B2.ws.close();
await sleep(5000);
const C = client(); await C.open;
C.send({ t: 'join', code, name: 'Late' });
ok('an empty room cleans itself up', await C.wait((c) => c.msgs.some((m) => m.t === 'error' && m.msg === 'no-room')));
C.ws.close();
console.log(fails ? `\n${fails} FAILED` : '\nALL PASS');
process.exit(fails ? 1 : 0);

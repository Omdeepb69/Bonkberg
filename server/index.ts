// HTTP (static dist/) + WebSocket game server.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import { Room } from './room';
import { MAX_PLAYERS } from '../shared/constants';
import type { ClientMsg, ServerMsg } from '../shared/protocol';

const PORT = Number(process.env.PORT ?? 4600);
const HOST = process.env.HOST ?? '0.0.0.0';
const FAST = Number(process.env.FAST ?? 1); // >1 speeds up every phase timer (tests only)
const DEBUG = process.env.DEBUG === '1' || FAST > 1;
const root = resolve(fileURLToPath(new URL('.', import.meta.url)), '..', process.env.DIST ?? 'dist');

const rooms = new Map<string, Room>();
const socketRoom = new WeakMap<WebSocket, Room>();
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const MAX_ROOMS = Number(process.env.MAX_ROOMS ?? 500);
const lastCreate = new WeakMap<WebSocket, number>();

function newCode(): string {
  for (;;) {
    let c = '';
    for (let i = 0; i < 4; i++) c += LETTERS[Math.floor(Math.random() * LETTERS.length)];
    if (!rooms.has(c)) return c;
  }
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.glb': 'model/gltf-binary', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

process.on('unhandledRejection', (e) => console.error('unhandled rejection', e));
process.on('uncaughtException', (e) => console.error('uncaught exception', e));

/** Link previews: absolute URLs for this host, and "join my room" wording for invite links. */
const CANON = 'https://bonkberg.onrender.com';
function previewTags(html: string, headers: import('node:http').IncomingHttpHeaders, url: URL): string {
  const host = String(headers['x-forwarded-host'] ?? headers.host ?? '').split(',')[0].trim();
  const proto = String(headers['x-forwarded-proto'] ?? 'http').split(',')[0].trim();
  if (/^[a-z0-9.:-]+$/i.test(host) && /^https?$/.test(proto)) html = html.split(CANON).join(`${proto}://${host}`);
  const code = (url.searchParams.get('r') ?? url.pathname.slice(1)).toUpperCase();
  const room = /^[A-Z]{4}$/.test(code) ? rooms.get(code) : undefined;
  if (room && room.phase !== 'seriesEnd') {
    const who = room.host?.name.replace(/[<>&"']/g, '') ?? '';
    html = html.replace(/<meta property="og:title" content="[^"]*"/, `<meta property="og:title" content="${who ? `${who} invited you` : 'You are invited'} to Bonkberg · room ${code}"`)
      .replace(/<meta property="og:description" content="[^"]*"/, `<meta property="og:description" content="Tap to join and fling penguins together. ${room.seats.length} on the ice, room for ${MAX_PLAYERS - room.seats.length} more. Free, no signup."`);
  }
  // analytics site code from the environment (Render: Environment -> GOATCOUNTER), so no rebuild is needed
  const gc = (process.env.GOATCOUNTER ?? '').trim();
  if (/^[a-z0-9-]{2,50}$/.test(gc)) html = html.replace('</head>', `<script>window.__GC=${JSON.stringify(gc)}</script></head>`);
  return html;
}

const stats = { games: 0, joins: 0, since: Date.now() };

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  if (url.pathname === '/healthz') { res.end('ok'); return; }
  if (url.pathname === '/live') {
    // who is playing right now (counts only; resets when the server restarts)
    let humans = 0, inGame = 0, publicRooms = 0;
    for (const r of rooms.values()) {
      const h = r.humansConnected();
      humans += h;
      if (r.phase !== 'lobby' && r.phase !== 'seriesEnd') inGame += h;
      if (r.isPublic && h) publicRooms++;
    }
    res.setHeader('content-type', 'application/json');
    res.setHeader('cache-control', 'no-store');
    res.end(JSON.stringify({ playersOnline: humans, playersInAGame: inGame, rooms: rooms.size, publicRoomsWithPlayers: publicRooms, gamesSinceStart: stats.games, playersSinceStart: stats.joins, upSince: new Date(stats.since).toISOString() }));
    return;
  }
  if (DEBUG && url.pathname === '/stats') {
    const out = [...rooms.values()].map((r) => ({ code: r.code, phase: r.phase, match: r.match, round: r.round, decisions: r.decisionLog }));
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(out));
    return;
  }
  let decoded: string;
  try { decoded = decodeURIComponent(url.pathname); } catch { res.statusCode = 400; res.end(); return; }
  let p = normalize(decoded).replace(/^([/\\])+/, '');
  let file = join(root, p);
  if (!file.startsWith(root)) { res.statusCode = 403; res.end(); return; }
  try {
    const st = await stat(file);
    if (st.isDirectory()) file = join(file, 'index.html');
  } catch {
    file = join(root, 'index.html'); // SPA fallback (room links like /ABCD)
    p = 'index.html';
  }
  try {
    let body: Buffer | string = await readFile(file);
    const ext = extname(file);
    if (file === join(root, 'index.html')) body = previewTags(String(body), req.headers, url);
    res.setHeader('content-type', MIME[ext] ?? 'application/octet-stream');
    res.setHeader('cache-control', file.includes(`${join(root, 'assets')}`) ? 'public, max-age=31536000, immutable' : 'no-cache');
    res.end(body);
  } catch {
    res.statusCode = 404;
    res.end('not found');
  }
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });

function send(ws: WebSocket, m: ServerMsg): void {
  if (ws.readyState === 1) ws.send(JSON.stringify(m));
}

function attach(ws: WebSocket, room: Room, seat: { seat: number; token: string }): void {
  socketRoom.set(ws, room);
  send(ws, { t: 'welcome', seat: seat.seat, token: seat.token, code: room.code, now: Date.now() });
  room.broadcast();
}

function makeRoom(): Room {
  const room = new Room(newCode());
  room.speed = FAST;
  room.onSeriesStart = () => { stats.games++; };
  rooms.set(room.code, room);
  return room;
}

wss.on('connection', (ws) => {
  let msgs = 0;
  const rate = setInterval(() => { msgs = 0; }, 1000);
  ws.on('message', (raw) => {
    if (++msgs > 40) return; // simple flood guard
    let msg: ClientMsg;
    try { msg = JSON.parse(String(raw)); } catch { return; }
    if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return;
    const cur = socketRoom.get(ws);
    if (msg.t === 'ping') { send(ws, { t: 'pong', c: msg.c, now: Date.now() }); cur?.touch(ws); return; }
    if (msg.t === 'hello') {
      const code = String(msg.code ?? '').toUpperCase();
      const room = rooms.get(code);
      if (room && msg.token) {
        const s = room.resume(String(msg.token), ws);
        if (s) { attach(ws, room, s); return; }
      }
      send(ws, { t: 'error', msg: room ? 'seat-expired' : 'no-room' });
      return;
    }
    if (msg.t === 'create') {
      const now = Date.now();
      if (now - (lastCreate.get(ws) ?? 0) < 3000 || rooms.size >= MAX_ROOMS) { send(ws, { t: 'error', msg: 'busy' }); return; }
      lastCreate.set(ws, now);
      if (cur) cur.leave(ws);
      const room = makeRoom();
      const s = room.addHuman(String(msg.name ?? '').trim(), ws)!;
      attach(ws, room, s);
      stats.joins++;
      return;
    }
    if (msg.t === 'quick') {
      const now = Date.now();
      if (now - (lastCreate.get(ws) ?? 0) < 1500) { send(ws, { t: 'error', msg: 'busy' }); return; }
      lastCreate.set(ws, now);
      if (cur) cur.leave(ws);
      // best public room: has people and space; one still in its lobby countdown first, then the busiest
      let best: Room | null = null, bestScore = -1;
      for (const r of rooms.values()) {
        if (!r.isPublic || r === cur || r.humansConnected() === 0 || r.humanCount() >= MAX_PLAYERS) continue;
        const score = (r.phase === 'lobby' ? 100 : 0) + r.humansConnected();
        if (score > bestScore) { best = r; bestScore = score; }
      }
      if (!best) {
        if (rooms.size >= MAX_ROOMS) { send(ws, { t: 'error', msg: 'busy' }); return; }
        best = makeRoom();
        best.isPublic = true;
      }
      const s = best.addHuman(String(msg.name ?? '').trim(), ws);
      if (!s) { send(ws, { t: 'error', msg: 'room-full' }); return; }
      attach(ws, best, s);
      stats.joins++;
      return;
    }
    if (msg.t === 'join') {
      const room = rooms.get(String(msg.code ?? '').toUpperCase());
      if (!room) { send(ws, { t: 'error', msg: 'no-room' }); return; }
      if (cur === room) { room.rewelcome(ws); return; } // double tap / queued join: same seat, no ghost
      if (cur) cur.leave(ws);
      const s = room.addHuman(String(msg.name ?? '').trim(), ws);
      if (!s) { send(ws, { t: 'error', msg: 'room-full' }); return; }
      attach(ws, room, s);
      stats.joins++;
      return;
    }
    if (cur) {
      cur.handle(ws, msg);
      if (msg.t === 'leave') socketRoom.delete(ws);
    }
  });
  ws.on('close', () => {
    clearInterval(rate);
    socketRoom.get(ws)?.disconnect(ws);
  });
  ws.on('error', () => {});
});

setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    if (!room.tick(now)) {
      room.destroy();
      rooms.delete(code);
      console.log(`room ${code} closed (empty)`);
    }
  }
}, 1000).unref();

server.on('error', (e) => { console.error('server error', e); process.exit(1); });
server.listen(PORT, HOST, () => {
  console.log(`Bonkberg server on http://${HOST}:${PORT}  (static: ${root}${FAST > 1 ? `, FAST x${FAST}` : ''})`);
});

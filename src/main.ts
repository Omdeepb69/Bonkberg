import './styles.css';
import { sfx } from './audio';
import { Game } from './game';
import { Net, type NetLike } from './net';
import { LocalNet } from './localNet';
import { OFFLINE } from './mode';
import { track } from './analytics';
import { Ui } from './ui';
import { loadModels } from './world/models';
import { labelOpts } from './world/actors';
const syncLabelBoost = () => { labelOpts.boost = Math.min(1.9, Math.max(1, 700 / window.innerHeight)); };
syncLabelBoost();
window.addEventListener('resize', syncLabelBoost);
import type { RoomView } from '../shared/protocol';
import type { SimEvent } from '../shared/sim';
import { planPenguin, planSeal } from '../shared/bot';
import { makeRng } from '../shared/rng';
import { FISH_MASS } from '../shared/constants';

const params = new URLSearchParams(location.search);
// test hooks (window.__game, ?lab, bot auto-aim) exist only in the test build: npm run build:test
const DEBUG = import.meta.env.VITE_TEST_HOOKS === '1' && params.has('debug');
const canvas = document.getElementById('game') as HTMLCanvasElement;
const net: NetLike = OFFLINE ? new LocalNet() : new Net();
let game: Game | null = null;
let room: RoomView | null = null;
let mySeat = -1;
const linkCode = new URLSearchParams(location.search).get('r') ?? location.pathname.match(/\/([A-Za-z]{4})\/?$/)?.[1] ?? '';
let pendingCode = OFFLINE ? '' : linkCode.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
const BASE_PATH = import.meta.env.BASE_URL.startsWith('.') ? location.pathname.replace(/[^/]*$/, '').replace(/\/[A-Za-z]{4}\/?$/, '/') : import.meta.env.BASE_URL;
/** Address bar: the page itself, plus ?r=CODE while in a room (keeps ?debug etc). */
function setUrl(code: string): void {
  const q = new URLSearchParams(location.search);
  if (code) q.set('r', code); else q.delete('r');
  const qs = q.toString();
  history.replaceState(null, '', BASE_PATH + (qs ? '?' + qs : ''));
}
let wantedAction: (() => void) | null = null;
let replayData: import('../shared/protocol').ReplayPayload | null = null;

const session = {
  get(): { code: string; token: string } | null {
    try { return JSON.parse(sessionStorage.getItem('bonk_seat') || 'null'); } catch { return null; }
  },
  // per tab: survives a reload (reconnect) but two tabs never fight over one seat
  set(code: string, token: string) { sessionStorage.setItem('bonk_seat', JSON.stringify({ code, token })); },
  clear() { sessionStorage.removeItem('bonk_seat'); },
};

const ui = new Ui(document.getElementById('ui')!, {
  create: (name) => { track('room-for-friends'); net.send({ t: 'create', name }); },
  quick: (name) => { track('quick-play'); net.send({ t: 'quick', name }); },
  join: (code, name) => { track('join-with-code'); net.send({ t: 'join', code, name }); },
  addBot: () => net.send({ t: 'addBot' }),
  removeBot: () => net.send({ t: 'removeBot' }),
  start: () => net.send({ t: 'start' }),
  setPlan: (ms) => net.send({ t: 'settings', planMs: ms }),
  playAgain: () => { track('play-again'); net.send({ t: 'playAgain' }); },
  hold: () => game?.holdStill(),
  toggleMute: () => sfx.setMuted(!sfx.muted),
  toggleMusic: () => sfx.setMusic(!sfx.musicOn),
  leave: () => {
    net.send({ t: 'leave' });
    session.clear();
    room = null;
    mySeat = -1;
    setUrl('');
    game?.setRoom(homeRoom());
    ui.show('home');
  },
});

net.onOpen = () => {
  // reconnect / resume a seat, or follow a share link
  const s = session.get();
  if (s && (!pendingCode || pendingCode === s.code)) {
    net.send({ t: 'hello', token: s.token, code: s.code, name: ui.name });
  } else if (pendingCode) {
    net.send({ t: 'join', code: pendingCode, name: localStorage.getItem('bonk_name') || ui.name });
  } else if (wantedAction) {
    wantedAction();
  }
  wantedAction = null;
};
net.onReplaced = () => {
  room = null;
  game?.setRoom(homeRoom());
  ui.show('home');
  ui.homeError('This game is open in another tab — keep playing there');
};
let wasConnected = false;
net.onStatus = (ok) => {
  if (!ok && wasConnected && room) ui.toast('Reconnecting…', 4000);
  if (ok && wasConnected && room) ui.toast('Back on the ice!');
  if (ok) wasConnected = true;
};

net.on((m) => {
  switch (m.t) {
    case 'welcome':
      mySeat = m.seat;
      session.set(m.code, m.token);
      pendingCode = '';
      if (!OFFLINE) setUrl(m.code);
      ui.mySeat = mySeat;
      if (game) game.mySeat = mySeat;
      break;
    case 'room':
      room = m.room;
      game?.setRoom(m.room);
      // while a resolve is still playing, the HUD keeps showing the pre-resolve state so the
      // scoreboard/banners never spoil who falls; it catches up when playback finishes
      if (game?.playing && m.room.phase !== 'lobby') { deferredRoom = m.room; break; }
      applyRoomUi(m.room);
      break;
    case 'reveal':
      game?.reveal(m.data, m.playAt);
      break;
    case 'replay':
      replayData = m.data;
      if (room?.phase === 'seriesEnd' && !game?.playing) startReplay();
      break;
    case 'error':
      if (m.msg === 'seat-expired' || m.msg === 'no-room') {
        const hadSession = session.get();
        session.clear();
        if (pendingCode && m.msg === 'seat-expired') { net.send({ t: 'join', code: pendingCode, name: ui.name }); return; }
        if (hadSession && pendingCode === '' && m.msg === 'no-room') { ui.show('home'); return; }
        setUrl('');
        ui.show('home');
        ui.homeError(m.msg === 'no-room' ? `No room called ${pendingCode || 'that'} — it may have ended` : 'Your seat expired');
        pendingCode = '';
      } else if (m.msg === 'busy') {
        ui.homeError('Server is busy — try again in a moment');
      } else if (m.msg === 'room-full') {
        ui.show('home');
        ui.homeError('That room is full (8 penguins max)');
      }
      break;
  }
});

let deferredRoom: RoomView | null = null;
let lastPhase = '';
function applyRoomUi(r: RoomView): void {
  deferredRoom = null;
  // play funnel: a game really started / was played to the end (once per page load each)
  if (r.phase !== lastPhase) {
    if (r.phase === 'plan' && r.match === 1 && r.round === 1) { track('game-started', true); track(r.public ? 'game-started-public' : 'game-started-private', true); }
    if (r.phase === 'seriesEnd' && lastPhase && lastPhase !== 'seriesEnd') track('game-finished', true);
    if (r.phase === 'plan' && r.players.filter((p) => !p.bot).length >= 2) track('played-with-people', true);
    lastPhase = r.phase;
  }
  ui.setRoom(r);
  if (r.phase === 'seriesEnd' && replayData && game && !game.playing) startReplay();
}

function startReplay(): void {
  const r = replayData;
  replayData = null;
  if (!r || !game) { ui.replayEnd(); return; }
  ui.replayStart(r.title);
  game.playReplay(r, () => ui.replayEnd());
}

// in-game feed
function onGameEvent(type: string, data?: unknown): void {
  if (!room) return;
  const find = (s: number) => room!.players.find((p) => p.seat === s);
  if (type === 'splash') {
    const e = data as Extract<SimEvent, { type: 'splash' }>;
    if (room.phase === 'seriesEnd') return;
    if (e.by >= 0 && e.by !== e.a) ui.koMessage(find(e.a), find(e.by), 'ko');
    else ui.koMessage(find(e.a), undefined, 'self');
    if (e.a === mySeat) { navigator.vibrate?.(120); ui.callout('SPLASH!', 'You\'re a seal now — bonk someone in to climb back on'); }
  }
  if (type === 'hit') {
    const e = data as Extract<SimEvent, { type: 'hit' }>;
    if ((e.a === mySeat || e.b === mySeat) && e.power > 1.5) navigator.vibrate?.(30);
  }
  if (type === 'resolved') {
    const r = data as import('../shared/protocol').ResolvePayload;
    if (deferredRoom) queueMicrotask(() => { if (deferredRoom && game && !game.playing) applyRoomUi(deferredRoom); });
    for (const c of r.crackFalls) ui.koMessage(find(c.seat), undefined, 'crack');
    for (const j of r.rejoin) { ui.koMessage(find(j.seat), undefined, 'rejoin'); if (j.seat === mySeat) ui.callout('BACK ON!', 'Nice bonk, you climbed back onto the ice'); }
    if (r.crackFalls.some((c) => c.seat === mySeat)) ui.callout('CRACK!', 'The ice broke under you — you\'re a seal now');
  }
}

/** The home screen's floe: three idle penguins (no names) so the world is never empty. */
function homeRoom(): RoomView {
  const demo = (seat: number, color: number) => ({ seat, name: '', color, bot: true, connected: true, host: false, wins: 0, kos: 0, state: 'penguin' as const, x: 0, y: 0, heavy: false, locked: false });
  return { code: '', phase: 'lobby', phaseEndsAt: 0, round: 0, match: 0, players: [demo(100, 0), demo(101, 3), demo(102, 1)], floe: [], crack: null, fish: [], lastWinner: -1, seriesWinner: -1, planMs: 4000, public: false };
}

async function boot(): Promise<void> {
  const models = await loadModels((f) => ui.progress(f));
  game = new Game(canvas, models);
  game.mySeat = mySeat;
  game.serverNow = () => net.serverNow();
  game.onAim = (a) => net.send({ t: 'aim', ...a });
  game.onEvent = onGameEvent;
  if (room) game.setRoom(room);
  else game.setRoom(homeRoom());
  game.warmUp();
  const loading = document.querySelector('.loading') as HTMLElement;
  if (!room && !pendingCode && !session.get()) ui.show('home');
  else if (room) ui.setRoom(room);
  if (DEBUG && params.has('lab')) labScene(game);
  loading.style.opacity = '0';
  setTimeout(() => loading.classList.add('hidden'), 400);
  loop();
}

let last = performance.now();
let slowFrames = 0;
let knownPrograms = 0;
let fpsAccum = 0, fpsFrames = 0;
const stats = { fps: 0, drawCalls: 0, triangles: 0, frameMs: 0, pixelRatio: 1, cpuMs: 0, cpuMax: 0 };
function loop(): void {
  requestAnimationFrame(loop);
  const now = performance.now();
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!game) return;
  const c0 = performance.now();
  // home/lobby panels cover the top and bottom: lift the floe into the gap between them (portrait)
  const scr = ui.current;
  const portrait = window.innerHeight > window.innerWidth, shortLand = !portrait && window.innerHeight < 540;
  // in a match the top bar + scoreboard are taller than the bottom prompt: nudge the floe down a touch
  game.stage.framingY = portrait ? (scr === 'home' ? 0.1 : scr === 'lobby' ? 0.14 : scr === 'hud' ? -0.05 : 0) : !shortLand && scr === 'home' ? 0.16 : 0;
  // landscape phone: the HUD is a column on the left, so slide the floe right into the free space
  const wideLobby = !portrait && !shortLand && scr === 'lobby' && window.innerWidth / window.innerHeight >= 4 / 3;
  // wide lobby: panels are a column on the left (6vw + 420px), so centre the floe in the rest
  game.stage.framingX = shortLand && scr === 'hud' ? -0.11 : wideLobby ? -(0.06 * window.innerWidth + Math.min(420, 0.46 * window.innerWidth)) / (2 * window.innerWidth) : 0;
  if (shortLand && scr === 'hud') game.stage.framingY = -0.04;
  // soundtrack: calm on menus, full groove in a match, busier as penguins drop, ducked under a resolve
  if (sfx.music) {
    let intensity = 0;
    if (room && scr === 'hud') {
      let pens = 0;
      for (let i = 0; i < room.players.length; i++) if (room.players[i].state === 'penguin') pens++;
      const n = room.players.length;
      intensity = Math.max(n > 2 ? 1 - (pens - 1) / (n - 1) : 0, Math.min(1, room.round / 14));
    }
    sfx.music.want(scr === 'hud' ? 'game' : scr === 'loading' ? 'off' : 'menu', game.playing || room?.phase === 'matchEnd' || scr === 'series', intensity);
  }
  game.update(dt);
  const c1 = performance.now();
  game.render();
  const c2 = performance.now();
  let locked = !!game.myAim;
  if (room) for (let i = 0; i < room.players.length; i++) if (room.players[i].seat === mySeat && room.players[i].locked) locked = true;
  ui.frame(net.serverNow(), game.playing, game.aimingPower, locked, game.canAim());
  const cpu = performance.now() - c0;
  stats.cpuMs = stats.cpuMs * 0.95 + cpu * 0.05;
  if (cpu > stats.cpuMax) stats.cpuMax = cpu;
  // adaptive resolution: if we can't hold ~45fps, drop the pixel ratio a notch
  fpsAccum += dt; fpsFrames++;
  if (fpsAccum >= 1) {
    stats.fps = fpsFrames / fpsAccum;
    fpsAccum = 0; fpsFrames = 0;
    if (stats.fps < 45 && game.stage.maxPixelRatio > 1) {
      if (++slowFrames >= 2) { game.stage.maxPixelRatio = Math.max(1, game.stage.maxPixelRatio - 0.5); game.stage.resize(); slowFrames = 0; }
    } else slowFrames = 0;
  }
  const info = game.stage.renderer.info.render;
  if (DEBUG) { const pr = game.stage.renderer.info.programs ?? []; if (pr.length !== knownPrograms) { if (knownPrograms) console.warn('long new programs', pr.slice(knownPrograms).map((x) => x.name + ':' + (x as unknown as { cacheKey: string }).cacheKey.slice(0, 160)).join(' || ')); knownPrograms = pr.length; } }
  if (cpu > 50 && DEBUG) console.warn('long frame', cpu.toFixed(0), 'ms', room?.phase, game.playing, 'update', (c1 - c0).toFixed(0), 'render', (c2 - c1).toFixed(0), 'programs', game.stage.renderer.info.programs?.length, 'textures', game.stage.renderer.info.memory.textures);
  stats.drawCalls = info.calls; stats.triangles = info.triangles; stats.frameMs = dt * 1000; stats.pixelRatio = game.stage.renderer.getPixelRatio();
}

document.addEventListener('visibilitychange', () => { last = performance.now(); });
window.addEventListener('pointerdown', () => sfx.unlock(), { once: true });

if (!(DEBUG && params.has('lab'))) net.connect();
void boot();

// ---------- test hooks (only with ?debug) ----------
if (DEBUG) {
  (window as unknown as { __renderMusic: unknown }).__renderMusic = async (mode: 'menu' | 'game', secs: number, intensity: number) => {
    const { Music } = await import('./music');
    const data = await Music.render(mode, secs, intensity);
    // 16-bit PCM WAV as base64
    const n = data.length, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
    const w = (o: number, str: string) => { for (let k = 0; k < str.length; k++) v.setUint8(o + k, str.charCodeAt(k)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 44100, true); v.setUint32(28, 88200, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
    let peak = 0;
    for (let k = 0; k < n; k++) { const x = Math.max(-1, Math.min(1, data[k])); peak = Math.max(peak, Math.abs(x)); v.setInt16(44 + k * 2, x * 32767, true); }
    let bin = '';
    const bytes = new Uint8Array(buf);
    for (let k = 0; k < bytes.length; k += 0x8000) bin += String.fromCharCode(...bytes.subarray(k, k + 0x8000));
    return { wav: btoa(bin), peak };
  };
}
if (DEBUG) {
  const metrics = { decisions: [] as { lockedAt: number; nextPlanAt: number }[], lockedAt: 0 };
  let lastPhase = '';
  net.on((m) => {
    if (m.t !== 'room') return;
    if (m.room.phase === 'plan' && lastPhase !== 'plan' && metrics.lockedAt) {
      metrics.decisions.push({ lockedAt: metrics.lockedAt, nextPlanAt: performance.now() });
      metrics.lockedAt = 0;
    }
    lastPhase = m.room.phase;
  });
  const autoAim = () => {
    if (!game || !room || !game.canAim()) return false;
    const me = room.players.find((p) => p.seat === mySeat)!;
    const world = {
      floe: room.floe, crack: room.crack,
      penguins: room.players.filter((p) => p.state === 'penguin').map((p) => ({ seat: p.seat, x: p.x, y: p.y, mass: p.heavy ? FISH_MASS : 1, aim: null })),
      seals: room.players.filter((p) => p.state === 'seal').map((p) => ({ seat: p.seat, x: p.x, y: p.y })),
      fish: room.fish,
    };
    const rng = makeRng((Math.random() * 1e9) | 0);
    let a: { kind: 'slide' | 'snow' | 'bump'; x: number; y: number; ang: number };
    if (me.state === 'penguin') {
      const p = planPenguin(world, mySeat, 'charger', rng);
      a = { kind: 'slide', x: p?.x ?? 0, y: p?.y ?? 0, ang: 0 };
    } else {
      const s = planSeal(world, mySeat, rng);
      a = s?.kind === 'bump' ? { kind: 'bump', x: 0, y: 0, ang: s.ang } : { kind: 'snow', x: s?.x ?? 0.5, y: s?.y ?? 0, ang: 0 };
    }
    game.myAim = { seat: mySeat, ...a };
    net.send({ t: 'aim', ...a });
    metrics.lockedAt = performance.now();
    return true;
  };
  (window as unknown as { __game: unknown }).__game = {
    get room() { return room; },
    get mySeat() { return mySeat; },
    get ready() { return !!game; },
    get playing() { return game?.playing ?? false; },
    get stats() { return stats; },
    get game() { return game; },
    metrics,
    autoAim,
    send: (m: unknown) => net.send(m as never),
    canAim: () => game?.canAim() ?? false,
    worldToScreen: (x: number, z: number) => {
      if (!game) return null;
      const v = new (game.stage.camera.position.constructor as { new(x: number, y: number, z: number): import('three').Vector3 })(x, 0.25, z);
      const out = { x: 0, y: 0 };
      const p = v.project(game.stage.camera);
      out.x = (p.x * 0.5 + 0.5) * game.stage.width;
      out.y = (-p.y * 0.5 + 0.5) * game.stage.height;
      return out;
    },
  };
}

/** ?lab — a static art-review scene with every actor state, no server needed. */
function labScene(g: Game): void {
  const floe: number[] = [];
  for (let i = 0; i < 36; i++) { const a = (i / 36) * Math.PI * 2; floe.push(Math.cos(a) * 3.2, Math.sin(a) * 3.2); }
  mySeat = 0;
  g.mySeat = 0;
  const pl = (seat: number, state: 'penguin' | 'seal', x: number, y: number, heavy = false) => ({
    seat, name: ['Admiral Wobble', 'Pebble', 'Mochi', 'Biscuit', 'Noodle', 'Pickle'][seat], color: seat, bot: seat > 0, connected: true, host: seat === 0,
    wins: seat % 3, kos: seat, state, x, y, heavy, locked: seat % 2 === 1,
  });
  const fake: RoomView = {
    code: 'LABS', phase: 'plan', phaseEndsAt: Date.now() + 1e9, round: 3, match: 1,
    players: [pl(0, 'penguin', -1, 0.8), pl(1, 'penguin', 1.2, 0.6, true), pl(2, 'penguin', 0, -1.4), pl(3, 'seal', 3.9, 0), pl(4, 'seal', -2.8, -2.8), pl(5, 'penguin', -1.6, -1.2)],
    floe, crack: { nx: 0.2, ny: 0.98, d: 2.0 }, fish: [{ id: 1, x: 1.4, y: -1.2 }], lastWinner: -1, seriesWinner: -1, planMs: 4000, public: false,
  };
  room = fake;
  g.setRoom(fake);
  ui.mySeat = 0;
  ui.setRoom(fake);
  if (params.has('fx')) setInterval(() => { g.vfx.splash(3.9, 0.6, 5); g.vfx.impact(0.1, g.floe.topY, -0.4, 4, '#ff5a4e'); g.stage.addTrauma(0.3); }, 2500);
  const z = params.get('lab');
  if (z) { const [x, y, r] = z.split(',').map(Number); setTimeout(() => g.stage.setFloeBounds(x, y, r, true), 50); }
}

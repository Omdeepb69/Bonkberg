// DOM overlay: home, lobby, HUD, banners, series end.
import { MAX_MATCHES, MAX_NAME, MAX_PLAYERS, MATCH_WINS_TO_TAKE, PLAN_CHOICES, PLAYER_COLORS } from '../shared/constants';
import { fullscreen } from './fullscreen';
import type { PlayerView, RoomView } from '../shared/protocol';
import { sfx } from './audio';
import { OFFLINE } from './mode';
import { track } from './analytics';

const NAME_A = ['Captain', 'Sir', 'Lil', 'Big', 'Count', 'Professor', 'Admiral', 'Tiny', 'Duke', 'Mega'];
const NAME_B = ['Flipper', 'Waddle', 'Sardine', 'Puddle', 'Snowball', 'Floe', 'Herring', 'Wobble', 'Slush', 'Bonk'];

const ICON_EYE = '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" fill="#fff" stroke="#0f3442" stroke-width="2.2" stroke-linejoin="round"/><circle cx="12" cy="12" r="3.6" fill="#0f3442"/></svg>';

export function randomName(): string {
  return `${NAME_A[Math.floor(Math.random() * NAME_A.length)]} ${NAME_B[Math.floor(Math.random() * NAME_B.length)]}`;
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** The player's penguin as a flat icon: beanie in their colour, same look as the 3D penguin. */
export function penguinIcon(color: string, cls = 'peng'): string {
  return `<svg class="${cls}" viewBox="0 0 40 40" aria-hidden="true">
    <ellipse cx="20" cy="23.5" rx="15" ry="15" fill="#1b2630"/>
    <ellipse cx="20" cy="27.5" rx="11.2" ry="10.2" fill="#f4fbff"/>
    <path d="M5.6 19.5C5.6 11.4 12 6.8 20 6.8s14.4 4.6 14.4 12.7z" fill="${color}"/>
    <rect x="5.2" y="17.2" width="29.6" height="4.6" rx="2.3" fill="${color}"/>
    <rect x="5.2" y="19.6" width="29.6" height="2.2" rx="1.1" fill="rgba(0,0,0,0.18)"/>
    <circle cx="20" cy="6" r="3.7" fill="#fff"/>
    <circle cx="15" cy="26" r="2.7" fill="#1b2630"/><circle cx="25" cy="26" r="2.7" fill="#1b2630"/>
    <circle cx="15.9" cy="25" r="1" fill="#fff"/><circle cx="25.9" cy="25" r="1" fill="#fff"/>
    <path d="M17.2 29.6h5.6L20 33z" fill="#ffa62b"/>
  </svg>`;
}

const ICON_MENU = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M5 7h14M5 12h14M5 17h14"/></svg>';
const ICON_DICE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="4"/><circle cx="9" cy="9" r="1.4" fill="currentColor" stroke="none"/><circle cx="15" cy="15" r="1.4" fill="currentColor" stroke="none"/><circle cx="15" cy="9" r="1.4" fill="currentColor" stroke="none"/><circle cx="9" cy="15" r="1.4" fill="currentColor" stroke="none"/></svg>';
const ICON_CROWN = '<svg class="crown" viewBox="0 0 40 26" aria-hidden="true"><path d="M3 22L5 6l9 8 6-12 6 12 9-8 2 16z" fill="#ffc83d" stroke="#e08a00" stroke-width="2.4" stroke-linejoin="round"/><circle cx="20" cy="15" r="2.6" fill="#ff5a4e"/></svg>';
const ICON_FISH = '<svg viewBox="0 0 24 14" aria-hidden="true"><path d="M2 7c3-5 10-6 15-1l5-4v10l-5-4C12 13 5 12 2 7z"/></svg>';

export interface UiHandlers {
  create(name: string): void;
  quick(name: string): void;
  join(code: string, name: string): void;
  addBot(): void;
  removeBot(): void;
  start(): void;
  setPlan(ms: number): void;
  playAgain(): void;
  leave(): void;
  hold(): void;
  toggleMute(): void;
  toggleMusic(): void;
}

export class Ui {
  private root: HTMLElement;
  private layers: Record<string, HTMLElement> = {};
  private room: RoomView | null = null;
  mySeat = -1;
  current = '';
  private h: UiHandlers;
  private timerEl!: HTMLElement;
  private timerWrap!: HTMLElement;
  private ringEl!: SVGCircleElement;
  private roundEl!: HTMLElement;
  private promptEl!: HTMLElement;
  private powerEl!: HTMLElement;
  private holdBtn!: HTMLButtonElement;
  private scoresEl!: HTMLElement;
  private kofeed!: HTMLElement;
  private matchEl!: HTMLElement;
  private lastMatch = '';
  private lastCount = '';
  private bannerEl!: HTMLElement;
  private menuEl!: HTMLElement;
  private lastTimer = '';
  private lastRing = -1;
  private lastRound = '';
  private lastHold = false;
  private lastPower = -1;
  private lastPrompt = '\u0000';
  private lastPromptCls = '';
  private toastTimer = 0;
  private calloutTimer = 0;
  private replayActive = false;
  private lastBannerKey = '';
  private planDur = 4;

  constructor(root: HTMLElement, h: UiHandlers) {
    this.root = root;
    this.h = h;
    root.innerHTML = '';
    this.buildLoading();
    this.buildHome();
    this.buildLobby();
    this.buildHud();
    this.buildSeries();
    this.buildCorner();
    this.show('loading');
  }

  private layer(name: string, cls: string): HTMLElement {
    const el = document.createElement('div');
    el.className = `layer ${cls} hidden`;
    this.root.appendChild(el);
    this.layers[name] = el;
    return el;
  }

  show(name: string): void {
    if (name === this.current) return;
    this.current = name;
    for (const [k, el] of Object.entries(this.layers)) el.classList.toggle('hidden', k !== name && !(k === 'corner' && name === 'hud'));
    this.closeMenu();
    if (name === 'home') this.syncMuteLabel();
  }

  // ---------- loading ----------
  private buildLoading(): void {
    const el = this.layer('loading', 'loading');
    el.innerHTML = `<div style="text-align:center"><h1 class="logo">Bonk<span class="b2">berg</span></h1><div class="bar"><i></i></div></div>`;
  }
  progress(f: number): void {
    (this.layers.loading.querySelector('.bar i') as HTMLElement).style.width = `${Math.round(f * 100)}%`;
  }

  // ---------- home ----------
  private buildHome(): void {
    const el = this.layer('home', 'home');
    const saved = localStorage.getItem('bonk_name') || randomName();
    el.innerHTML = `
      <div class="top"><h1 class="logo">Bonk<span class="b2">berg</span></h1>
      <p class="tagline">Fling your penguin. Bonk your friends into the sea.</p></div>
      <div class="card block interactive">
        <div><p class="field-label">Your penguin</p>
          <div class="name-row"><input class="name-input" maxlength="${MAX_NAME}" value="${esc(saved)}" autocomplete="off" spellcheck="false" /><button class="btn icon dice" data-a="dice" aria-label="Random name">${ICON_DICE}</button></div></div>
        <button class="btn go big" data-a="${OFFLINE ? 'create' : 'quick'}">${OFFLINE ? 'Play vs bots' : 'Quick play'}</button>
        ${OFFLINE ? '' : '<button class="btn" data-a="create">Room for friends</button>'}
        <div class="or${OFFLINE ? ' hidden' : ''}"><span>or join with a code</span></div>
        <div class="row${OFFLINE ? ' hidden' : ''}"><input class="code-input" maxlength="4" placeholder="CODE" autocomplete="off" spellcheck="false" inputmode="text" /><button class="btn" data-a="join" style="flex:0 0 auto">Join</button></div>
        ${OFFLINE ? '<p class="offline-note">This copy runs in your browser against bots. Online rooms with friends need the Bonkberg server.</p>' : ''}
        <p class="err"></p>
      </div>
      <div class="home-foot interactive"><button class="pill" data-a="hmute"></button><button class="pill" data-a="hmusic"></button><button class="credits-link" data-a="credits">Credits</button></div>`;
    const nameIn = el.querySelector('.name-input') as HTMLInputElement;
    const codeIn = el.querySelector('.code-input') as HTMLInputElement;
    const name = () => {
      const n = nameIn.value.trim().slice(0, MAX_NAME) || randomName();
      localStorage.setItem('bonk_name', n);
      return n;
    };
    codeIn.addEventListener('input', () => { codeIn.value = codeIn.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4); });
    el.addEventListener('click', (e) => {
      const a = (e.target as HTMLElement).closest('[data-a]')?.getAttribute('data-a');
      if (!a) return;
      sfx.unlock();
      sfx.click();
      if (a === 'dice') {
        nameIn.value = randomName();
        const d = el.querySelector('.dice') as HTMLElement;
        d.classList.remove('roll'); void d.offsetWidth; d.classList.add('roll');
      }
      if (a === 'create' || a === 'join' || a === 'quick') fullscreen.auto();
      if (a === 'create') this.h.create(name());
      if (a === 'quick') this.h.quick(name());
      if (a === 'join') {
        if (codeIn.value.length !== 4) { this.homeError('Room codes have 4 letters'); return; }
        this.h.join(codeIn.value, name());
      }
      if (a === 'credits') this.credits();
      if (a === 'hmute') { this.h.toggleMute(); this.syncMuteLabel(); }
      if (a === 'hmusic') { this.h.toggleMusic(); this.syncMuteLabel(); }
    });
    codeIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') (el.querySelector('[data-a=join]') as HTMLButtonElement).click(); });
  }
  homeError(msg: string): void {
    (this.layers.home.querySelector('.err') as HTMLElement).textContent = msg;
  }
  prefillCode(code: string): void {
    (this.layers.home.querySelector('.code-input') as HTMLInputElement).value = code;
  }
  get name(): string {
    return (this.layers.home.querySelector('.name-input') as HTMLInputElement).value.trim() || randomName();
  }

  // ---------- lobby ----------
  private buildLobby(): void {
    const el = this.layer('lobby', 'lobby');
    el.innerHTML = `
      <div class="codecard block interactive">
        <div class="code-side"><p class="field-label">${OFFLINE ? 'Practice floe' : 'Room code'}</p><div class="code-big"></div></div>
        ${OFFLINE ? '' : '<button class="btn go" data-a="invite">Invite <br>friends</button>'}
      </div>
      <div class="lobby-bottom interactive">
        <div class="players block"><div class="plist"></div><p class="pcount"></p></div>
        <div class="settings block"><span class="field-label">Aim timer</span><div class="seg">${PLAN_CHOICES.map((ms) => `<button class="segb" data-a="plan" data-ms="${ms}">${ms / 1000}s</button>`).join('')}</div></div>
        <div class="row host-only"><button class="btn small" data-a="addBot">+ Add bot</button><button class="btn small" data-a="removeBot">− Bot</button></div>
        <button class="btn go big host-only" data-a="start">Start!</button>
        <p class="hint guest-only">Waiting for the host to start…</p>
        <div class="pub-start block hidden"><b class="pub-n"></b><span>Public game · new players can still hop in</span></div>
        <button class="btn small ghost" data-a="leave">Leave room</button>
      </div>`;
    el.addEventListener('click', (e) => {
      const a = (e.target as HTMLElement).closest('[data-a]')?.getAttribute('data-a');
      if (!a) return;
      sfx.unlock();
      sfx.click();
      if (a === 'invite') { track('invite-shared'); void this.invite(); }
      if (a === 'plan') this.h.setPlan(Number((e.target as HTMLElement).closest('[data-ms]')!.getAttribute('data-ms')));
      if (a === 'addBot') this.h.addBot();
      if (a === 'removeBot') this.h.removeBot();
      if (a === 'start') { fullscreen.auto(); this.h.start(); }
      if (a === 'leave') this.h.leave();
    });
  }

  private async invite(): Promise<void> {
    if (!this.room) return;
    // embedded copies (itch.io) share the main site's link: same server, so the room is there too
    const base = import.meta.env.VITE_SHARE_URL || `${location.origin}${location.pathname}`;
    const url = `${base}?r=${this.room.code}`;
    const text = `Come bonk me off the ice! Room ${this.room.code}`;
    if (navigator.share && window.isSecureContext) {
      try { await navigator.share({ title: 'Bonkberg', text, url }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
    }
    if (await copyText(url)) this.toast('Link copied — paste it to your friends');
    else this.toast(url, 6000);
  }

  private renderLobby(room: RoomView): void {
    const el = this.layers.lobby;
    (el.querySelector('.code-big') as HTMLElement).textContent = room.code;
    const me = room.players.find((p) => p.seat === this.mySeat);
    const pub = room.public;
    const host = !!me?.host && !pub;
    (el.querySelector('.code-side .field-label') as HTMLElement).textContent = OFFLINE ? 'Practice floe' : pub ? 'Public room' : 'Room code';
    el.querySelector('.settings')!.classList.toggle('hidden', pub);
    el.querySelector('.pub-start')!.classList.toggle('hidden', !pub);
    el.querySelectorAll('.host-only').forEach((x) => x.classList.toggle('hidden', !host));
    el.querySelectorAll('.guest-only').forEach((x) => x.classList.toggle('hidden', host || pub));
    const startBtn = el.querySelector('[data-a=start]') as HTMLButtonElement;
    startBtn.disabled = room.players.length < 2;
    startBtn.textContent = room.players.length < 2 ? 'Add a bot or a friend' : `Start! · ${room.players.length} penguins`;
    (el.querySelector('[data-a=addBot]') as HTMLButtonElement).disabled = room.players.length >= MAX_PLAYERS;
    el.querySelectorAll<HTMLButtonElement>('.segb').forEach((b) => {
      b.classList.toggle('on', Number(b.dataset.ms) === room.planMs);
      b.disabled = !host;
    });
    el.querySelector('.settings')!.classList.toggle('guest', !host);
    (el.querySelector('[data-a=removeBot]') as HTMLButtonElement).disabled = !room.players.some((p) => p.bot);
    (el.querySelector('.plist') as HTMLElement).innerHTML = room.players.map((p) => {
      const tag = p.seat === this.mySeat ? 'you' : p.bot ? 'bot' : !p.connected ? 'away' : p.host ? 'host' : '';
      return `<div class="pchip${p.seat === this.mySeat ? ' me' : ''}">${penguinIcon(PLAYER_COLORS[p.color])}<span class="nm">${esc(p.name)}</span>${tag ? `<span class="tag ${tag}">${tag}</span>` : ''}</div>`;
    }).join('');
    const free = MAX_PLAYERS - room.players.length;
    (el.querySelector('.pcount') as HTMLElement).textContent = free > 0 ? `${room.players.length} of ${MAX_PLAYERS} · room for ${free} more` : 'Full floe!';
  }

  // ---------- HUD ----------
  private buildHud(): void {
    const el = this.layer('hud', 'hud');
    el.innerHTML = `
      <div class="hud-top">
        <div class="topbar block">
          <div class="timer-wrap idle">
            <div class="tring"><svg viewBox="0 0 64 64"><circle class="bg" cx="32" cy="32" r="27"/><circle class="fg" cx="32" cy="32" r="27" pathLength="100"/></svg><div class="timer"></div></div>
          </div>
          <div class="round-label"><b class="rnd"></b><small class="mt"></small></div>
        </div>
        <div class="scores"></div>
        <div class="kofeed"></div>
      </div>
      <div class="banner-wrap"><div class="banner hidden"></div></div>
      <div class="hud-bottom">
        <div class="power hidden"><i></i></div>
        <div class="act-row"><div class="prompt hidden"></div><button class="btn small interactive hold hidden">Hold still</button></div>
      </div>`;
    this.timerEl = el.querySelector('.timer')!;
    this.timerWrap = el.querySelector('.timer-wrap')!;
    this.ringEl = el.querySelector('.tring .fg')!;
    this.roundEl = el.querySelector('.rnd')!;
    this.matchEl = el.querySelector('.mt')!;
    this.promptEl = el.querySelector('.prompt')!;
    this.powerEl = el.querySelector('.power')!;
    this.holdBtn = el.querySelector('.hold')!;
    this.scoresEl = el.querySelector('.scores')!;
    this.kofeed = el.querySelector('.kofeed')!;
    this.bannerEl = el.querySelector('.banner')!;
    this.holdBtn.addEventListener('click', () => { sfx.click(); this.h.hold(); });
  }

  private renderScores(room: RoomView): void {
    this.scoresEl.innerHTML = room.players.map((p) => {
      const pips = Array.from({ length: MATCH_WINS_TO_TAKE }, (_, i) => `<i class="${i < p.wins ? 'on' : ''}"></i>`).join('');
      const cls = ['schip', p.state === 'seal' ? 'seal' : '', p.state === 'out' ? 'out' : '', p.locked && room.phase === 'plan' ? 'locked' : '', p.seat === this.mySeat ? 'me' : ''].join(' ');
      return `<div class="${cls}">${penguinIcon(PLAYER_COLORS[p.color])}<span class="sn"><span class="nm">${p.seat === this.mySeat ? 'You' : esc(p.name)}</span><span class="w">${pips}</span></span></div>`;
    }).join('');
  }

  koMessage(victim: PlayerView | undefined, by: PlayerView | undefined, kind: 'ko' | 'self' | 'crack' | 'rejoin'): void {
    if (!victim) return;
    const v = `<span class="c" style="color:${PLAYER_COLORS[victim.color]}">${esc(victim.name)}</span>`;
    const b = by ? `<span class="c" style="color:${PLAYER_COLORS[by.color]}">${esc(by.name)}</span>` : '';
    const msg = kind === 'ko' ? `${b} bonked ${v}!` : kind === 'self' ? `${v} slid right off!` : kind === 'crack' ? `${v} went down with the ice!` : `${v} climbed back on!`;
    const icon = penguinIcon(PLAYER_COLORS[(kind === 'ko' && by ? by : victim).color], 'peng ko-ic');
    const d = document.createElement('div');
    d.className = `ko ${kind}`;
    d.innerHTML = `${icon}<span>${msg}</span>`;
    this.kofeed.appendChild(d);
    setTimeout(() => d.remove(), 2700);
    while (this.kofeed.children.length > 2) this.kofeed.firstChild?.remove();
  }

  private banner(text: string, sub: string, color: string, icon = ''): void {
    this.bannerEl.innerHTML = `${icon}<span class="bt">${text}</span><small>${sub}</small>`;
    this.bannerEl.style.color = color;
    this.bannerEl.classList.remove('hidden');
    // restart animation
    this.bannerEl.style.animation = 'none';
    void this.bannerEl.offsetWidth;
    this.bannerEl.style.animation = '';
  }

  /** A short personal callout (uses the banner slot) that clears itself. */
  callout(title: string, sub: string): void {
    this.banner(title, sub, '#ffffff');
    clearTimeout(this.calloutTimer);
    this.calloutTimer = window.setTimeout(() => this.hideBanner(), 1800);
  }

  hideBanner(): void {
    this.bannerEl.classList.add('hidden');
  }

  // ---------- series end ----------
  private buildSeries(): void {
    const el = this.layer('series', 'series');
    el.innerHTML = `
      <div class="replay-cap hidden"><span class="lbl">Bonk of the game</span><div class="ttl"></div></div>
      <div class="podium block interactive hidden"><h2></h2><div class="steps"></div><div class="rest"></div></div>
      <div class="actions interactive hidden">
        <button class="btn" data-a="leave">Leave</button>
        <button class="btn go big" data-a="again">Play again</button>
      </div>`;
    el.addEventListener('click', (e) => {
      const a = (e.target as HTMLElement).closest('[data-a]')?.getAttribute('data-a');
      if (!a) return;
      sfx.click();
      if (a === 'again') { fullscreen.auto(); this.h.playAgain(); }
      if (a === 'leave') this.h.leave();
    });
  }

  replayStart(title: string): void {
    this.replayActive = true;
    const el = this.layers.series;
    el.querySelector('.replay-cap')!.classList.remove('hidden');
    (el.querySelector('.replay-cap .ttl') as HTMLElement).textContent = title;
    el.querySelector('.podium')!.classList.add('hidden');
    el.querySelector('.actions')!.classList.add('hidden');
  }

  replayEnd(): void {
    this.replayActive = false;
    if (this.room) this.renderSeries(this.room);
  }

  private renderSeries(room: RoomView): void {
    const el = this.layers.series;
    if (this.replayActive) return;
    el.querySelector('.replay-cap')!.classList.add('hidden');
    el.querySelector('.podium')!.classList.remove('hidden');
    (el.querySelector('.actions') as HTMLElement).classList.remove('hidden');
    (el.querySelector('[data-a=again]') as HTMLButtonElement).disabled = room.public;
    const w = room.players.find((p) => p.seat === room.seriesWinner);
    const h2 = el.querySelector('.podium h2') as HTMLElement;
    h2.textContent = w ? `${w.name} rules the iceberg!` : 'Everyone got wet!';
    h2.style.color = w ? PLAYER_COLORS[w.color] : '';
    const ranked = [...room.players].sort((a, b) => b.wins - a.wins || b.kos - a.kos);
    const you = (p: PlayerView) => (p.seat === this.mySeat ? ' <em>you</em>' : '');
    const step = (p: PlayerView | undefined, place: number) => p
      ? `<div class="step s${place}">${p.seat === this.mySeat ? '<span class="youtag">you</span>' : ''}${place === 1 ? ICON_CROWN : ''}${penguinIcon(PLAYER_COLORS[p.color], 'peng big')}<div class="sn">${esc(p.name)}</div>
          <div class="ss"><b>${p.wins}</b> ${p.wins === 1 ? 'win' : 'wins'} · ${p.kos} bonks</div><div class="plinth" style="--c:${PLAYER_COLORS[p.color]}">${place}</div></div>`
      : `<div class="step s${place} empty"><div class="plinth">${place}</div></div>`;
    (el.querySelector('.steps') as HTMLElement).innerHTML = step(ranked[1], 2) + step(ranked[0], 1) + step(ranked[2], 3);
    const most = [...room.players].sort((a, b) => b.kos - a.kos)[0];
    (el.querySelector('.rest') as HTMLElement).innerHTML =
      ranked.slice(3).map((p, i) => `<div class="rrow"><span class="rk">${i + 4}</span>${penguinIcon(PLAYER_COLORS[p.color])}<span class="rn">${esc(p.name)}${you(p)}</span><span class="rs">${p.wins}W · ${p.kos} bonks</span></div>`).join('') +
      (most && most.kos > 0 ? `<div class="award"><span class="fish">${ICON_FISH}</span>Bonk machine: <b style="color:${PLAYER_COLORS[most.color]}">${esc(most.name)}</b> · ${most.kos} bonks</div>` : '');
  }

  // ---------- corner menu ----------
  private buildCorner(): void {
    const el = document.createElement('div');
    el.className = 'corner';
    el.innerHTML = `<button class="btn icon" data-a="menu" aria-label="Menu">${ICON_MENU}</button>
      <div class="menu block hidden"><button class="btn small" data-a="fs"></button><button class="btn small" data-a="mute"></button><button class="btn small" data-a="music"></button><button class="btn small danger" data-a="exit">Leave game</button></div>`;
    this.root.appendChild(el);
    this.layers.corner = el;
    this.menuEl = el.querySelector('.menu')!;
    this.syncMuteLabel();
    el.addEventListener('click', (e) => {
      const a = (e.target as HTMLElement).closest('[data-a]')?.getAttribute('data-a');
      sfx.unlock();
      if (a === 'menu') { sfx.click(); this.syncMuteLabel(); this.menuEl.classList.toggle('hidden'); }
      if (a === 'fs') { sfx.click(); void fullscreen.toggle().then(() => this.syncMuteLabel()); }
      if (a === 'mute') { this.h.toggleMute(); this.syncMuteLabel(); sfx.click(); }
      if (a === 'music') { this.h.toggleMusic(); this.syncMuteLabel(); sfx.click(); }
      if (a === 'exit') { this.closeMenu(); this.h.leave(); }
    });
    document.addEventListener('pointerdown', (e) => { if (!el.contains(e.target as Node)) this.closeMenu(); });
  }
  private syncMuteLabel(): void {
    const fs = this.menuEl.querySelector('[data-a=fs]') as HTMLElement;
    fs.classList.toggle('hidden', !fullscreen.supported);
    fs.textContent = fullscreen.active ? 'Exit full screen' : 'Full screen';
    (this.menuEl.querySelector('[data-a=mute]') as HTMLElement).textContent = sfx.muted ? 'Sound: off' : 'Sound: on';
    (this.menuEl.querySelector('[data-a=music]') as HTMLElement).textContent = sfx.musicOn ? 'Music: on' : 'Music: off';
    const hm = this.layers.home.querySelector('[data-a=hmute]') as HTMLElement, hu = this.layers.home.querySelector('[data-a=hmusic]') as HTMLElement;
    hm.textContent = sfx.muted ? 'Sound off' : 'Sound on';
    hm.classList.toggle('off', sfx.muted);
    hu.textContent = sfx.musicOn ? 'Music on' : 'Music off';
    hu.classList.toggle('off', !sfx.musicOn);
  }
  private closeMenu(): void {
    this.menuEl?.classList.add('hidden');
  }

  toast(msg: string, ms = 2200): void {
    let t = this.root.querySelector('.toast') as HTMLElement | null;
    if (!t) {
      t = document.createElement('div');
      t.className = 'toast interactive';
      this.root.appendChild(t);
    }
    t.textContent = msg;
    t.style.opacity = '1';
    t.style.userSelect = 'text';
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => { t!.style.opacity = '0'; }, ms);
  }

  credits(): void {
    const m = document.createElement('div');
    m.className = 'modal';
    m.innerHTML = `<div class="block"><h3>Credits</h3>
      <p>Game design, code, music, sounds and the ice: made for Bonkberg. Music and sounds are synthesized live in your browser.</p>
      <p><b>3D models</b> (CC0 1.0, public domain) via Poly Pizza:<br>
      Penguin — reshaped and repainted from “Bird” by Isa Lousberg<br>
      Fish by Kenney · Whale, Dolphin, Pine Tree with Snow, Bush Snow, Rock Snow by Quaternius</p>
      <p><b>Fonts</b> (SIL Open Font License): Lilita One by Juan Montoreano · Nunito by Vernon Adams et al.</p>
      <p>Engine: three.js (MIT).</p>
      <button class="btn" style="width:100%">Close</button></div>`;
    m.addEventListener('click', (e) => { if (e.target === m || (e.target as HTMLElement).tagName === 'BUTTON') m.remove(); });
    this.root.appendChild(m);
  }

  // ---------- per update ----------
  setRoom(room: RoomView): void {
    const prev = this.room;
    this.room = room;
    if (room.phase === 'plan' && (prev?.phase !== 'plan' || prev.round !== room.round)) this.planDur = Math.max(1, (room.planMs ?? 4000) / 1000);
    if (room.phase === 'lobby') { this.show('lobby'); this.renderLobby(room); return; }
    if (room.phase === 'seriesEnd') {
      this.show('series');
      this.renderSeries(room);
      if (prev?.phase !== 'seriesEnd') {
        const me = room.players.find((p) => p.seat === this.mySeat);
        if (room.seriesWinner === me?.seat) sfx.win(); else sfx.lose();
      }
      return;
    }
    if (this.current !== 'hud') this.show('hud');
    this.renderScores(room);
    if (room.phase === 'matchEnd') {
      const key = `${room.match}`;
      if (this.lastBannerKey !== key) {
        this.lastBannerKey = key;
        const w = room.players.find((p) => p.seat === room.lastWinner);
        if (w) this.banner(`${esc(w.name)} wins!`, `Match ${room.match} · ${w.wins} of ${MATCH_WINS_TO_TAKE}`, PLAYER_COLORS[w.color], penguinIcon(PLAYER_COLORS[w.color], 'peng banner-ic'));
        else this.banner('Splash!', 'Nobody stayed dry', '#ffffff');
        if (w && w.seat === this.mySeat) sfx.win();
      }
    } else if (room.phase === 'plan') this.hideBanner();
  }

  frame(serverNow: number, playing: boolean, aimPower: number, myLocked: boolean, canAim: boolean): void {
    const room = this.room;
    if (room?.public && (room.phase === 'lobby' || room.phase === 'seriesEnd')) {
      const left = Math.max(0, Math.ceil((room.phaseEndsAt - serverNow) / 1000));
      const txt = room.phase === 'lobby' ? (left > 0 ? `Starting in ${left}…` : 'Starting…') : left > 0 ? `Next game in ${left}` : 'Next game…';
      if (txt !== this.lastCount) {
        this.lastCount = txt;
        if (room.phase === 'lobby') (this.layers.lobby.querySelector('.pub-n') as HTMLElement).textContent = txt;
        else (this.layers.series.querySelector('[data-a=again]') as HTMLElement).textContent = txt;
      }
    } else if (room?.phase === 'seriesEnd' && this.lastCount) {
      this.lastCount = '';
      (this.layers.series.querySelector('[data-a=again]') as HTMLElement).textContent = 'Play again';
    }
    if (!room || room.phase === 'lobby' || room.phase === 'seriesEnd') return;
    let me: PlayerView | undefined;
    for (let i = 0; i < room.players.length; i++) if (room.players[i].seat === this.mySeat) me = room.players[i];
    let t = '';
    let frac = 0;
    if (room.phase === 'plan' && !playing) {
      const left = Math.max(0, (room.phaseEndsAt - serverNow) / 1000);
      t = String(Math.ceil(left));
      frac = Math.min(1, left / this.planDur);
    }
    if (t !== this.lastTimer) {
      const was = this.lastTimer;
      this.lastTimer = t;
      this.timerEl.innerHTML = t || ICON_EYE;
      this.timerWrap.classList.toggle('idle', !t);
      this.timerWrap.classList.toggle('urgent', t === '1');
      if (was && t) { this.timerEl.classList.remove('tick'); void this.timerEl.offsetWidth; this.timerEl.classList.add('tick'); }
    }
    const ring = Math.round(frac * 200);
    if (ring !== this.lastRing) {
      this.lastRing = ring;
      this.ringEl.style.strokeDashoffset = String(100 - ring / 2);
    }
    const rl = room.phase === 'plan' && !playing ? `Round ${room.round}` : room.phase === 'matchEnd' ? 'Match over' : 'Watch!';
    if (rl !== this.lastRound) { this.lastRound = rl; this.roundEl.textContent = rl; }
    const ml = `Match ${room.match} of ${MAX_MATCHES} · first to ${MATCH_WINS_TO_TAKE}`;
    if (ml !== this.lastMatch) { this.lastMatch = ml; this.matchEl.textContent = ml; }
    // prompt
    let prompt = '';
    let cls = 'prompt';
    if (room.phase === 'plan' && !playing && me) {
      if (myLocked) { prompt = 'Locked in ✓ waiting for the others'; cls += ' done'; }
      else if (me.state === 'penguin') prompt = me.heavy ? '<b>Heavy</b> from that fish! Drag back to fling' : 'Drag <b>back</b> anywhere to fling';
      else if (me.state === 'seal') { prompt = 'Seal! <b>Drag</b> = snowball · <b>tap ice</b> = tip it'; cls += ' seal'; }
    }
    if (prompt !== this.lastPrompt || cls !== this.lastPromptCls) {
      this.lastPrompt = prompt;
      this.lastPromptCls = cls;
      this.promptEl.className = cls + (prompt ? '' : ' hidden');
      this.promptEl.innerHTML = prompt;
    }
    const showHold = canAim && me?.state === 'penguin';
    if (showHold !== this.lastHold) { this.lastHold = showHold; this.holdBtn.classList.toggle('hidden', !showHold); }
    const pw = Math.round(aimPower * 100);
    if (pw !== this.lastPower) {
      this.lastPower = pw;
      this.powerEl.classList.toggle('hidden', pw <= 0);
      this.promptEl.parentElement!.classList.toggle('dragging', pw > 0);
      (this.powerEl.firstElementChild as HTMLElement).style.width = `${pw}%`;
    }
  }
}

async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    try { await navigator.clipboard.writeText(text); return true; } catch { /* fall through */ }
  }
  // plain-HTTP LAN fallback
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.top = '-1000px';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  ta.setSelectionRange(0, text.length);
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  ta.remove();
  return ok;
}

// Wire protocol (JSON over WebSocket).
import type { Crack, Poly } from './floe';
import type { SealAction, SimBodyInfo, SimEvent } from './sim';

export type Phase = 'lobby' | 'plan' | 'reveal' | 'resolve' | 'crack' | 'matchEnd' | 'seriesEnd';

export interface PlayerView {
  seat: number;
  name: string;
  color: number; // index into PLAYER_COLORS
  bot: boolean;
  connected: boolean;
  host: boolean;
  wins: number;
  kos: number;
  state: 'penguin' | 'seal' | 'out';
  x: number; y: number; // penguin pos (or seal pos in water)
  heavy: boolean; // ate a fish -> heavier this round
  locked: boolean; // has locked an aim this planning phase (no aim data!)
}

export interface FishView { id: number; x: number; y: number }

export interface RoomView {
  code: string;
  phase: Phase;
  phaseEndsAt: number; // server ms
  round: number;
  match: number;
  players: PlayerView[];
  floe: Poly;
  crack: Crack | null; // telegraphed next crack
  fish: FishView[];
  lastWinner: number; // seat of last match winner, -1 none
  seriesWinner: number;
  planMs: number; // aim time per round, chosen by the host
  /** Quick-play room: anyone can be matched in, games start and restart by themselves, no host controls. */
  public: boolean;
}

export interface Aim { seat: number; kind: 'slide' | 'snow' | 'bump'; x: number; y: number; ang: number }

export interface ResolvePayload {
  round: number;
  aims: Aim[];
  bodies: SimBodyInfo[];
  frames: number[];
  frameCount: number;
  duration: number;
  events: SimEvent[];
  crack: Crack | null; // crack applied after resolve
  newFloe: Poly;
  brokenPiece: Poly;
  crackFalls: { seat: number; x: number; y: number }[]; // penguins that drop with the broken piece
  rejoin: { seat: number; x: number; y: number }[]; // seals climbing back on
}

export interface ReplayPayload {
  victim: number;
  by: number;
  floe: Poly;
  bodies: SimBodyInfo[];
  frames: number[];
  frameCount: number;
  events: SimEvent[];
  aims: Aim[];
  title: string;
}

export type ClientMsg =
  | { t: 'hello'; name: string; token?: string; code?: string }
  | { t: 'create'; name: string }
  | { t: 'quick'; name: string }
  | { t: 'join'; code: string; name: string }
  | { t: 'addBot' }
  | { t: 'removeBot' }
  | { t: 'start' }
  | { t: 'settings'; planMs: number }
  | { t: 'aim'; kind: 'slide' | 'snow' | 'bump'; x: number; y: number; ang: number }
  | { t: 'playAgain' }
  | { t: 'leave' }
  | { t: 'ping'; c: number };

export type ServerMsg =
  | { t: 'welcome'; seat: number; token: string; code: string; now: number }
  | { t: 'room'; room: RoomView; now: number }
  | { t: 'reveal'; data: ResolvePayload; now: number; playAt: number }
  | { t: 'replay'; data: ReplayPayload | null; now: number }
  | { t: 'error'; msg: string }
  | { t: 'pong'; c: number; now: number };

export type { SealAction };

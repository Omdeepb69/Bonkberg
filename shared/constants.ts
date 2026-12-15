// Tunables shared by server sim, bots and client playback.
export const SIM_HZ = 120;
export const SIM_DT = 1 / SIM_HZ;
export const SAMPLE_EVERY = 4; // 30 Hz samples sent to clients
export const SAMPLE_DT = SIM_DT * SAMPLE_EVERY;

export const PENGUIN_R = 0.56;
export const SNOWBALL_R = 0.2;
export const FISH_R = 0.32;
export const LAUNCH_SPEED = 5.8; // m/s at full power, mass 1 (full slide ≈ 4 m: a casual max drag doesn't self-KO)
export const ICE_DECEL = 4.0; // m/s^2 constant (kinetic friction)
export const ICE_DRAG = 0.12; // extra linear drag factor per second
export const RESTITUTION = 0.9; // a bit of energy is lost per bonk so chains settle (tuned for 1–2 min matches)
export const FISH_MASS = 1.65;
export const SNOWBALL_SPEED = 11;
export const SNOWBALL_RANGE = 9;
export const SNOWBALL_MASS = 0.9;
export const BUMP_RADIUS = 2.4;
export const BUMP_PULL = 3.6; // m/s added toward the edge at the bump centre
export const BUMP_DELAY = 0.25;
export const RESOLVE_MAX = 2.8;
export const RESOLVE_MIN = 0.9;

export const FLOE_R0 = 5.2;
/** Starting floe radius grows a little with the number of penguins. */
export const floeRadiusFor = (n: number) => 4.9 + 0.18 * n;
// Floe shrink per round (fraction of area). Tuned with tools/botseries.ts to 8–18 rounds per match.
export const CRACK_EARLY = 0.09;
export const CRACK_LATE_ROUND = 13; // from this round on the ice breaks faster
export const CRACK_LATE = 0.22;
export const CRACK_SMALL_AREA = 14; // m^2: below this, endgame shrink
export const CRACK_SMALL = 0.32;
// Fish: at most FISH_MAX on the ice, FISH_CHANCE per round from round 2, within FISH_SPAWN_R of the middle
export const FISH_MAX = 2;
export const FISH_CHANCE = 0.55;
export const FISH_SPAWN_R = 3.6;
// Connections: no ping for LIVENESS_MS = dead socket; disconnected for GONE_MS = sits out the next match
export const LIVENESS_MS = 15000;
export const GONE_MS = 30000;
export const MAX_PLAYERS = 8;

// Phase timings (ms)
export const T_PLAN = 4000; // default aim time; the host can pick another in the lobby
export const PLAN_CHOICES = [3000, 4000, 6000, 8000, 10000];
export const T_PLAN_MIN = 900; // planning may end early once everyone locked
export const T_REVEAL = 850;
export const T_CRACK = 650; // client-side: crack animates during the first moments of planning
export const T_MATCH_END = 1900;
export const T_SERIES_REPLAY = 3400;
export const MATCH_WINS_TO_TAKE = 3;
export const MAX_MATCHES = 5;
/** Longest player name; every random name fits ("Professor Snowball" is 18). */
export const MAX_NAME = 18;

export const PLAYER_COLORS = [
  '#ff5a4e', // tomato
  '#ffb21e', // mango
  '#2fbf71', // kelp
  '#1e9bff', // lagoon
  '#b45cff', // urchin
  '#ff6fb5', // shrimp
  '#00c7c2', // aqua
  '#8c6b4f', // driftwood
];
export const PLAYER_COLOR_NAMES = ['Tomato', 'Mango', 'Kelp', 'Lagoon', 'Urchin', 'Shrimp', 'Aqua', 'Driftwood'];

// Quick play: public rooms strangers are matched into; bots keep them lively
/** Bots top a public room up to this many penguins. */
export const QUICK_MIN = 4;
/** Public lobby countdown before the first game starts. */
export const QUICK_LOBBY_MS = 8000;
/** Podium time before a public room starts its next game by itself. */
export const QUICK_PODIUM_MS = 14000;

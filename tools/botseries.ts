// Headless: a room of bots plays a whole series at high speed. Prints match outcomes and timing stats.
import { Room } from '../server/room';
const N = Number(process.argv[2] ?? 6);
const room = new Room('TEST', 12345);
room.speed = Number(process.argv[3] ?? 10);
for (let i = 0; i < N; i++) room.addBot();
const t0 = Date.now();
let lastMatch = 0, rounds: number[] = [], lastRound = 0;
room.startSeries();
const iv = setInterval(() => {
  if (room.match !== lastMatch) { if (lastMatch) rounds.push(lastRound); lastMatch = room.match; }
  lastRound = room.round;
  if (room.phase === 'seriesEnd') {
    rounds.push(lastRound);
    clearInterval(iv);
    const v = room.view();
    console.log('matches', room.match, 'rounds per match', rounds.join(','), 'wall', ((Date.now() - t0) / 1000).toFixed(1), 's');
    console.log(v.players.map((p) => `${p.name}: wins ${p.wins} kos ${p.kos}`).join(' | '));
    const g = room.decisionLog.map((d) => d.gap * room.speed);
    g.sort((a, b) => a - b);
    console.log('decision gap (real-time s): n', g.length, 'median', g[g.length >> 1]?.toFixed(2), 'p95', g[Math.floor(g.length * 0.95)]?.toFixed(2), 'max', g[g.length - 1]?.toFixed(2));
    console.log('best KO:', room.bestKO?.payload.title, room.bestKO?.score.toFixed(2));
    room.destroy();
    process.exit(0);
  }
}, 20);

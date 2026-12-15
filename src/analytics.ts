// Privacy-friendly play counts with GoatCounter (no cookies, no personal data, no consent banner needed).
// The site code comes from the server (env GOATCOUNTER, injected into index.html as window.__GC) or, for
// static builds such as itch.io, from VITE_GOATCOUNTER at build time. No code = analytics off.
// Events show up in the GoatCounter dashboard as paths like "game-started".
type GC = { count?: (o: { path: string; title?: string; event?: boolean }) => void; path?: (p: string) => string; no_onload?: boolean };
const w = window as unknown as { __GC?: string; goatcounter?: GC };

const code = (w.__GC || import.meta.env.VITE_GOATCOUNTER || '').trim();
const host = location.hostname;
const enabled = /^[a-z0-9-]{2,50}$/.test(code) && !import.meta.env.VITE_TEST_HOOKS && host !== 'localhost' && !/^(127\.|192\.168\.|10\.)/.test(host);
const where = /itch\.(io|zone)$/.test(host) ? 'itch' : 'web';
const queue: string[] = [];
const seen = new Set<string>();

function flush(): void {
  const gc = w.goatcounter;
  if (!gc?.count) return;
  for (const e of queue.splice(0)) gc.count({ path: e, title: e, event: true });
}

/** Count an event. once=true counts it at most once per page load (e.g. "played at least one game"). */
export function track(event: string, once = false): void {
  if (!enabled) return;
  if (once) { if (seen.has(event)) return; seen.add(event); }
  queue.push(event);
  flush();
}

if (enabled) {
  // one page view per visit, without room codes in the path (invite links count as "/invite-link")
  w.goatcounter = { path: () => (new URLSearchParams(location.search).has('r') ? `/${where}/invite-link` : `/${where}/`) };
  const s = document.createElement('script');
  s.async = true;
  s.src = 'https://gc.zgo.at/count.js';
  s.dataset.goatcounter = `https://${code}.goatcounter.com/count`;
  s.onload = flush;
  document.head.appendChild(s);
}

import './styles.css';

// Codex Usage — fullscreen 800×480 view for the Car Thing.
// Talks to the daemon over WS (same hello/request protocol as
// claude-thing): codex.usage.get, then live codex.usage.update events.
// The daemon is ALWAYS at 127.0.0.1:8791: on the device it arrives via
// the SSH reverse tunnel (scripts/tunnel.sh / tunnel.ps1), and the page
// itself is served by the bridgething gateway on 8891 — whose /ws is a
// different protocol, so a host-relative URL silently breaks live data.
// (claude-thing hardcodes its daemon port for the same reason.)
// Override with VITE_DAEMON_URL, or add ?demo=1 for fixture data.

const DEMO = new URLSearchParams(location.search).has('demo');
const DAEMON_URL = import.meta.env?.VITE_DAEMON_URL || 'ws://127.0.0.1:8791/ws';

const app = document.getElementById('app');
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtTokens = (n) => {
  if (n == null) return '—';
  if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(1) + 'K';
  return String(Math.round(n));
};
const pct = (used) => Math.round((used ?? 0) * 100);
const relTime = (ms) => {
  if (!ms) return '';
  const diff = ms - Date.now();
  const abs = Math.abs(diff);
  const mins = Math.round(abs / 60000);
  if (mins < 1) return 'now';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.round(mins / 60);
  if (hrs < 48) return `${hrs}h`;
  return `${Math.round(hrs / 24)}d`;
};
const ago = (ms) => (ms ? `${relTime(ms)} ago` : '');
const resetLabel = (ms) => {
  if (!ms) return '';
  const diff = ms - Date.now();
  if (diff <= 0) return 'resetting…';
  const mins = Math.round(diff / 60000);
  if (mins < 60) return `resets in ${mins}m`;
  const hrs = Math.round(mins / 60);
  if (hrs < 48) return `resets in ${hrs}h ${Math.round(mins % 60)}m`;
  return `resets in ${Math.round(hrs / 24)}d`;
};
const barClass = (used) => (used >= 0.9 ? 'bad' : used >= 0.7 ? 'warn' : 'ok');
const planLabel = (p) => (p ? p.toUpperCase() : 'CODEX');

function limitCard(lim) {
  return `
    <section class="limit">
      <div class="limit-head">
        <span class="limit-label">${esc(lim.label)}</span>
        <span class="limit-pct ${barClass(lim.used)}">${pct(lim.used)}%</span>
      </div>
      <div class="bar"><div class="fill ${barClass(lim.used)}" style="width:${Math.min(100, Math.max(0, lim.used * 100))}%"></div></div>
      <div class="limit-foot">${esc(resetLabel(lim.resetsAt))}</div>
    </section>`;
}

function statCard(label, value, sub) {
  return `<section class="stat"><div class="stat-label">${esc(label)}</div><div class="stat-value">${esc(value)}</div><div class="stat-sub">${esc(sub)}</div></section>`;
}

function dayChart(days) {
  const max = Math.max(1, ...days.map((d) => d.total_tokens || 0));
  const bars = days.map((d) => {
    const h = Math.max(2, Math.round(((d.total_tokens || 0) / max) * 30));
    return `<div class="day"><div class="day-bar" style="height:${h}px"></div><span>${esc(d.date.slice(5))}</span></div>`;
  }).join('');
  return `<section class="chart"><div class="chart-head">TOKENS · LAST 7 DAYS</div><div class="days">${bars}</div></section>`;
}

function sessionRows(sessions) {
  if (!sessions?.length) return '<div class="empty">No sessions found yet.</div>';
  return sessions.map((s) => `
    <div class="session ${s.active ? 'active' : ''}">
      <span class="dot ${s.active ? 'live' : ''}"></span>
      <span class="session-dir">${esc(s.dir || s.cwd || 'session')}</span>
      <span class="session-model">${esc(s.model || '—')}</span>
      <span class="session-tokens">${fmtTokens(s.totalTokens)}</span>
      <span class="session-ago">${esc(ago(s.lastActivity))}</span>
    </div>`).join('');
}

function render(snap) {
  const limits = snap?.rateLimits?.limits ?? [];
  const credits = snap?.rateLimits?.credits;
  const t = snap?.totals ?? {};
  const reached = snap?.rateLimits?.rateLimitReachedType;

  let body;
  if (!snap) {
    body = `<div class="offline"><div class="offline-title">DAEMON OFFLINE</div><p>Check the Mac daemon and the SSH tunnel (<code>127.0.0.1:8791</code>).</p><p class="dim">Retrying…</p></div>`;
  } else if (!limits.length) {
    body = `<div class="offline"><div class="offline-title">NO USAGE YET</div><p>Use Codex once so the daemon sees a rate-limit reading.</p><p class="dim">${esc(snap.fileCount ?? 0)} rollout files · updated ${esc(ago(snap.updatedAt))}</p></div>`;
  } else {
    const creditsNote = credits?.has_credits
      ? ` · credits ${esc(credits.balance ?? '')}`
      : (reached ? ` · limit reached: ${esc(reached)}` : '');
    body = `
      <header>
        <div class="title">CODEX <span class="plan">${esc(planLabel(snap.planType))}</span></div>
        <div class="updated">updated ${esc(ago(snap.updatedAt))} · ${esc(snap.fileCount ?? 0)} files${esc(creditsNote)}</div>
      </header>
      <div class="limits">${limits.map(limitCard).join('')}</div>
      <div class="stats">
        ${statCard('TODAY', fmtTokens(t.today?.total_tokens), `in ${fmtTokens(t.today?.input_tokens)} · out ${fmtTokens(t.today?.output_tokens)}`)}
        ${statCard('LAST 7 DAYS', fmtTokens(t.last7Days?.total_tokens), `cached ${fmtTokens(t.last7Days?.cached_input_tokens)}`)}
        ${statCard('ALL TIME', fmtTokens(t.allTime?.total_tokens), `cached ${fmtTokens(t.allTime?.cached_input_tokens)}`)}
      </div>
      ${dayChart(snap.last7Days ?? [])}
      <section class="sessions"><div class="chart-head">RECENT SESSIONS</div>${sessionRows(snap.sessions)}</section>`;
  }
  app.innerHTML = body;
}

const DEMO_SNAP = {
  updatedAt: Date.now(), fileCount: 13, planType: 'plus', source: 'demo',
  rateLimits: {
    planType: 'plus', limitId: 'codex', rateLimitReachedType: null,
    credits: { has_credits: false, unlimited: false, balance: '0' },
    limits: [
      { key: 'primary', label: '5 HOUR', used: 0.65, usedPercent: 65, windowMinutes: 300, resetsAt: Date.now() + 42 * 60000 },
      { key: 'secondary', label: 'WEEKLY', used: 0.42, usedPercent: 42, windowMinutes: 10080, resetsAt: Date.now() + 3 * 24 * 3600 * 1000 },
    ],
  },
  totals: {
    today: { input_tokens: 12_400_000, cached_input_tokens: 11_200_000, cache_write_input_tokens: 0, output_tokens: 84_000, reasoning_output_tokens: 12_000, total_tokens: 12_496_000 },
    last7Days: { input_tokens: 88_100_000, cached_input_tokens: 79_300_000, cache_write_input_tokens: 0, output_tokens: 612_000, reasoning_output_tokens: 88_000, total_tokens: 88_800_000 },
    allTime: { input_tokens: 433_000_000, cached_input_tokens: 391_000_000, cache_write_input_tokens: 0, output_tokens: 3_100_000, reasoning_output_tokens: 420_000, total_tokens: 436_520_000 },
  },
  last7Days: [59, 117, 55, 101, 63, 35, 1.3].map((m, i) => ({
    date: new Date(Date.now() - (6 - i) * 86400000).toISOString().slice(0, 10),
    input_tokens: m * 1e6, cached_input_tokens: m * 0.9e6, cache_write_input_tokens: 0,
    output_tokens: m * 5000, reasoning_output_tokens: m * 700, total_tokens: m * 1e6,
  })),
  sessions: [
    { id: '1', dir: 'codex-usage', model: 'gpt-6.3-astra', lastActivity: Date.now() - 40_000, active: true, totalTokens: 239147 },
    { id: '2', dir: 'code', model: 'gpt-6.3-astra', lastActivity: Date.now() - 3600_000, active: false, totalTokens: 36_852_816 },
    { id: '3', dir: 'code', model: 'gpt-6.3-astra', lastActivity: Date.now() - 26 * 3600_000, active: false, totalTokens: 9_705_865 },
  ],
};

function connect() {
  if (DEMO) { render(DEMO_SNAP); return; }
  let ws;
  try { ws = new WebSocket(DAEMON_URL); } catch { render(null); return; }
  let id = 0;
  const request = (method, params = {}) => ws.send(JSON.stringify({ id: ++id, type: 'request', method, params }));

  ws.addEventListener('open', () => {
    ws.send(JSON.stringify({ type: 'hello', role: 'webapp', info: { demo: DEMO } }));
    request('codex.usage.get');
  });
  ws.addEventListener('message', (ev) => {
    let msg; try { msg = JSON.parse(ev.data); } catch { return; }
    if (msg.type === 'event' && msg.topic === 'codex.usage.update') render(msg.data);
    if (msg.type === 'response' && msg.ok && msg.data && msg.data.totals) render(msg.data);
  });
  ws.addEventListener('close', () => { render(null); setTimeout(connect, 5000); });
  ws.addEventListener('error', () => { try { ws.close(); } catch {} });
}

// Dial / Enter on the device re-requests immediately; the daemon polls anyway.
addEventListener('keydown', () => {
  if (DEMO) return;
  // No live socket handle is kept across reconnects; a fresh connect is cheap
  // and the daemon answers with the cached snapshot.
  connect();
});

connect();
setInterval(() => { /* reset countdowns / "ago" labels stay fresh */ }, 30000);

// Records every outbound flow of the app with its route and timing.

export class FlowRecorder {
  constructor() {
    this.records = [];
  }

  add(rec) {
    const r = {
      time: new Date().toISOString(),
      phase: 'mixnet', // 'mixnet' | 'baseline'
      ok: true,
      ...rec,
    };
    this.records.push(r);
    return r;
  }

  /** Time an async function and record it. */
  async track(meta, fn) {
    const t0 = performance.now();
    try {
      const out = await fn();
      this.add({ ...meta, ms: performance.now() - t0, ok: true });
      return out;
    } catch (e) {
      this.add({ ...meta, ms: performance.now() - t0, ok: false, error: String(e?.message || e).slice(0, 200) });
      throw e;
    }
  }

  byPhase(phase) {
    return this.records.filter((r) => r.phase === phase);
  }

  /** Per-flow stats for one phase. */
  stats(phase) {
    const groups = new Map();
    for (const r of this.byPhase(phase)) {
      const g = groups.get(r.id) || { id: r.id, kind: r.kind, route: r.route, n: 0, okCount: 0, times: [], errors: [] };
      g.n += 1;
      if (r.ok) {
        g.okCount += 1;
        g.times.push(r.ms);
      } else if (r.error) g.errors.push(r.error);
      groups.set(r.id, g);
    }
    return [...groups.values()].map((g) => ({
      id: g.id,
      kind: g.kind,
      route: g.route,
      runs: g.n,
      ok: g.okCount,
      medianMs: median(g.times),
      minMs: g.times.length ? Math.min(...g.times) : null,
      maxMs: g.times.length ? Math.max(...g.times) : null,
      errors: [...new Set(g.errors)],
    }));
  }
}

export function median(arr) {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Hide the host part of an IPv4 address so a public report does not expose a home IP. */
export function maskIp(ip) {
  if (!ip) return ip;
  if (ip.includes(':')) return ip.split(':').slice(0, 2).join(':') + ':****';
  const p = ip.split('.');
  return p.length === 4 ? `${p[0]}.${p[1]}.*.*` : ip;
}

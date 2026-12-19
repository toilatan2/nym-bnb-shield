// Egress guard: detects (and in armed mode blocks) any socket, DNS or UDP use
// that does not belong to the Nym client. It patches Node's low-level network
// primitives, so it also catches libraries that open sockets behind our back.
//
// Modes
//   off      : nothing recorded (used for the clearnet baseline measurement)
//   learn    : record destinations opened by the Nym client during tunnel setup;
//              they become the "Nym infrastructure" allow-list
//   armed    : application code may not open any connection; Nym internals may
//              reuse/reconnect to infrastructure hosts
import net from 'node:net';
import dns from 'node:dns';
import dgram from 'node:dgram';

const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '0.0.0.0']);

export function parseConnectArgs(args) {
  // net.createConnection() passes one pre-normalised array: [options, callback]
  if (Array.isArray(args[0])) return parseConnectArgs(args[0]);
  const a = args[0];
  if (a && typeof a === 'object' && !Array.isArray(a)) {
    if (a.path) return { host: a.path, port: null, unix: true };
    return { host: a.host || 'localhost', port: Number(a.port) || null };
  }
  if (typeof a === 'string' && Number.isNaN(Number(a))) return { host: a, port: null, unix: true };
  const host = typeof args[1] === 'string' ? args[1] : 'localhost';
  return { host, port: Number(a) || null };
}

export function isLoopback(host) {
  return host != null && (LOOPBACK.has(String(host).toLowerCase()) || /^127\./.test(String(host)));
}

function stackLooksLikeNym(stack) {
  return /@nymproject|smolmix|fake-indexeddb|mix-tunnel/i.test(stack || '');
}

export class EgressGuard {
  constructor({ infraSuffixes = [], block = true } = {}) {
    this.block = block; // false = audit only: violations are logged but not stopped
    this.mode = 'off';
    this.infraSuffixes = infraSuffixes;
    this.infraHosts = new Map(); // host -> { ports:Set, firstSeen, count }
    this.violations = [];
    this.events = [];
    this.installed = false;
    this.onViolation = null;
    this._orig = {};
  }

  setMode(mode) {
    if (!['off', 'learn', 'armed'].includes(mode)) throw new Error(`bad mode ${mode}`);
    this.mode = mode;
  }

  isInfraHost(host) {
    const h = String(host).toLowerCase();
    if (this.infraHosts.has(h)) return true;
    return this.infraSuffixes.some((s) => h === s || h.endsWith('.' + s));
  }

  _record(kind, host, port, stack) {
    if (this.mode === 'off') return { allow: true, cls: 'off' };
    if (isLoopback(host)) return { allow: true, cls: 'loopback' };
    const nymStack = stackLooksLikeNym(stack);
    if (this.mode === 'learn') {
      const h = String(host).toLowerCase();
      const e = this.infraHosts.get(h) || { ports: new Set(), firstSeen: Date.now(), count: 0, kind };
      if (port) e.ports.add(port);
      e.count += 1;
      this.infraHosts.set(h, e);
      return { allow: true, cls: 'infra-learned' };
    }
    // armed
    if (this.isInfraHost(host)) return { allow: true, cls: 'infra' };
    if (nymStack) {
      const h = String(host).toLowerCase();
      const e = this.infraHosts.get(h) || { ports: new Set(), firstSeen: Date.now(), count: 0, kind, lateNym: true };
      if (port) e.ports.add(port);
      e.count += 1;
      this.infraHosts.set(h, e);
      return { allow: true, cls: 'infra-late' };
    }
    return { allow: false, cls: 'violation' };
  }

  _violate(kind, host, port, stack) {
    const v = { time: new Date().toISOString(), kind, host: String(host), port, stack: (stack || '').split('\n').slice(2, 6).map((s) => s.trim()) };
    this.violations.push(v);
    if (this.onViolation) this.onViolation(v);
    return v;
  }

  install() {
    if (this.installed) return;
    const self = this;

    this._orig.connect = net.Socket.prototype.connect;
    net.Socket.prototype.connect = function patchedConnect(...args) {
      const { host, port, unix } = parseConnectArgs(args);
      if (unix) return self._orig.connect.apply(this, args);
      const stack = new Error().stack;
      const r = self._record('tcp', host, port, stack);
      if (!r.allow) {
        self._violate('tcp', host, port, stack);
        if (!self.block) return self._orig.connect.apply(this, args);
        const err = new Error(`EgressGuard blocked direct connection to ${host}:${port}`);
        err.code = 'EGRESS_BLOCKED';
        process.nextTick(() => this.destroy(err));
        return this;
      }
      return self._orig.connect.apply(this, args);
    };

    this._orig.lookup = dns.lookup;
    dns.lookup = function patchedLookup(hostname, ...rest) {
      const stack = new Error().stack;
      const r = self._record('dns', hostname, null, stack);
      if (!r.allow) {
        self._violate('dns', hostname, null, stack);
        if (!self.block) return self._orig.lookup.call(dns, hostname, ...rest);
        const cb = rest.find((x) => typeof x === 'function');
        const err = new Error(`EgressGuard blocked DNS lookup for ${hostname}`);
        err.code = 'EGRESS_BLOCKED';
        if (cb) return process.nextTick(cb, err);
        throw err;
      }
      return self._orig.lookup.call(dns, hostname, ...rest);
    };

    this._orig.plookup = dns.promises.lookup;
    dns.promises.lookup = async function patchedPLookup(hostname, ...rest) {
      const stack = new Error().stack;
      const r = self._record('dns', hostname, null, stack);
      if (!r.allow) {
        self._violate('dns', hostname, null, stack);
        if (!self.block) return self._orig.plookup.call(dns.promises, hostname, ...rest);
        const err = new Error(`EgressGuard blocked DNS lookup for ${hostname}`);
        err.code = 'EGRESS_BLOCKED';
        throw err;
      }
      return self._orig.plookup.call(dns.promises, hostname, ...rest);
    };

    this._orig.dgramSend = dgram.Socket.prototype.send;
    dgram.Socket.prototype.send = function patchedSend(...args) {
      const stack = new Error().stack;
      const host = args.find((x) => typeof x === 'string' && Number.isNaN(Number(x))) || 'udp-peer';
      const r = self._record('udp', host, null, stack);
      if (!r.allow) {
        self._violate('udp', host, null, stack);
        if (!self.block) return self._orig.dgramSend.apply(this, args);
        const cb = args.find((x) => typeof x === 'function');
        const err = new Error('EgressGuard blocked UDP send');
        err.code = 'EGRESS_BLOCKED';
        if (cb) return process.nextTick(cb, err);
        throw err;
      }
      return self._orig.dgramSend.apply(this, args);
    };

    this.installed = true;
  }

  uninstall() {
    if (!this.installed) return;
    net.Socket.prototype.connect = this._orig.connect;
    dns.lookup = this._orig.lookup;
    dns.promises.lookup = this._orig.plookup;
    dgram.Socket.prototype.send = this._orig.dgramSend;
    this.installed = false;
  }

  infraList() {
    return [...this.infraHosts.entries()].map(([host, e]) => ({
      host,
      ports: [...e.ports].sort((a, b) => a - b),
      connections: e.count,
      lateNym: !!e.lateNym,
    }));
  }
}

// Thin wrapper over the Nym smolmix SDKs (mix-fetch, mix-dns, mix-websocket).
// All application traffic goes through this class; each call is recorded as a flow.
import { setupMixTunnel, disconnectMixTunnel, getTunnelState, mixFetch, mixGetUrl } from '@nymproject/mix-fetch';
import { mixDNS } from '@nymproject/mix-dns';
import { MixWebSocket } from '@nymproject/mix-websocket';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class Mixnet {
  constructor(recorder, opts = {}) {
    this.rec = recorder;
    this.opts = opts;
    this.ready = false;
  }

  /** Bring the tunnel up. The first connection can take a while, so retry. */
  async start({ attempts = 3, log = () => {} } = {}) {
    let lastErr;
    for (let i = 1; i <= attempts; i++) {
      try {
        log(`Connecting to the Nym mixnet (attempt ${i}/${attempts})...`);
        // Exit nodes (IPR) are run by volunteers; some are dead or busy, so try many before giving up.
        await setupMixTunnel({ connectTimeoutMs: 900_000, iprMaxAttempts: 40, iprAttemptTimeoutMs: 20_000, ...this.opts });
        const st = await getTunnelState();
        if (st.state !== 'ready') throw new Error(`tunnel state is ${st.state}`);
        this.ready = true;
        log('Mixnet tunnel is ready.');
        return;
      } catch (e) {
        lastErr = e;
        log(`  attempt ${i} failed: ${e?.message || e}`);
        await sleep(3000);
      }
    }
    throw new Error(`Could not start the Nym tunnel: ${lastErr?.message || lastErr}`);
  }

  async stop() {
    try {
      await disconnectMixTunnel();
    } catch {
      /* ignore */
    }
    this.ready = false;
  }

  _meta(id, kind, target) {
    return { id, kind, target, route: 'mixnet', phase: 'mixnet' };
  }

  /** HTTP(S) request over the mixnet. */
  async http(id, url, init = {}) {
    return this.rec.track(this._meta(id, 'http', new URL(url).host), async () => {
      const res = await mixFetch(url, { signal: AbortSignal.timeout(90_000), ...init });
      const text = await res.text();
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return { status: res.status, text };
    });
  }

  /** Hostname resolution over DoH inside the mixnet. */
  async dns(id, hostname) {
    return this.rec.track(this._meta(id, 'dns', hostname), () => mixDNS(hostname));
  }

  /**
   * Open a WebSocket over the mixnet, optionally send one message,
   * and resolve with the first message received.
   */
  async wsFirstMessage(id, url, sendMsg, timeoutMs = 90_000) {
    return this.rec.track(this._meta(id, 'ws', new URL(url).host), async () => {
      const ws = new MixWebSocket(url);
      try {
        await ws.opened();
        const first = new Promise((resolve, reject) => {
          const t = setTimeout(() => reject(new Error('ws timeout')), timeoutMs);
          ws.addEventListener('message', (ev) => {
            clearTimeout(t);
            resolve(typeof ev.data === 'string' ? ev.data : '[binary]');
          });
        });
        if (sendMsg) await ws.send(sendMsg);
        return await first;
      } finally {
        try {
          await ws.close(1000, 'done');
        } catch {
          /* ignore */
        }
      }
    });
  }

  /**
   * ethers v6 getUrlFunc that routes through the mixnet and records each RPC call.
   * flowIdFor(method) maps a JSON-RPC method name to a flow id from the manifest.
   */
  ethersGetUrl(flowIdFor) {
    return async (req, signal) => {
      let method = 'unknown';
      try {
        if (req.body) method = JSON.parse(new TextDecoder().decode(req.body)).method || 'unknown';
      } catch {
        /* keep unknown */
      }
      const id = flowIdFor(method);
      return this.rec.track({ ...this._meta(id, 'rpc', new URL(req.url).host), method }, () => mixGetUrl(req, signal));
    };
  }
}

export { mixGetUrl };

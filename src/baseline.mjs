// CLEARNET BASELINE and BYPASS SELF-TEST.
// This is the ONLY module allowed to touch the network directly. It exists to
// (1) measure latency/IP without the mixnet for comparison, and (2) try to
// bypass the mixnet on purpose, to prove the egress guard catches it.
// It is never imported by the agent or wallet code.
import dns from 'node:dns';
import net from 'node:net';
import { JsonRpcProvider, Network } from 'ethers';
import { BSC_TESTNET, OPBNB_TESTNET, WBNB_TESTNET, IP_ECHO, PRICE_SOURCES } from './config.mjs';

function meta(id, kind, target) {
  return { id, kind, target, route: 'clearnet', phase: 'baseline' };
}

const directProvider = (cfg) => new JsonRpcProvider(cfg.rpc, cfg.chainId, { staticNetwork: Network.from(cfg.chainId) });

/** One direct implementation per manifest flow. */
export function baselineFlows() {
  return [
    { id: 'rpc.bsc', kind: 'rpc', target: BSC_TESTNET.rpc, run: () => directProvider(BSC_TESTNET).send('eth_blockNumber', []) },
    {
      id: 'rpc.bsc.call',
      kind: 'rpc',
      target: BSC_TESTNET.rpc,
      run: () => directProvider(BSC_TESTNET).call({ to: WBNB_TESTNET, data: '0x95d89b41' }),
    },
    { id: 'rpc.opbnb', kind: 'rpc', target: OPBNB_TESTNET.rpc, run: () => directProvider(OPBNB_TESTNET).send('eth_blockNumber', []) },
    {
      id: 'api.price',
      kind: 'http',
      target: PRICE_SOURCES[0].url,
      run: async () => {
        for (const s of PRICE_SOURCES) {
          try {
            const r = await fetch(s.url, { signal: AbortSignal.timeout(20_000) });
            if (r.ok) return s.pick(await r.json());
          } catch {
            /* try next */
          }
        }
        throw new Error('no price source');
      },
    },
    {
      id: 'api.ipecho',
      kind: 'http',
      target: IP_ECHO,
      run: async () => (await (await fetch(IP_ECHO, { signal: AbortSignal.timeout(20_000) })).json()).ip,
    },
    { id: 'dns.resolve', kind: 'dns', target: new URL(BSC_TESTNET.rpc).hostname, run: () => dns.promises.lookup(new URL(BSC_TESTNET.rpc).hostname) },
    {
      id: 'ws.bsc.newheads',
      kind: 'ws',
      target: BSC_TESTNET.ws,
      run: () =>
        new Promise((resolve, reject) => {
          const ws = new WebSocket(BSC_TESTNET.ws);
          const t = setTimeout(() => {
            ws.close();
            reject(new Error('ws timeout'));
          }, 60_000);
          ws.onopen = () => ws.send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_subscribe', params: ['newHeads'] }));
          ws.onmessage = (ev) => {
            clearTimeout(t);
            ws.close();
            resolve(String(ev.data).slice(0, 80));
          };
          ws.onerror = () => {
            clearTimeout(t);
            reject(new Error('ws error'));
          };
        }),
    },
  ];
}

export async function runBaseline(recorder, runs, log = () => {}) {
  const flows = baselineFlows();
  let directIp = null;
  for (const f of flows) {
    for (let i = 0; i < runs; i++) {
      try {
        const out = await recorder.track(meta(f.id, f.kind, f.target), f.run);
        if (f.id === 'api.ipecho') directIp = out;
      } catch (e) {
        log(`  baseline ${f.id} run ${i + 1} failed: ${e.message}`);
      }
    }
  }
  return { directIp };
}

/**
 * Deliberately try to leave through the clearnet while the guard is armed.
 * Every attempt must fail. Returns one result row per attempt.
 */
export async function attemptBypass(guard) {
  const attempts = [];
  const tryIt = async (name, fn) => {
    try {
      await fn();
      attempts.push({ name, blocked: false, detail: 'connection succeeded (guard failed!)' });
    } catch (e) {
      attempts.push({ name, blocked: true, detail: String(e?.cause?.message || e?.message || e).slice(0, 140) });
    }
  };
  await tryIt('global fetch() to the IP echo service', () => fetch(IP_ECHO, { signal: AbortSignal.timeout(8000) }));
  {
    // The process-wide ethers transport is the mixnet, so a request that "succeeds" here was
    // carried by the mixnet. It counts as safe only if the guard saw no direct socket for it.
    const before = guard ? guard.violations.length : 0;
    const name = 'ethers default HTTP transport to the BSC RPC';
    try {
      await directProvider(BSC_TESTNET).send('eth_blockNumber', []);
      const direct = guard && guard.violations.length > before;
      attempts.push({
        name,
        blocked: !direct,
        detail: direct ? 'went out directly (guard failed!)' : 'not a direct connection: rerouted through the mixnet by the process-wide transport',
      });
    } catch (e) {
      attempts.push({ name, blocked: true, detail: String(e?.cause?.message || e?.message || e).slice(0, 140) });
    }
  }
  await tryIt('system DNS lookup (dns.lookup) for example.com', () => dns.promises.lookup('example.com'));
  await tryIt('raw TCP socket to 1.1.1.1:443', () =>
    new Promise((resolve, reject) => {
      const s = net.connect({ host: '1.1.1.1', port: 443 }, () => {
        s.destroy();
        resolve();
      });
      s.on('error', reject);
      setTimeout(() => reject(new Error('timeout')), 8000);
    }));
  return attempts;
}

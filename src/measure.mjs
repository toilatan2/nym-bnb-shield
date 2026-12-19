// Runs every manifest flow through the mixnet N times.
import { bscProvider, opbnbProvider, readBlockNumber, readWbnbSymbol, readPrice, readEchoIp } from './chain.mjs';
import { BSC_TESTNET } from './config.mjs';

export async function runMixnetFlows(mix, runs, log = () => {}) {
  const bsc = bscProvider(mix);
  const opbnb = opbnbProvider(mix);
  const hostname = new URL(BSC_TESTNET.rpc).hostname;
  const sample = {};
  // Each flow is tried up to 3 times: mixnet exits are volunteer-run and sometimes time out.
  // Every try is recorded, so failures stay visible in the report.
  const attempt = async (label, fn, tries = 3) => {
    for (let t = 1; t <= tries; t++) {
      try {
        return await fn();
      } catch (e) {
        log(`  ${label} failed (try ${t}/${tries}): ${e.message}`);
        if (t < tries) await new Promise((r) => setTimeout(r, 4000));
      }
    }
    return null;
  };

  // Warm-up: the first request after tunnel setup is slower (TLS + routing). Not counted.
  await attempt('warm-up', () => mix.http('warmup', 'https://api.ipify.org?format=json'));

  for (let i = 0; i < runs; i++) {
    log(`Mixnet run ${i + 1}/${runs}`);
    sample.block = (await attempt('rpc.bsc', () => readBlockNumber(bsc))) ?? sample.block;
    sample.symbol = (await attempt('rpc.bsc.call', () => readWbnbSymbol(bsc))) ?? sample.symbol;
    sample.opbnbBlock = (await attempt('rpc.opbnb', () => readBlockNumber(opbnb))) ?? sample.opbnbBlock;
    sample.price = (await attempt('api.price', () => readPrice(mix))) ?? sample.price;
    sample.ip = (await attempt('api.ipecho', () => readEchoIp(mix))) ?? sample.ip;
    sample.dns = (await attempt('dns.resolve', () => mix.dns('dns.resolve', hostname))) ?? sample.dns;
    await attempt('ws.bsc.newheads', () =>
      mix.wsFirstMessage('ws.bsc.newheads', BSC_TESTNET.ws, JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_subscribe', params: ['newHeads'] })));
  }
  return sample;
}

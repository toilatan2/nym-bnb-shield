// A small watcher agent. Every observation (chain RPC, price API) goes through the mixnet,
// so neither the RPC provider nor the price API ever sees the operator's IP.
import fs from 'node:fs';
import path from 'node:path';
import { formatEther } from 'ethers';
import { bscProvider, readBlockNumber, readPrice } from './chain.mjs';
import { loadOrCreateWallet } from './wallet.mjs';

const LOG_FILE = path.resolve('out', 'agent-log.jsonl');

export async function watch(mix, { intervalSec = 30, priceMovePct = 0.5, rounds = Infinity, log = console.log } = {}) {
  const { wallet } = loadOrCreateWallet();
  const provider = bscProvider(mix);
  fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
  let last = null;
  for (let i = 0; i < rounds; i++) {
    const snap = { time: new Date().toISOString(), alerts: [] };
    try {
      snap.block = await readBlockNumber(provider);
      snap.balanceTbnb = formatEther(await provider.getBalance(wallet.address));
      const p = await readPrice(mix);
      snap.price = p;
      if (last) {
        if (snap.balanceTbnb !== last.balanceTbnb) snap.alerts.push(`balance changed ${last.balanceTbnb} -> ${snap.balanceTbnb}`);
        const move = ((p.usd - last.price.usd) / last.price.usd) * 100;
        if (Math.abs(move) >= priceMovePct) snap.alerts.push(`BNB moved ${move.toFixed(2)}%`);
      }
      last = snap;
    } catch (e) {
      snap.error = e.message;
    }
    fs.appendFileSync(LOG_FILE, JSON.stringify(snap) + '\n');
    log(`[${snap.time}] block=${snap.block ?? '?'} bal=${snap.balanceTbnb ?? '?'} price=${snap.price?.usd ?? '?'} ${snap.alerts.join('; ')}${snap.error ? ' ERROR ' + snap.error : ''}`);
    if (i < rounds - 1) await new Promise((r) => setTimeout(r, intervalSec * 1000));
  }
}

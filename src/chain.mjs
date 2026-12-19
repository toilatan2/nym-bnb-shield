// BNB Chain access. Every provider here sends its HTTP through the mixnet.
import { FetchRequest, JsonRpcProvider, Network, Wallet, parseEther, formatEther } from 'ethers';
import { BSC_TESTNET, OPBNB_TESTNET, WBNB_TESTNET, PRICE_SOURCES } from './config.mjs';

const SYMBOL_SELECTOR = '0x95d89b41'; // symbol()

export function bscFlowId(method) {
  return method === 'eth_call' ? 'rpc.bsc.call' : 'rpc.bsc';
}

export function makeProvider(mix, cfg, flowIdFor) {
  const req = new FetchRequest(cfg.rpc);
  req.getUrlFunc = mix.ethersGetUrl(flowIdFor);
  req.timeout = 120_000;
  return new JsonRpcProvider(req, cfg.chainId, { staticNetwork: Network.from(cfg.chainId) });
}

export const bscProvider = (mix) => makeProvider(mix, BSC_TESTNET, bscFlowId);
export const opbnbProvider = (mix) => makeProvider(mix, OPBNB_TESTNET, () => 'rpc.opbnb');

export async function readBlockNumber(provider) {
  return Number(BigInt(await provider.send('eth_blockNumber', [])));
}

export async function readWbnbSymbol(provider) {
  const raw = await provider.call({ to: WBNB_TESTNET, data: SYMBOL_SELECTOR });
  // ABI-encoded string: offset(32) | length(32) | data
  const len = parseInt(raw.slice(2 + 64, 2 + 128), 16);
  const hex = raw.slice(2 + 128, 2 + 128 + len * 2);
  return Buffer.from(hex, 'hex').toString('utf8');
}

export async function readPrice(mix) {
  const errors = [];
  for (const src of PRICE_SOURCES) {
    try {
      const { text } = await mix.http('api.price', src.url);
      const price = src.pick(JSON.parse(text));
      if (Number.isFinite(price)) return { source: src.id, usd: price };
      errors.push(`${src.id}: bad payload`);
    } catch (e) {
      errors.push(`${src.id}: ${e.message}`);
    }
  }
  throw new Error(`no price source answered (${errors.join('; ')})`);
}

export async function readEchoIp(mix) {
  const { text } = await mix.http('api.ipecho', 'https://api.ipify.org?format=json');
  return JSON.parse(text).ip;
}

export { Wallet, parseEther, formatEther };

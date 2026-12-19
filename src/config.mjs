// Central configuration. Every outbound network flow the application can make
// is declared here in FLOW_MANIFEST, so the routing report can prove coverage.

export const BSC_TESTNET = {
  name: 'BSC testnet',
  chainId: 97,
  rpc: 'https://bsc-testnet-dataseed.bnbchain.org',
  ws: 'wss://bsc-testnet-rpc.publicnode.com',
  explorerTx: 'https://testnet.bscscan.com/tx/',
};

export const OPBNB_TESTNET = {
  name: 'opBNB testnet',
  chainId: 5611,
  rpc: 'https://opbnb-testnet-rpc.bnbchain.org',
};

// WBNB on BSC testnet (read-only eth_call target). Failure is non-fatal.
export const WBNB_TESTNET = '0xae13d989daC2f0dEbFf460aC112a837C89BAa7cd';

export const IP_ECHO = 'https://api.ipify.org?format=json';

// Price sources are tried in order; the first that answers is used.
export const PRICE_SOURCES = [
  {
    id: 'binance',
    url: 'https://api.binance.com/api/v3/ticker/price?symbol=BNBUSDT',
    pick: (j) => Number(j.price),
  },
  {
    id: 'coingecko',
    url: 'https://api.coingecko.com/api/v3/simple/price?ids=binancecoin&vs_currencies=usd',
    pick: (j) => Number(j.binancecoin?.usd),
  },
];

// Hosts the Nym client itself must reach (entry gateway, topology API).
// They are the only expected "clearnet" connections and are explained in the report.
export const NYM_INFRA_SUFFIXES = ['nymtech.net', 'nym.com', 'nymte.ch'];

// Every flow the app can make. `route` is the intended route.
// A flow observed at runtime that is not listed here fails the coverage check.
export const FLOW_MANIFEST = [
  { id: 'rpc.bsc', kind: 'rpc', target: BSC_TESTNET.rpc, route: 'mixnet', purpose: 'BSC testnet JSON-RPC (balance, nonce, gas, send tx, receipts)' },
  { id: 'rpc.bsc.call', kind: 'rpc', target: BSC_TESTNET.rpc, route: 'mixnet', purpose: 'eth_call to read a BEP-20 contract (WBNB symbol)' },
  { id: 'rpc.opbnb', kind: 'rpc', target: OPBNB_TESTNET.rpc, route: 'mixnet', purpose: 'opBNB testnet JSON-RPC block height' },
  { id: 'ws.bsc.newheads', kind: 'ws', target: BSC_TESTNET.ws, route: 'mixnet', purpose: 'WebSocket subscription to new BSC testnet blocks' },
  { id: 'api.price', kind: 'http', target: PRICE_SOURCES.map((p) => p.url).join(' | '), route: 'mixnet', purpose: 'BNB/USD price API' },
  { id: 'api.ipecho', kind: 'http', target: IP_ECHO, route: 'mixnet', purpose: 'Echo service, used to prove the exit IP differs from the real IP' },
  { id: 'dns.resolve', kind: 'dns', target: new URL(BSC_TESTNET.rpc).hostname, route: 'mixnet', purpose: 'Hostname resolution over DoH inside the mixnet (no system DNS)' },
];

export const DEFAULT_RUNS = 3;

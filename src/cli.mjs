#!/usr/bin/env node
// Nym BNB Shield - command line.
//   doctor                     check the setup and the mixnet connection
//   wallet                     create / show the burner TESTNET wallet
//   report [--runs N]          full measurement + routing report (out/ROUTING_REPORT.*)
//   send --to 0x.. --amount X  send a BSC testnet transaction through the mixnet
//   watch [--interval S]       agent that watches chain + price through the mixnet
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FlowRecorder } from './flows.mjs';
import { EgressGuard } from './guard.mjs';
import { NYM_INFRA_SUFFIXES, DEFAULT_RUNS } from './config.mjs';
import { boot } from './app.mjs';
import { runBaseline, attemptBypass } from './baseline.mjs';
import { runMixnetFlows } from './measure.mjs';
import { scanSources } from './scan.mjs';
import { buildData, writeReport } from './report.mjs';
import { loadOrCreateWallet, sendTestnet, PROOF_FILE, walletAddressOnly } from './wallet.mjs';
import { readBlockNumber, bscProvider, readEchoIp } from './chain.mjs';
import { watch } from './agent.mjs';

const args = process.argv.slice(2);
const cmd = args[0];
const opt = (name, def) => {
  const i = args.indexOf('--' + name);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};
const LOG_PATH = path.resolve('out', 'report.log');
fs.mkdirSync(path.dirname(LOG_PATH), { recursive: true });
const log = (...a) => {
  const line = a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ');
  console.log(line);
  try {
    fs.appendFileSync(LOG_PATH, `${new Date().toISOString()} ${line}\n`);
  } catch {
    /* ignore */
  }
};
// Never die silently: record unexpected errors and keep going.
process.on('uncaughtException', (e) => log(`UNCAUGHT EXCEPTION (continuing): ${e?.stack || e}`));
process.on('unhandledRejection', (e) => log(`UNHANDLED REJECTION (continuing): ${e?.stack || e}`));
const SRC_DIR = path.dirname(fileURLToPath(import.meta.url));

function pkgVersions() {
  const v = {};
  for (const p of ['mix-fetch', 'mix-dns', 'mix-websocket', 'mix-tunnel']) {
    try {
      v['@nymproject/' + p] = JSON.parse(fs.readFileSync(path.resolve('node_modules', '@nymproject', p, 'package.json'), 'utf8')).version;
    } catch {
      v['@nymproject/' + p] = 'unknown';
    }
  }
  return v;
}

async function doctor() {
  const major = Number(process.versions.node.split('.')[0]);
  log(`Node ${process.version}: ${major >= 22 ? 'OK' : 'TOO OLD - need Node 22 or newer'}`);
  if (major < 22) return 1;
  const { mix } = await boot({ log });
  const ip = await readEchoIp(mix);
  log(`Echo service sees IP: ${ip}  (this should NOT be your home IP)`);
  const block = await readBlockNumber(bscProvider(mix));
  log(`BSC testnet latest block via mixnet: ${block}`);
  log('DOCTOR: everything works.');
  await mix.stop();
  return 0;
}

async function walletCmd() {
  const { wallet, created } = loadOrCreateWallet();
  log(created ? 'Created a new burner TESTNET wallet (.wallet.json).' : 'Burner TESTNET wallet already exists.');
  log(`Address: ${wallet.address}`);
  log('Get free test BNB (tBNB) for this address from the BSC testnet faucet, then run:');
  log('  npm run send -- --to <any testnet address> --amount 0.001');
  return 0;
}

async function reportCmd() {
  const runs = Number(opt('runs', DEFAULT_RUNS));
  const recorder = new FlowRecorder();
  const guard = new EgressGuard({ infraSuffixes: NYM_INFRA_SUFFIXES, block: process.env.NYM_GUARD_AUDIT !== '1' });
  guard.onViolation = (v) => log(`  GUARD ${v.kind} ${v.host}${v.port ? ':' + v.port : ''} | ${v.stack.slice(0, 2).join(' <- ')}`);
  guard.install();
  let directIp = null;
  let sample = {};
  let bypass = [];
  let mix = null;

  try {
    log('== Step 1/4: clearnet baseline (for comparison only) ==');
    ({ directIp } = await runBaseline(recorder, runs, log));
  } catch (e) {
    log(`Step 1 error: ${e?.message || e}`);
  }

  try {
    log('== Step 2/4: start the mixnet and arm the egress guard ==');
    ({ mix } = await boot({ log, recorder, guard }));
  } catch (e) {
    log(`Step 2 error: ${e?.message || e}`);
  }

  if (mix) {
    try {
      log('== Step 3/4: run every flow through the mixnet ==');
      sample = await runMixnetFlows(mix, runs, log);
    } catch (e) {
      log(`Step 3 error: ${e?.message || e}`);
    }
    try {
      log('== Step 4/4: bypass self-test (every attempt must be blocked) ==');
      bypass = await attemptBypass(guard);
      for (const b of bypass) log(`  ${b.blocked ? 'BLOCKED' : 'NOT BLOCKED'}: ${b.name}`);
    } catch (e) {
      log(`Step 4 error: ${e?.message || e}`);
    }
  } else {
    log('Mixnet is not up, so steps 3 and 4 are skipped. The report will say so.');
  }

  try {
    const scan = scanSources(SRC_DIR);
    const tx = fs.existsSync(PROOF_FILE) ? JSON.parse(fs.readFileSync(PROOF_FILE, 'utf8')) : null;
    const data = buildData({ recorder, guard, ip: { direct: directIp, mixnet: sample.ip }, bypass, scan, tx, runs, versions: pkgVersions() });
    const files = writeReport(data);
    log('\nReport written:');
    for (const f of Object.values(files)) log('  ' + f);
  } catch (e) {
    log(`Report error: ${e?.stack || e}`);
    fs.writeFileSync(path.resolve('out', 'raw-flows.json'), JSON.stringify({ records: recorder.records, violations: guard.violations }, null, 2));
    log('Raw data saved to out\\raw-flows.json');
  }
  if (mix) await mix.stop();
  return 0;
}

async function sendCmd() {
  const to = opt('to');
  const amount = opt('amount', '0.001');
  if (!to || !/^0x[0-9a-fA-F]{40}$/.test(to)) {
    log('Usage: npm run send -- --to 0xADDRESS --amount 0.001   (BSC testnet only)');
    return 1;
  }
  const { mix } = await boot({ log });
  const proof = await sendTestnet(mix, { to, amountBnb: amount, log });
  log(`\nStatus: ${proof.status}\nExplorer: ${proof.explorer}`);
  await mix.stop();
  return 0;
}

async function watchCmd() {
  const { mix } = await boot({ log });
  await watch(mix, { intervalSec: Number(opt('interval', 30)), rounds: Number(opt('rounds', Infinity)), log });
  await mix.stop();
  return 0;
}

const commands = { doctor, wallet: walletCmd, report: reportCmd, send: sendCmd, watch: watchCmd };
if (!commands[cmd]) {
  log('Commands: doctor | wallet | report [--runs N] | send --to 0x.. --amount X | watch [--interval S]');
  log(`Wallet file: ${walletAddressOnly() ?? '(none yet)'}`);
  process.exit(cmd ? 1 : 0);
}
commands[cmd]()
  .then((code) => process.exit(code))
  .catch((e) => {
    console.error('\nERROR:', e?.message || e);
    process.exit(1);
  });

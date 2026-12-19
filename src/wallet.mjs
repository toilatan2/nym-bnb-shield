// Burner TESTNET wallet. The private key stays on this machine and signing is local;
// only the signed raw transaction leaves, and it leaves through the mixnet.
import fs from 'node:fs';
import path from 'node:path';
import { Wallet, formatEther, parseEther } from 'ethers';
import { BSC_TESTNET } from './config.mjs';
import { bscProvider } from './chain.mjs';

const WALLET_FILE = path.resolve('.wallet.json');
export const PROOF_FILE = path.resolve('out', 'tx-proof.json');

export function loadOrCreateWallet() {
  if (fs.existsSync(WALLET_FILE)) {
    const j = JSON.parse(fs.readFileSync(WALLET_FILE, 'utf8'));
    return { wallet: new Wallet(j.privateKey), created: false };
  }
  const w = Wallet.createRandom();
  fs.writeFileSync(WALLET_FILE, JSON.stringify({ note: 'TESTNET BURNER WALLET - never put real funds here', address: w.address, privateKey: w.privateKey }, null, 2));
  return { wallet: new Wallet(w.privateKey), created: true };
}

export function walletAddressOnly() {
  if (!fs.existsSync(WALLET_FILE)) return null;
  return JSON.parse(fs.readFileSync(WALLET_FILE, 'utf8')).address;
}

/** Sign locally, broadcast through the mixnet, wait for a receipt, save proof. */
export async function sendTestnet(mix, { to, amountBnb, log = () => {} }) {
  const { wallet } = loadOrCreateWallet();
  const provider = bscProvider(mix);
  const signer = wallet.connect(provider);
  const value = parseEther(String(amountBnb));
  const before = await provider.getBalance(wallet.address);
  log(`Wallet ${wallet.address} balance: ${formatEther(before)} tBNB`);
  if (before < value) throw new Error('Not enough tBNB. Get some from the BSC testnet faucet first.');
  log('Signing locally and broadcasting through the mixnet...');
  const tx = await signer.sendTransaction({ to, value });
  log(`Broadcast OK. Tx hash: ${tx.hash}`);
  let receipt = null;
  for (let i = 0; i < 40 && !receipt; i++) {
    await new Promise((r) => setTimeout(r, 6000));
    receipt = await provider.getTransactionReceipt(tx.hash);
  }
  const proof = {
    network: BSC_TESTNET.name,
    chainId: BSC_TESTNET.chainId,
    from: wallet.address,
    to,
    valueBnb: String(amountBnb),
    hash: tx.hash,
    explorer: BSC_TESTNET.explorerTx + tx.hash,
    blockNumber: receipt?.blockNumber ?? null,
    status: receipt ? (receipt.status === 1 ? 'success' : 'failed') : 'pending',
    note: 'Signed locally. Broadcast and receipt polling went through the Nym mixnet.',
    time: new Date().toISOString(),
  };
  fs.mkdirSync(path.dirname(PROOF_FILE), { recursive: true });
  fs.writeFileSync(PROOF_FILE, JSON.stringify(proof, null, 2));
  return proof;
}

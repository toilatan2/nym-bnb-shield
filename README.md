# Nym BNB Shield

> **Proof of results:** the routing report from a real run is in [`report/ROUTING_REPORT.md`](report/ROUTING_REPORT.md) (HTML and JSON versions beside it), and the BSC testnet transaction is in [`report/tx-proof.json`](report/tx-proof.json). Running `npm run report` regenerates them in `out/`.

**Network-metadata privacy for BNB Chain wallets and agents, with proof.**

Hackathon track: *Nym - Network Privacy for Wallets, Apps and Agents* (BNB Chain Privacy Hackathon).

Zero-knowledge tools hide what happens onchain. They do not hide the network layer: every RPC node, price API and explorer you talk to sees your IP address and exactly what you ask. Nym BNB Shield is a small agent + wallet toolkit for BNB Chain where **every outbound network flow goes through the Nym mixnet**, and where that claim is *checked by the program itself* and written into a routing report.

## What it does

| Piece | What it gives you |
|---|---|
| `src/tunnel.mjs` | One Nym tunnel (smolmix, `@nymproject/mix-fetch`, `mix-dns`, `mix-websocket`) for HTTP, JSON-RPC, WebSocket and DNS. Each call is recorded as a flow with its route and latency. |
| `src/chain.mjs`, `wallet.mjs` | BSC testnet / opBNB testnet reads over ethers v6; a burner wallet that **signs locally** and broadcasts the signed transaction through the mixnet. Refuses any chain other than BSC testnet (97). |
| `src/agent.mjs` | A watcher agent (balance, block, BNB price, alerts). All requests go through the mixnet. |
| `src/guard.mjs` | **Egress guard.** After the tunnel is up it patches `net.Socket.connect`, `dns.lookup`, `dns.promises.lookup` and UDP `send`. Any non-loopback connection that is not a Nym infrastructure host is blocked and logged. |
| `src/scan.mjs` + tests | **Static scan.** The test suite fails if application code uses `fetch()`, `http(s).request`, `net`, native `WebSocket`, system DNS, UDP, child processes or a third-party HTTP client. |
| `src/report.mjs` | Generates `out/ROUTING_REPORT.md/.html/.json`. |

## The routing report (what judges get)

`npm run report` produces a report with exactly the evidence the track asks for:

1. **Flow inventory** - every outbound flow the app can make (HTTP price API, IP echo, BSC JSON-RPC, `eth_call`, opBNB RPC, WebSocket `newHeads` subscription, DNS), each marked mixnet or clearnet, and a check that the runtime saw no undeclared flow.
2. **Every clearnet exception, explained** - the Nym client's own link to its entry gateway / topology API (learned at runtime, listed by host), the deliberate clearnet baseline, and the bypass self-test.
3. **Source IP at an echo service, with and without the mixnet** (last two octets masked).
4. **Bypass protection** - four deliberate bypass attempts made while the guard is armed (global `fetch`, ethers' default transport, system DNS, raw TCP). Each must be blocked; results are in the report.
5. **Latency for 7 real flows, with and without the mixnet** - median over several runs, overhead factor, and any errors, not hidden.
6. **End-to-end BNB Chain proof** - a BSC testnet transaction signed locally and broadcast through the mixnet, with hash and explorer link.

## Architecture

```
            +--------------------------- Node process ---------------------------+
            |  agent / wallet / cli                                              |
            |     |  (only talks to)                                             |
            |     v                                                              |
            |  tunnel.mjs  --mix-fetch / mix-dns / mix-websocket-->  Nym tunnel  |
            |                                                          |         |
            |  guard.mjs: net / dns / udp patched; app sockets blocked |         |
            +----------------------------------------------------------|---------+
                                                                       v
                          entry gateway -> mix nodes (3 hops) -> exit (IPR) -> RPC / API
```

Boot order (`src/app.mjs`): install guard in *learn* mode -> start tunnel (guard records the Nym client's own hosts) -> **arm** guard -> register `mixGetUrl` as the process-wide ethers transport.

## Threat model

- **Defended:** an RPC provider, price API, explorer or network observer linking requests to the operator's IP, or building a profile from request timing/patterns (Nym adds delays and cover traffic).
- **Defended:** *accidental* leaks from our own code or libraries (direct sockets, DNS leaks, a forgotten default transport). Blocked at runtime and caught in tests.
- **Not defended:** onchain address linkability (out of scope for this track; combine with a shielded-pool tool). A global adversary that also controls the gateway and exit. Other programs on the machine. Child processes (forbidden in app code by the static scan).
- **Trust notes:** the entry gateway sees that this IP uses Nym, not the destinations. The exit sees destination IP/port; contents stay end-to-end encrypted by HTTPS/WSS.

## Quick start (Node 22+)

```bash
npm install
npm run doctor                         # connects to Nym, shows the exit IP and the latest BSC testnet block
npm run wallet                         # creates a burner TESTNET wallet, prints its address (fund it from the BSC testnet faucet)
npm run send -- --to 0xADDRESS --amount 0.001
npm run report                         # full measurement -> out/ROUTING_REPORT.html
npm run watch                          # agent loop
npm test                               # offline tests (guard, scanner, report)
```

If the guard ever blocks Nym's own late reconnect, run with `NYM_GUARD_AUDIT=1` to log instead of block; the report then states honestly that bypass attempts were not blocked.

## Honest limitations

- Mixnet latency is much higher than direct; the report shows the real numbers.
- Public RPC/API providers may throttle shared exit IPs; failures appear in the report.
- Each Node process gets a fresh Nym identity (the SDK uses in-memory storage in Node).
- Testnet only. The wallet file is a throwaway burner.

## License

MIT

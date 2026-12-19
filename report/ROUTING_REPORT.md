# Routing Report - Nym BNB Shield

Generated: 2026-12-17T06:43:50.571Z  |  Node v26.13.1  |  runs per flow: 3

## 1. Summary

| Check | Result |
|---|---|
| Declared flows reached over the mixnet | 7/7 PASS |
| Undeclared flows seen at runtime | 0 PASS |
| Application flows that used clearnet in product phase | 0 PASS |
| Exit IP differs from real IP | PASS |
| Bypass attempts blocked by egress guard | 4/4 PASS |
| Static scan: no direct network API in app code | PASS |
| End-to-end BSC testnet transaction via mixnet | SUCCESS |

## 2. Flow inventory (every outbound flow, and its route)

| Flow id | Type | Route | Purpose | Reached over mixnet |
|---|---|---|---|---|
| rpc.bsc | rpc | mixnet | BSC testnet JSON-RPC (balance, nonce, gas, send tx, receipts) | yes |
| rpc.bsc.call | rpc | mixnet | eth_call to read a BEP-20 contract (WBNB symbol) | yes |
| rpc.opbnb | rpc | mixnet | opBNB testnet JSON-RPC block height | yes |
| ws.bsc.newheads | ws | mixnet | WebSocket subscription to new BSC testnet blocks | yes |
| api.price | http | mixnet | BNB/USD price API | yes |
| api.ipecho | http | mixnet | Echo service, used to prove the exit IP differs from the real IP | yes |
| dns.resolve | dns | mixnet | Hostname resolution over DoH inside the mixnet (no system DNS) | yes |

## 3. Clearnet exceptions (all of them, explained)

| Exception | Where | Why it exists |
|---|---|---|
| Nym client infrastructure | validator.nymtech.net:443 (6 conn.) | Needed by the Nym client itself: encrypted, padded link to the entry gateway and the network topology. By Nym's design the gateway sees that this IP uses Nym, not the destinations or contents. |
| Nym client infrastructure | nym-exit.ch-4.spectredao.net:9001 (4 conn.) | Needed by the Nym client itself: encrypted, padded link to the entry gateway and the network topology. By Nym's design the gateway sees that this IP uses Nym, not the destinations or contents. |
| Clearnet baseline measurement | before the tunnel starts, `baseline.mjs` only | Deliberate comparison run (IP + latency without the mixnet). Not part of the product; the guard is off only in this phase. |
| Bypass self-test | after the guard is armed | Deliberate attempts that must fail (section 5). |

No other clearnet connection exists. The application code has no direct network API (section 5).

## 4. Source IP seen by an echo service

| Path | IP seen (masked) |
|---|---|
| Without mixnet (baseline) | 116.96.*.* |
| Through the Nym mixnet | 85.17.*.* |

The last two IPv4 octets are masked so this public report does not reveal the operator.

## 5. Protection against accidental bypass

Three layers:

1. **Egress guard (runtime).** After the Nym tunnel is up, the guard patches `net.Socket.connect`, `dns.lookup`, `dns.promises.lookup` and UDP `send`. Any connection that is not loopback and not a Nym infrastructure host is destroyed and logged as a violation.
2. **Process-wide ethers transport.** `FetchRequest.registerGetUrl(mixGetUrl)` makes the mixnet the default HTTP transport for every ethers request, even in code that forgets to configure one.
3. **Static scan.** A test fails the build if any application file uses `fetch()`, `http(s).request`, `net`, native `WebSocket`, system DNS, UDP, child processes or a third-party HTTP client.

Deliberate bypass attempts made while the guard was armed:

| Attempt | Blocked | Detail |
|---|---|---|
| global fetch() to the IP echo service | yes | EgressGuard blocked direct connection to api.ipify.org:443 |
| ethers default HTTP transport to the BSC RPC | yes | not a direct connection: rerouted through the mixnet by the process-wide transport |
| system DNS lookup (dns.lookup) for example.com | yes | EgressGuard blocked DNS lookup for example.com |
| raw TCP socket to 1.1.1.1:443 | yes | EgressGuard blocked direct connection to 1.1.1.1:443 |

Violations recorded by the guard: 3. Files scanned statically: 10 (exempt by design: baseline.mjs, guard.mjs, scan.mjs). Findings: 0.

## 6. Latency: with and without the mixnet (median over runs)

| Flow | Type | Without mixnet | Through mixnet | Overhead | OK runs (base / mix) |
|---|---|---|---|---|---|
| rpc.bsc | rpc | 114 ms | 733 ms | 6.4x | 3/3 / 3/3 |
| rpc.bsc.call | rpc | 107 ms | 759 ms | 7.1x | 3/3 / 3/3 |
| rpc.opbnb | rpc | 113 ms | 715 ms | 6.3x | 3/3 / 3/3 |
| ws.bsc.newheads | ws | 382 ms | 2387 ms | 6.2x | 3/3 / 3/3 |
| api.price | http | 88 ms | 1993 ms | 22.6x | 3/3 / 3/3 |
| api.ipecho | http | 373 ms | 738 ms | 2.0x | 3/3 / 3/3 |
| dns.resolve | dns | 0 ms | 0 ms | 0.1x | 3/3 / 3/3 |

Mixnet latency is higher by design: packets are delayed and mixed with cover traffic. The warm-up request after tunnel start is excluded.

## 7. End-to-end BNB Chain transaction

- Network: BSC testnet (chain id 97)
- From: 0x3DC0F6d04e0E67132e63c6B00505CCb003bba898  ->  To: 0x3bAa9D70e4F049a2Ec20f01d1073F905ef0CD51d  |  Value: 0.001 tBNB
- Tx hash: `0x2eb9df3275ff8b92c9888bd8a625b871444f231767cbe8f9ea7cf719dce387b9`
- Explorer: https://testnet.bscscan.com/tx/0x2eb9df3275ff8b92c9888bd8a625b871444f231767cbe8f9ea7cf719dce387b9
- Status: success in block 148952866
- Signed locally. Broadcast and receipt polling went through the Nym mixnet.

## 8. Scope and honest limits

- This project protects **network metadata** (who is talking to which RPC/API, from which IP). It does not hide onchain addresses (out of scope for the Nym track).
- The exit gateway can see destination IP and port. HTTPS/WSS keeps contents end-to-end encrypted to the destination.
- The guard covers the Node process (sockets, DNS, UDP). It cannot see child processes or other programs on the machine; the static scan forbids child processes in app code.
- Public RPC/API providers may rate-limit or block shared exit IPs; failures are reported above, not hidden.
- Testnet only. The wallet is a throwaway burner and the code refuses any chain other than BSC testnet (97).

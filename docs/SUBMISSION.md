# Submission checklist - BNB Chain Privacy Hackathon, Nym track

Deadline: 15 Jan 2027, 23:59 UTC. Submit a few days early.

Required by the organizer: project codebase link, app website, an X post introducing the product, a video pitch. Track-specific: a routing report (see below).

## Judging weights (Nym track)
| Criterion | Weight | Where we answer it |
|---|---|---|
| Network-flow coverage | 30% | Flow inventory + runtime coverage check + static scan |
| Routing report | 25% | `out/ROUTING_REPORT.*` (flows, exceptions, IP compare, bypass check, latency x7) |
| End-to-end BNB Chain functionality | 25% | Local-sign + mixnet-broadcast testnet tx, agent loop |
| Use of BNB stack | 20% | BSC testnet + opBNB testnet RPC, WebSocket subscriptions, BEP-20 read |

## Out of scope (do not claim)
Grid trading, MEV-sensitive swaps, bulk uploads, B402 merchant-to-facilitator traffic, onchain address privacy.

## Steps
1. [you] Register on HackQuest: https://www.hackquest.io/hackathons/BNB-Privacy-Hackathon and join the builder Telegram.
2. [you] Run the four .bat files (see SETUP_VI.md). Send me `out/routing-report.json`.
3. [me] Review the numbers, fix anything that failed, tune the project.
4. [you] Create a public GitHub repo, upload the project (without `.wallet.json`, `node_modules`, `out/` raw logs; keep the final report). Mine can write the README/description text.
5. [me] Demo website (single page with the report embedded) and video pitch.
6. [you] Post on X (draft below), then submit all four links on HackQuest.

## X post draft
> Your wallet's ZK proofs hide the chain. Your RPC calls still hand over your IP.
> Nym BNB Shield routes every request of a BNB Chain agent through the @nymproject mixnet, blocks anything that tries to leave directly, and generates a routing report as proof. Built for the BNB Chain Privacy Hackathon.
> [video] [repo]

## Video pitch outline (2-3 min)
1. 0:00 The leak: an RPC provider log showing a real IP and the wallet's queries.
2. 0:25 What Nym BNB Shield does, one diagram.
3. 0:50 Live: `npm run report`, the flow table filling in.
4. 1:30 Bypass attempt blocked by the guard.
5. 1:50 IP with and without the mixnet; latency table, honest about the cost.
6. 2:20 The testnet transaction on the explorer. Limits and next steps.

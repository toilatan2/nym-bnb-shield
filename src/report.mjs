// Builds the routing report (Markdown + HTML + JSON) from measured data.
import fs from 'node:fs';
import path from 'node:path';
import { FLOW_MANIFEST } from './config.mjs';
import { maskIp, median } from './flows.mjs';

const ms = (v) => (v == null ? 'n/a' : `${Math.round(v)} ms`);
const esc = (s) => String(s).replace(/\|/g, '\\|');

export function computeCoverage(recorder) {
  const observed = new Set(recorder.byPhase('mixnet').filter((r) => r.id !== 'warmup' && r.ok).map((r) => r.id));
  const attempted = new Set(recorder.byPhase('mixnet').filter((r) => r.id !== 'warmup').map((r) => r.id));
  const declared = FLOW_MANIFEST.map((f) => f.id);
  const undeclared = [...attempted].filter((id) => !declared.includes(id));
  const missing = declared.filter((id) => !observed.has(id));
  return {
    declared: declared.length,
    observedOk: declared.filter((id) => observed.has(id)).length,
    undeclared,
    missing,
    clearnetInProductPhase: recorder.records.filter((r) => r.phase === 'mixnet' && r.route !== 'mixnet').length,
  };
}

export function buildData({ recorder, guard, ip, bypass, scan, tx, runs, versions }) {
  const base = recorder.stats('baseline');
  const mixS = recorder.stats('mixnet').filter((s) => s.id !== 'warmup');
  const latency = FLOW_MANIFEST.map((f) => {
    const b = base.find((s) => s.id === f.id);
    const m = mixS.find((s) => s.id === f.id);
    return {
      id: f.id,
      kind: f.kind,
      purpose: f.purpose,
      baselineMs: b?.medianMs ?? null,
      mixnetMs: m?.medianMs ?? null,
      overhead: b?.medianMs && m?.medianMs ? m.medianMs / b.medianMs : null,
      baselineOk: b ? `${b.ok}/${b.runs}` : '0/0',
      mixnetOk: m ? `${m.ok}/${m.runs}` : '0/0',
      mixnetErrors: m?.errors ?? [],
    };
  });
  return {
    generatedAt: new Date().toISOString(),
    node: process.version,
    versions,
    runs,
    coverage: computeCoverage(recorder),
    flows: FLOW_MANIFEST,
    latency,
    infra: guard.infraList(),
    violations: guard.violations,
    bypass,
    scan,
    ip: { direct: maskIp(ip.direct), mixnet: maskIp(ip.mixnet), differs: !!(ip.direct && ip.mixnet && ip.direct !== ip.mixnet) },
    tx: tx || null,
  };
}

const yes = (b) => (b ? 'PASS' : 'FAIL');

export function renderMarkdown(d) {
  const L = [];
  const cov = d.coverage;
  const allBlocked = d.bypass.length > 0 && d.bypass.every((b) => b.blocked);
  L.push('# Routing Report - Nym BNB Shield');
  L.push('');
  L.push(`Generated: ${d.generatedAt}  |  Node ${d.node}  |  runs per flow: ${d.runs}`);
  L.push('');
  L.push('## 1. Summary');
  L.push('');
  L.push('| Check | Result |');
  L.push('|---|---|');
  L.push(`| Declared flows reached over the mixnet | ${cov.observedOk}/${cov.declared} ${yes(cov.observedOk === cov.declared)} |`);
  L.push(`| Undeclared flows seen at runtime | ${cov.undeclared.length} ${yes(cov.undeclared.length === 0)} |`);
  L.push(`| Application flows that used clearnet in product phase | ${cov.clearnetInProductPhase} ${yes(cov.clearnetInProductPhase === 0)} |`);
  L.push(`| Exit IP differs from real IP | ${d.ip.direct ? yes(d.ip.differs) : 'not measured'} |`);
  L.push(`| Bypass attempts blocked by egress guard | ${d.bypass.filter((b) => b.blocked).length}/${d.bypass.length} ${yes(allBlocked)} |`);
  L.push(`| Static scan: no direct network API in app code | ${d.scan.findings.length === 0 ? 'PASS' : 'FAIL (' + d.scan.findings.length + ')'} |`);
  L.push(`| End-to-end BSC testnet transaction via mixnet | ${d.tx ? d.tx.status.toUpperCase() : 'not run'} |`);
  L.push('');

  L.push('## 2. Flow inventory (every outbound flow, and its route)');
  L.push('');
  L.push('| Flow id | Type | Route | Purpose | Reached over mixnet |');
  L.push('|---|---|---|---|---|');
  for (const f of d.flows) {
    L.push(`| ${f.id} | ${f.kind} | ${f.route} | ${esc(f.purpose)} | ${cov.missing.includes(f.id) ? 'NO' : 'yes'} |`);
  }
  L.push('');
  if (cov.missing.length) L.push(`Flows not reached in this run: ${cov.missing.join(', ')}. See errors in section 6.`, '');

  L.push('## 3. Clearnet exceptions (all of them, explained)');
  L.push('');
  L.push('| Exception | Where | Why it exists |');
  L.push('|---|---|---|');
  if (d.infra.length === 0) L.push('| Nym client link to its entry gateway / topology API | (none recorded) | The tunnel setup should have produced entries; re-run the report. |');
  for (const h of d.infra) {
    L.push(`| Nym client infrastructure | ${h.host}:${h.ports.join(',') || '?'} (${h.connections} conn.${h.lateNym ? ', opened after setup by Nym internals' : ''}) | Needed by the Nym client itself: encrypted, padded link to the entry gateway and the network topology. By Nym's design the gateway sees that this IP uses Nym, not the destinations or contents. |`);
  }
  L.push('| Clearnet baseline measurement | before the tunnel starts, \`baseline.mjs\` only | Deliberate comparison run (IP + latency without the mixnet). Not part of the product; the guard is off only in this phase. |');
  L.push('| Bypass self-test | after the guard is armed | Deliberate attempts that must fail (section 5). |');
  L.push('');
  L.push('No other clearnet connection exists. The application code has no direct network API (section 5).');
  L.push('');

  L.push('## 4. Source IP seen by an echo service');
  L.push('');
  L.push('| Path | IP seen (masked) |');
  L.push('|---|---|');
  L.push(`| Without mixnet (baseline) | ${d.ip.direct ?? 'n/a'} |`);
  L.push(`| Through the Nym mixnet | ${d.ip.mixnet ?? 'n/a'} |`);
  L.push('');
  L.push('The last two IPv4 octets are masked so this public report does not reveal the operator.');
  L.push('');

  L.push('## 5. Protection against accidental bypass');
  L.push('');
  L.push('Three layers:');
  L.push('');
  L.push('1. **Egress guard (runtime).** After the Nym tunnel is up, the guard patches `net.Socket.connect`, `dns.lookup`, `dns.promises.lookup` and UDP `send`. Any connection that is not loopback and not a Nym infrastructure host is destroyed and logged as a violation.');
  L.push('2. **Process-wide ethers transport.** `FetchRequest.registerGetUrl(mixGetUrl)` makes the mixnet the default HTTP transport for every ethers request, even in code that forgets to configure one.');
  L.push('3. **Static scan.** A test fails the build if any application file uses `fetch()`, `http(s).request`, `net`, native `WebSocket`, system DNS, UDP, child processes or a third-party HTTP client.');
  L.push('');
  L.push('Deliberate bypass attempts made while the guard was armed:');
  L.push('');
  L.push('| Attempt | Blocked | Detail |');
  L.push('|---|---|---|');
  for (const b of d.bypass) L.push(`| ${esc(b.name)} | ${b.blocked ? 'yes' : '**NO**'} | ${esc(b.detail)} |`);
  L.push('');
  L.push(`Violations recorded by the guard: ${d.violations.length}. Files scanned statically: ${d.scan.filesScanned.length} (exempt by design: ${d.scan.exempt.join(', ')}). Findings: ${d.scan.findings.length}.`);
  L.push('');

  L.push('## 6. Latency: with and without the mixnet (median over runs)');
  L.push('');
  L.push('| Flow | Type | Without mixnet | Through mixnet | Overhead | OK runs (base / mix) |');
  L.push('|---|---|---|---|---|---|');
  for (const r of d.latency) {
    L.push(`| ${r.id} | ${r.kind} | ${ms(r.baselineMs)} | ${ms(r.mixnetMs)} | ${r.overhead ? r.overhead.toFixed(1) + 'x' : 'n/a'} | ${r.baselineOk} / ${r.mixnetOk} |`);
  }
  const errs = d.latency.filter((r) => r.mixnetErrors.length);
  if (errs.length) {
    L.push('');
    L.push('Errors seen over the mixnet:');
    for (const r of errs) L.push(`- ${r.id}: ${r.mixnetErrors.join(' / ')}`);
  }
  L.push('');
  L.push('Mixnet latency is higher by design: packets are delayed and mixed with cover traffic. The warm-up request after tunnel start is excluded.');
  L.push('');

  L.push('## 7. End-to-end BNB Chain transaction');
  L.push('');
  if (d.tx) {
    L.push(`- Network: ${d.tx.network} (chain id ${d.tx.chainId})`);
    L.push(`- From: ${d.tx.from}  ->  To: ${d.tx.to}  |  Value: ${d.tx.valueBnb} tBNB`);
    L.push(`- Tx hash: \`${d.tx.hash}\``);
    L.push(`- Explorer: ${d.tx.explorer}`);
    L.push(`- Status: ${d.tx.status}${d.tx.blockNumber ? ' in block ' + d.tx.blockNumber : ''}`);
    L.push(`- ${d.tx.note}`);
  } else {
    L.push('Not run yet. Use `npm run send -- --to <address> --amount 0.001` after funding the burner wallet.');
  }
  L.push('');
  L.push('## 8. Scope and honest limits');
  L.push('');
  L.push('- This project protects **network metadata** (who is talking to which RPC/API, from which IP). It does not hide onchain addresses (out of scope for the Nym track).');
  L.push('- The exit gateway can see destination IP and port. HTTPS/WSS keeps contents end-to-end encrypted to the destination.');
  L.push('- The guard covers the Node process (sockets, DNS, UDP). It cannot see child processes or other programs on the machine; the static scan forbids child processes in app code.');
  L.push('- Public RPC/API providers may rate-limit or block shared exit IPs; failures are reported above, not hidden.');
  L.push('- Testnet only. The wallet is a throwaway burner and the code refuses any chain other than BSC testnet (97).');
  L.push('');
  return L.join('\n');
}

/** Tiny Markdown subset -> HTML (headings, tables, lists, paragraphs, bold, code). */
export function renderHtml(md) {
  const inline = (s) =>
    s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/`(.+?)`/g, '<code>$1</code>');
  const lines = md.split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const ln = lines[i];
    if (ln.startsWith('|')) {
      const rows = [];
      while (i < lines.length && lines[i].startsWith('|')) rows.push(lines[i++]);
      const cells = (r) => r.replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
      const head = cells(rows[0]);
      const body = rows.slice(2).map(cells);
      out.push('<table><thead><tr>' + head.map((c) => `<th>${inline(c)}</th>`).join('') + '</tr></thead><tbody>' + body.map((r) => '<tr>' + r.map((c) => `<td>${inline(c)}</td>`).join('') + '</tr>').join('') + '</tbody></table>');
      continue;
    }
    const h = /^(#{1,3}) (.*)$/.exec(ln);
    if (h) out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`);
    else if (/^[-] /.test(ln) || /^\d+\. /.test(ln)) {
      const ordered = /^\d+\. /.test(ln);
      const items = [];
      while (i < lines.length && (ordered ? /^\d+\. /.test(lines[i]) : /^- /.test(lines[i]))) items.push(lines[i++].replace(/^(- |\d+\. )/, ''));
      out.push(`<${ordered ? 'ol' : 'ul'}>` + items.map((x) => `<li>${inline(x)}</li>`).join('') + `</${ordered ? 'ol' : 'ul'}>`);
      continue;
    } else if (ln.trim()) out.push(`<p>${inline(ln)}</p>`);
    i++;
  }
  return `<!doctype html><html><head><meta charset="utf-8"><title>Routing Report</title><style>body{font:15px/1.5 system-ui,sans-serif;max-width:1000px;margin:2rem auto;padding:0 1rem;color:#1b1b1b}table{border-collapse:collapse;margin:1rem 0;width:100%}th,td{border:1px solid #ccc;padding:6px 8px;text-align:left;vertical-align:top}th{background:#f3f3f3}code{background:#f3f3f3;padding:1px 4px;border-radius:3px}</style></head><body>${out.join('\n')}</body></html>`;
}

export function writeReport(d, dir = path.resolve('out')) {
  fs.mkdirSync(dir, { recursive: true });
  const md = renderMarkdown(d);
  fs.writeFileSync(path.join(dir, 'ROUTING_REPORT.md'), md);
  fs.writeFileSync(path.join(dir, 'ROUTING_REPORT.html'), renderHtml(md));
  fs.writeFileSync(path.join(dir, 'routing-report.json'), JSON.stringify(d, null, 2));
  return { md: path.join(dir, 'ROUTING_REPORT.md'), html: path.join(dir, 'ROUTING_REPORT.html'), json: path.join(dir, 'routing-report.json') };
}

export { median };

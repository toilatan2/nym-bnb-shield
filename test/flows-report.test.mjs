import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FlowRecorder, maskIp, median } from '../src/flows.mjs';
import { EgressGuard } from '../src/guard.mjs';
import { FLOW_MANIFEST } from '../src/config.mjs';
import { buildData, renderMarkdown, renderHtml, writeReport } from '../src/report.mjs';
import { scanSources } from '../src/scan.mjs';

test('median and maskIp', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([1, 2, 3, 4]), 2.5);
  assert.equal(maskIp('113.190.12.34'), '113.190.*.*');
});

test('recorder tracks ok and failed flows and computes stats', async () => {
  const r = new FlowRecorder();
  await r.track({ id: 'a', kind: 'http', route: 'mixnet', phase: 'mixnet' }, async () => 1);
  await assert.rejects(r.track({ id: 'a', kind: 'http', route: 'mixnet', phase: 'mixnet' }, async () => { throw new Error('boom'); }));
  const s = r.stats('mixnet');
  assert.equal(s[0].runs, 2);
  assert.equal(s[0].ok, 1);
  assert.deepEqual(s[0].errors, ['boom']);
});

function fakeRecorder() {
  const r = new FlowRecorder();
  for (const f of FLOW_MANIFEST) {
    r.add({ id: f.id, kind: f.kind, route: 'clearnet', phase: 'baseline', ms: 100 });
    r.add({ id: f.id, kind: f.kind, route: 'mixnet', phase: 'mixnet', ms: 900 });
  }
  return r;
}

test('report: full coverage passes and renders every section', () => {
  const guard = new EgressGuard();
  guard._record('tcp', 'x', 1, ''); // off mode, nothing recorded
  guard.setMode('learn');
  guard._record('tcp', 'gateway.example', 443, '');
  const data = buildData({
    recorder: fakeRecorder(), guard,
    ip: { direct: '1.2.3.4', mixnet: '5.6.7.8' },
    bypass: [{ name: 'a', blocked: true, detail: 'x' }, { name: 'b', blocked: true, detail: 'y' }],
    scan: scanSources(path.resolve('src')), tx: null, runs: 3, versions: {},
  });
  assert.equal(data.coverage.observedOk, FLOW_MANIFEST.length);
  assert.equal(data.coverage.undeclared.length, 0);
  assert.equal(data.ip.differs, true);
  assert.equal(data.ip.direct, '1.2.*.*');
  const md = renderMarkdown(data);
  for (const h of ['## 1. Summary', '## 3. Clearnet exceptions', '## 5. Protection', '## 6. Latency', '## 7. End-to-end']) assert.ok(md.includes(h), h);
  assert.ok(md.includes('gateway.example'));
  assert.ok(md.includes('9.0x'));
  assert.ok(renderHtml(md).includes('<table>'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rep-'));
  const files = writeReport(data, dir);
  assert.ok(fs.existsSync(files.md) && fs.existsSync(files.html) && fs.existsSync(files.json));
});

test('report: an undeclared flow and a clearnet product flow are flagged', () => {
  const r = fakeRecorder();
  r.add({ id: 'sneaky', kind: 'http', route: 'mixnet', phase: 'mixnet', ms: 1 });
  r.add({ id: 'rpc.bsc', kind: 'rpc', route: 'clearnet', phase: 'mixnet', ms: 1 });
  const data = buildData({ recorder: r, guard: new EgressGuard(), ip: {}, bypass: [], scan: { filesScanned: [], exempt: [], findings: [] }, tx: null, runs: 1, versions: {} });
  assert.deepEqual(data.coverage.undeclared, ['sneaky']);
  assert.equal(data.coverage.clearnetInProductPhase, 1);
  assert.ok(renderMarkdown(data).includes('FAIL'));
});

test('static scan: application code has no direct network API', () => {
  const res = scanSources(path.resolve('src'));
  assert.deepEqual(res.findings, []);
  assert.ok(res.filesScanned.length >= 8);
});

test('static scan detects violations', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scan-'));
  fs.writeFileSync(path.join(dir, 'bad.mjs'), "import axios from 'axios';\nconst r = await fetch('https://x');\nconst s = 'fetch(not code)';\n");
  const res = scanSources(dir);
  const rules = res.findings.map((f) => f.rule).sort();
  assert.deepEqual(rules, ['global fetch()', 'third-party HTTP client']);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import dns from 'node:dns';
import { EgressGuard, parseConnectArgs, isLoopback } from '../src/guard.mjs';

test('parseConnectArgs handles the common signatures', () => {
  assert.deepEqual(parseConnectArgs([{ host: 'a.com', port: 443 }]), { host: 'a.com', port: 443 });
  assert.deepEqual(parseConnectArgs([443, 'a.com']), { host: 'a.com', port: 443 });
  assert.equal(parseConnectArgs(['/tmp/x.sock']).unix, true);
  assert.equal(isLoopback('127.0.0.1'), true);
  assert.equal(isLoopback('example.com'), false);
});

test('armed guard blocks direct connections, allows loopback, allows learned infra', async () => {
  const guard = new EgressGuard({ infraSuffixes: ['nymtech.net'] });
  guard.install();
  try {
    // loopback server
    const srv = http.createServer((_, res) => res.end('ok'));
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const port = srv.address().port;

    // learn mode records, never blocks
    guard.setMode('learn');
    await new Promise((resolve) => {
      const s = net.connect({ host: '127.0.0.1', port }, () => { s.destroy(); resolve(); });
    });
    // simulate Nym learning an infra host (record only; no real connect)
    guard._record('tcp', 'gw1.example-nym.test', 443, 'at x (node_modules/@nymproject/mix-tunnel/x.js)');
    assert.equal(guard.infraList().length, 1);

    guard.setMode('armed');
    // loopback still fine
    await new Promise((resolve, reject) => {
      const s = net.connect({ host: '127.0.0.1', port }, () => { s.destroy(); resolve(); });
      s.on('error', reject);
    });
    // app code connecting elsewhere is blocked and logged
    const err = await new Promise((resolve) => {
      const s = net.connect({ host: '203.0.113.9', port: 443 });
      s.on('error', resolve);
      s.on('connect', () => resolve(null));
    });
    assert.ok(err && err.code === 'EGRESS_BLOCKED', 'direct connect must be blocked');
    assert.ok(guard.violations.some((v) => v.host === '203.0.113.9'));

    // system DNS blocked
    await assert.rejects(dns.promises.lookup('example.com'), (e) => e.code === 'EGRESS_BLOCKED');
    assert.ok(guard.violations.some((v) => v.kind === 'dns'));

    // suffix-based infra host is allowed by policy
    assert.equal(guard._record('tcp', 'validator.nymtech.net', 443, '').allow, true);
    // a Nym-internal call (by stack) to a new host is allowed and learned, an app call is not
    assert.equal(guard._record('tcp', 'gw2.example-nym.test', 443, 'at y (node_modules/@nymproject/mix-tunnel/y.js)').allow, true);
    assert.equal(guard._record('tcp', 'evil.example.test', 443, 'at z (src/chain.mjs:1:1)').allow, false);
    srv.close();
  } finally {
    guard.uninstall();
  }
});

test('off mode records nothing and allows everything', () => {
  const guard = new EgressGuard();
  assert.equal(guard._record('tcp', 'anything.test', 1, '').allow, true);
  assert.equal(guard.infraList().length, 0);
});

test('parseConnectArgs unwraps the normalised array used by net.createConnection', () => {
  assert.deepEqual(parseConnectArgs([[{ host: 'a.com', port: 443 }, () => {}]]), { host: 'a.com', port: 443 });
});

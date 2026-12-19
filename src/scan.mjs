// Static coverage scan: proves no application source file reaches the network
// except through the mixnet wrapper. baseline.mjs (clearnet baseline + bypass
// self-test), guard.mjs (the guard itself) and this file are exempt by design.
import fs from 'node:fs';
import path from 'node:path';

export const EXEMPT = new Set(['baseline.mjs', 'guard.mjs', 'scan.mjs']);

export const FORBIDDEN = [
  { name: 'global fetch()', re: /(?<![\w.])fetch\s*\(/ },
  { name: 'node http/https request', re: /\bhttps?\.(request|get)\s*\(/ },
  { name: 'node net connect', re: /\bnet\.(connect|createConnection|Socket)\b/ },
  { name: 'native WebSocket', re: /new\s+WebSocket\s*\(/ },
  { name: 'XMLHttpRequest', re: /XMLHttpRequest/ },
  { name: 'third-party HTTP client', raw: true, re: /from\s+['"](axios|node-fetch|got|undici|request)['"]/ },
  { name: 'system DNS', re: /\bdns\.(lookup|resolve\w*)\s*\(|\bdns\.promises\b/ },
  { name: 'UDP sockets', raw: true, re: /^\s*import\b.*(node:dgram|['"]dgram['"])/ },
  { name: 'child process', raw: true, re: /^\s*import\b.*(node:child_process|['"]child_process['"])/ },
];

export function scanSources(srcDir) {
  const findings = [];
  const files = fs.readdirSync(srcDir).filter((f) => f.endsWith('.mjs'));
  for (const f of files) {
    if (EXEMPT.has(f)) continue;
    const lines = fs.readFileSync(path.join(srcDir, f), 'utf8').split('\n');
    lines.forEach((line, i) => {
      // string literals are blanked so documentation text cannot trigger a rule;
      // import rules (raw) look at the original line because the module name is a string.
      const code = line.replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`/g, "''").replace(/\/\/.*$/, '');
      for (const rule of FORBIDDEN) {
        if (rule.re.test(rule.raw ? line : code)) findings.push({ file: f, line: i + 1, rule: rule.name, text: line.trim().slice(0, 100) });
      }
    });
  }
  return { filesScanned: files.filter((f) => !EXEMPT.has(f)), exempt: [...EXEMPT], findings };
}

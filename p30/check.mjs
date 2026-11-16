import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { requireThat, sha256 } from '../src/core.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const P30 = resolve(ROOT, 'p30');
const logs = [];
const before = JSON.parse(readFileSync(resolve(P30, 'evidence/preservation-before.json')));

function preserved() {
  for (const [path, expected] of Object.entries(before.files)) requireThat(sha256(readFileSync(resolve(ROOT, path))) === expected, 'P30_ACCEPTED_BASELINE_CHANGED');
  return { unchanged: true, files: Object.keys(before.files).length };
}

function run(args) {
  const result = spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', timeout: 30000, maxBuffer: 65536 });
  logs.push(`node ${args.join(' ')}\n${result.stdout ?? ''}${result.stderr ?? ''}`);
  requireThat(!result.error && result.status === 0, 'P30_FOCUSED_CHECK_FAILED');
  return result.stdout;
}

process.umask(0o077);
try {
  requireThat(process.versions.node === '22.23.2', 'P30_NODE_VERSION');
  preserved();
  run(['--check', 'p30/authority-boundary.test.mjs']);
  run(['--check', 'p30/check.mjs']);
  const output = run(['--test', 'p30/authority-boundary.test.mjs']);
  requireThat(/# pass 6\n/.test(output) && /# fail 0\n/.test(output), 'P30_TEST_COUNT');
  const results = JSON.parse(readFileSync(resolve(P30, 'evidence/regression-results.json')));
  const status = { scope: 'P30 signer authority-boundary readiness', passed: true, node: process.versions.node, command: 'node p30/check.mjs', test_groups: 6, failed: 0, observations: results.observation_count, synthetic: true, fixture_signatures_created: 0, operational_signatures_created: 0, rust_rebuilds: 0, m1_full_suite_reruns: 0, m2_campaign_reruns: 0, preservation: preserved(), public_reference_sha256: sha256(readFileSync(resolve(P30, 'public-reference.json'))), source_sha256: Object.fromEntries(['authority-boundary.test.mjs', 'check.mjs'].map(path => [path, sha256(readFileSync(resolve(P30, path)))])) };
  writeFileSync(resolve(P30, 'evidence/validation.json'), JSON.stringify(status, null, 2) + '\n', { mode: 0o600 });
  console.log(JSON.stringify(status));
} catch (error) {
  console.error(JSON.stringify({ passed: false, error: error.code ?? 'P30_CHECK_FAILED', details: logs.at(-1)?.slice(-7000) }));
  process.exitCode = 1;
} finally { writeFileSync(resolve(P30, 'evidence/check.log'), logs.join('\n'), { mode: 0o600 }); }

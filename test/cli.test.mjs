import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { once } from 'node:events';
import { directory, fixture, ROOT } from './helpers.mjs';

const cli = resolve(ROOT, 'src/cli.mjs');
const run = (args, options = {}) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', timeout: 10000, ...options });
const output = result => { assert.equal(result.status, 0, result.stderr); return JSON.parse(result.stdout); };

test('CLI performs isolated inspection, operational decisions, pagination, audit verification and controlled shutdown', async test => {
  const path = directory(test);
  const sample = await fixture(test);
  const requestPath = resolve(path, 'request.json');
  writeFileSync(requestPath, JSON.stringify(sample.request), { mode: 0o600 });
  output(run(['init', '--data-dir', path]));
  const inspection = output(run(['inspect', requestPath]));
  assert.equal(inspection.authority, 'none');
  const first = output(run(['decide', requestPath, '--data-dir', path]));
  assert.equal(first.decision.status, 'unavailable');
  assert.equal(first.signature, null);
  const retry = output(run(['decide', '-', '--data-dir', path], { input: JSON.stringify(sample.request) }));
  assert.equal(retry.identity, first.identity);
  assert.equal(retry.duplicate, true);
  assert.equal(output(run(['get', first.identity, '--data-dir', path])).signature, null);
  assert.equal(output(run(['list', '--data-dir', path, '--limit', '1'])).decisions.length, 1);
  assert.equal(output(run(['audit', '--data-dir', path])).events.length, 1);
  const tip = output(run(['verify', '--data-dir', path])).audit_tip;
  assert.equal(output(run(['verify', '--data-dir', path, '--anchor', tip])).integrity, 'ok');
  assert.equal(output(run(['shutdown', '--data-dir', path])).admission, 'stopped');
  assert.equal(run(['decide', requestPath, '--data-dir', path]).status, 1);
  assert.equal(output(run(['status', '--data-dir', path])).admission, 'stopped');
  assert.equal(output(run(['resume', '--data-dir', path])).admission, 'open');
  assert.equal(output(run(['recover', '--data-dir', path])).pending_marked_unknown, 0);
});

test('CLI keeps fixture signatures out of normal responses and rejects a fixture database in operational mode', test => {
  const path = directory(test);
  const demo = output(run(['fixture-demo', '--data-dir', path]));
  assert.equal(demo.signature_verified, true);
  assert.equal(demo.fixture_signature, undefined);
  assert.equal(demo.chain_observations, 'none');
  assert.equal(run(['status', '--data-dir', path]).status, 1);
  const record = output(run(['get', demo.identity, '--data-dir', path, '--fixture']));
  assert.equal(record.signature, null);
  const explicit = output(run(['fixture-demo', '--data-dir', path, '--include-signature']));
  assert.equal(explicit.fixture_signature.signature.length, 128);
  assert.equal(explicit.fixture_signature.authority, 'disposable-synthetic-fixture-only');
});

test('concurrent identical CLI requests produce one durable decision and one idempotent retry', async test => {
  const path = directory(test);
  const sample = await fixture(test);
  const requestPath = resolve(path, 'request.json');
  writeFileSync(requestPath, JSON.stringify(sample.request), { mode: 0o600 });
  output(run(['init', '--data-dir', path]));
  async function submit() {
    const child = spawn(process.execPath, [cli, 'decide', requestPath, '--data-dir', path], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', chunk => stdout += chunk);
    child.stderr.on('data', chunk => stderr += chunk);
    const [status] = await once(child, 'exit');
    assert.equal(status, 0, stderr);
    return JSON.parse(stdout);
  }
  const results = await Promise.all([submit(), submit()]);
  assert.equal(results[0].identity, results[1].identity);
  assert.deepEqual(results.map(result => result.duplicate).sort(), [false, true]);
  assert.equal(output(run(['audit', '--data-dir', path])).events.length, 1);
});

test('CLI rejects oversized, duplicate-field and unsupported requests with bounded errors', async test => {
  const sample = await fixture(test);
  const path = directory(test);
  for (const input of ['x'.repeat(65537), '{"a":1,"a":2}', JSON.stringify({ ...sample.request, trusted_context: {} })]) {
    const result = run(['inspect', '-'], { input });
    assert.equal(result.status, 1);
    const error = JSON.parse(result.stderr.split('\n').find(line => line.startsWith('{')));
    assert.equal(error.signing_enabled, false);
    assert(result.stderr.length < 1000);
  }
  const tooLarge = resolve(path, 'large.json');
  writeFileSync(tooLarge, 'x'.repeat(65537));
  assert.equal(run(['inspect', tooLarge]).status, 1);
  for (const args of [['sign', '-'], ['decide', '-'], ['status', '--data-dir', '/tmp/foreign'], ['init', '--data-dir', ROOT], ['inspect', '-', '--include-signature']]) assert.equal(run(args, { input: '{}' }).status, 1);
});

test('stdin has an absolute deadline, and process signals report an unknown durable outcome', async test => {
  const child = spawn(process.execPath, [cli, 'inspect', '-'], { stdio: ['pipe', 'pipe', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', chunk => stderr += chunk);
  const started = Date.now();
  const [code] = await once(child, 'exit');
  assert.equal(code, 1);
  assert(stderr.includes('INPUT_TIMEOUT'));
  assert(Date.now() - started < 5000);
  const interrupted = spawn(process.execPath, [cli, 'inspect', '-'], { stdio: ['pipe', 'pipe', 'pipe'] });
  let interruptedError = '';
  interrupted.stderr.on('data', chunk => interruptedError += chunk);
  await once(interrupted.stderr, 'data');
  interrupted.kill('SIGTERM');
  const [exitCode] = await once(interrupted, 'exit');
  assert.equal(exitCode, 143);
  assert(interruptedError.includes('inspect-store-before-retry'));
});

test('CLI cannot traverse a symlinked ancestor to write outside the signer directory', test => {
  const path = directory(test);
  const link = resolve(path, 'outside');
  const blocked = 'signer-isolation-must-not-create';
  const outsideRoot = resolve(ROOT, '..');
  symlinkSync(outsideRoot, link);
  assert.equal(run(['init', '--data-dir', resolve(link, blocked)]).status, 1);
  assert.equal(existsSync(resolve(outsideRoot, blocked)), false);
  const manifest = JSON.parse(readFileSync(resolve(ROOT, 'package-lock.json')));
  assert.equal(Object.keys(manifest.packages).length, 1);
});

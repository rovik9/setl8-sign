import assert from 'node:assert/strict';
import test from 'node:test';
import { chmodSync, readFileSync, symlinkSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';
import { canonical, sha256 } from '../src/core.mjs';
import { Store, verifySignature } from '../src/store.mjs';
import { decide, operationalResponse } from '../src/service.mjs';
import { FixtureSigner, releaseFixtureSignature } from '../src/fixture.mjs';
import { clone, directory, fixture, loaded, ROOT } from './helpers.mjs';

function open(test, mode = 'fixture', limits = {}) {
  const path = directory(test);
  const store = new Store(path, { mode, create: true, limits });
  test.after(() => store.close());
  return { store, path };
}

test('durable request identity survives restart; exact retry returns identical decision without audit growth', async test => {
  const { store, path } = open(test);
  const sample = await fixture(test);
  const first = await decide(store, sample.request, { loaded, fixtureContext: sample.context });
  const tip = store.tip();
  store.close();
  const reopened = new Store(path, { mode: 'fixture' });
  test.after(() => reopened.close());
  const retry = await decide(reopened, sample.request, { loaded, fixtureContext: sample.context });
  assert.equal(retry.duplicate, true);
  assert.deepEqual(retry.decision, first.decision);
  assert.deepEqual(reopened.tip(), tip);
  assert.equal(reopened.verify().decisions, 1);
});

test('different message, request claims or trusted context cannot reuse a prepared identity', async test => {
  const { store } = open(test);
  const sample = await fixture(test);
  const original = await decide(store, sample.request, { loaded, fixtureContext: sample.context });
  for (const change of [{ holder: 'other' }, { lease_epoch: '2' }, { last_valid_block_height: '99' }, { message_base64: Buffer.from([1, 2, 3]).toString('base64') }]) await assert.rejects(decide(store, { ...sample.request, ...change }, { loaded, fixtureContext: sample.context }), /IDENTITY_CONFLICT/);
  const context = clone(sample.context); context.origin.configuration_sha256 = '55'.repeat(32);
  await assert.rejects(decide(store, sample.request, { loaded, fixtureContext: context }), /IDENTITY_CONFLICT/);
  const afterFirst = store.tip();
  await assert.rejects(decide(store, sample.request, { loaded, fixtureContext: context }), /IDENTITY_CONFLICT/);
  assert.deepEqual(store.tip(), afterFirst);
  assert.deepEqual(store.get(original.identity).decision, original.decision);
  assert.equal(store.verify().decisions, 1);
});

test('fixture signatures cover every exact message byte; context changes prevent release', async test => {
  const { store } = open(test);
  const sample = await fixture(test, { format: 'v0', priority: '125' });
  const record = await decide(store, sample.request, { loaded, fixtureContext: sample.context });
  const signature = await sample.signer.signApproved(store, record.identity, sample.context, loaded);
  assert.equal(verifySignature(sample.request, signature), true);
  const bytes = Buffer.from(sample.request.message_base64, 'base64');
  for (let index = 0; index < bytes.length; index++) {
    const changed = Buffer.from(bytes); changed[index] ^= 1;
    assert.equal(verifySignature({ ...sample.request, message_base64: changed.toString('base64') }, signature), false);
  }
  for (const change of [context => context.origin.configuration_sha256 = '66'.repeat(32), context => context.fence.lease_epoch = '2', context => context.chain.sequence = '2']) {
    const context = clone(sample.context); change(context);
    await assert.rejects(releaseFixtureSignature(store, record.identity, context, loaded), /POLICY_CONTEXT_CHANGED/);
  }
  const retry = await sample.signer.signApproved(store, record.identity, sample.context, loaded);
  assert.equal(retry.signature, signature.signature);
  assert.equal(retry.duplicate, true);
  const normal = operationalResponse(store.get(record.identity));
  assert.equal(normal.signature, null);
  assert.equal(canonical(normal).includes(signature.signature), false);
});

test('approval snapshot retries remain historical and cannot release after trusted evidence expires', async test => {
  const { store } = open(test);
  const sample = await fixture(test);
  const record = await decide(store, sample.request, { loaded, fixtureContext: sample.context });
  const expiredCheck = await decide(store, sample.request, { loaded, fixtureContext: sample.context, now: sample.context.chain.valid_until_ms });
  assert.equal(expiredCheck.decision.status, 'fixture_approved');
  assert.equal(expiredCheck.current_check.status, 'refused');
  assert(expiredCheck.current_check.reasons.includes('CHAIN_EVIDENCE_STALE'));
  const expired = clone(sample.context); expired.chain.valid_until_ms = Date.now() - 1;
  await assert.rejects(sample.signer.signApproved(store, record.identity, expired, loaded), /POLICY_CONTEXT_CHANGED/);
});

test('approval holds a local account reservation across replacement attempts and lease expiry', async test => {
  const { store } = open(test);
  const sample = await fixture(test);
  const first = await decide(store, sample.request, { loaded, fixtureContext: sample.context });
  await sample.signer.signApproved(store, first.identity, sample.context, loaded);
  const context = clone(sample.context);
  context.fence.attempt_id = '2';
  const replacement = await decide(store, { ...sample.request, attempt_id: '2' }, { loaded, fixtureContext: context });
  assert.equal(replacement.decision.status, 'refused');
  assert.deepEqual(replacement.decision.reasons, ['ACCOUNT_RECONCILIATION_REQUIRED']);
  assert.equal(replacement.current_check.status, 'refused');
  assert.equal(store.verify().fixture_signatures, 1);
});

test('abrupt process death at every durable decision/signature boundary has explicit recovery behavior', async test => {
  for (const stage of ['before-decision-commit', 'after-decision', 'after-signing-started', 'after-signature-created', 'before-signature-commit', 'after-signature-committed']) {
    const path = directory(test);
    const child = spawnSync(process.execPath, [resolve(ROOT, 'test/crash-worker.mjs'), path, stage], { encoding: 'utf8', timeout: 10000 });
    assert.equal(child.signal, 'SIGKILL', child.stderr);
    const { identity } = JSON.parse(child.stdout.trim());
    const store = new Store(path, { mode: 'fixture' });
    test.after(() => store.close());
    const recovery = store.recover();
    if (stage === 'before-decision-commit') {
      assert.equal(store.verify().decisions, 0);
      assert.equal(store.tip().audit_sequence, 0);
      assert.throws(() => store.get(identity), /DECISION_NOT_FOUND/);
      continue;
    }
    const record = store.get(identity);
    const lostKey = new FixtureSigner();
    test.after(() => lostKey.close());
    if (stage === 'after-signature-committed') {
      assert.equal(record.state, 'FIXTURE_SIGNATURE');
      assert.equal(recovery.pending_marked_unknown, 0);
      assert.equal(verifySignature(record.request, await releaseFixtureSignature(store, identity, record.context, loaded)), true);
    } else if (stage === 'after-decision') {
      assert.equal(record.state, 'DECISION');
      await assert.rejects(lostKey.signApproved(store, identity, record.context, loaded), /DISPOSABLE_KEY_UNAVAILABLE/);
      assert.equal(store.verify().fixture_signatures, 0);
    } else {
      assert.equal(record.state, 'RECOVERY_REQUIRED');
      assert.equal(recovery.pending_marked_unknown, 1);
      assert.equal(store.recover().pending_marked_unknown, 0);
      assert.throws(() => store.startSigning(identity), /RECONCILIATION_REQUIRED/);
      assert.equal(store.verify().fixture_signatures, 0);
    }
  }
});

test('signature commit failure leaves an unknown boundary and cannot return an unpersisted signature', async test => {
  const { store, path } = open(test, 'fixture', { audit: 2 });
  const sample = await fixture(test);
  const record = await decide(store, sample.request, { loaded, fixtureContext: sample.context });
  await assert.rejects(sample.signer.signApproved(store, record.identity, sample.context, loaded), /AUDIT_CAPACITY/);
  assert.equal(store.state(record.identity), 'SIGNING_STARTED');
  assert.throws(() => store.fixtureSignature(record.identity), /SIGNATURE_UNAVAILABLE/);
  store.close();
  const recovered = new Store(path, { mode: 'fixture' });
  test.after(() => recovered.close());
  assert.equal(recovered.recover().pending_marked_unknown, 1);
});

test('capacity, disk-full transaction rollback, busy locking and conflict floods are bounded', async test => {
  const { store, path } = open(test, 'fixture', { decisions: 1 });
  const sample = await fixture(test);
  const record = await decide(store, sample.request, { loaded, fixtureContext: sample.context });
  const second = await fixture(test);
  await assert.rejects(decide(store, second.request, { loaded, fixtureContext: second.context }), /DECISION_CAPACITY/);
  for (let index = 0; index < 25; index++) await assert.rejects(decide(store, { ...sample.request, holder: `other-${index}` }, { loaded, fixtureContext: sample.context }), /IDENTITY_CONFLICT/);
  assert.equal(store.audit(0, 100).filter(row => row.kind === 'CONFLICT').length, 16);
  const blocker = new DatabaseSync(resolve(path, 'signer.sqlite'));
  blocker.exec('BEGIN IMMEDIATE;');
  const started = Date.now();
  await assert.rejects(decide(store, sample.request, { loaded, fixtureContext: sample.context }), /locked/);
  assert(Date.now() - started < 2000);
  blocker.exec('ROLLBACK;'); blocker.close();
  assert.equal(store.get(record.identity).decision.status, 'fixture_approved');
  const currentPages = store.db.prepare('PRAGMA page_count').get().page_count;
  store.db.exec(`PRAGMA max_page_count=${currentPages};`);
  assert.throws(() => store.atomic(() => { for (let index = 0; index < 100; index++) store.append('ADMISSION_STOP', '', { padding: 'x'.repeat(10000) }); }), /full/);
  assert.equal(store.verify().decisions, 1);
});

test('read-only tooling preserves database bytes and forbids writes; mode, permissions and symlinks fail closed', async test => {
  const { store, path } = open(test);
  const sample = await fixture(test);
  const record = await decide(store, sample.request, { loaded, fixtureContext: sample.context });
  store.close();
  const before = sha256(readFileSync(resolve(path, 'signer.sqlite')));
  const readOnly = new Store(path, { mode: 'fixture', readOnly: true });
  assert.equal(readOnly.list('', 1).length, 1);
  assert.equal(readOnly.get(record.identity).state, 'DECISION');
  assert.equal(readOnly.audit(0, 1).length, 1);
  assert.throws(() => readOnly.setStopped(true), /READ_ONLY_STORE/);
  for (const size of [0, 101, Infinity]) assert.throws(() => readOnly.list('', size));
  readOnly.close();
  assert.equal(sha256(readFileSync(resolve(path, 'signer.sqlite'))), before);
  assert.throws(() => new Store(path, { mode: 'operational' }), /STORE_MODE_MISMATCH/);
  chmodSync(path, 0o755);
  assert.throws(() => new Store(path, { mode: 'fixture' }), /DATA_DIRECTORY_PERMISSIONS/);
  chmodSync(path, 0o700);
  const link = path + '-link'; symlinkSync(path, link);
  test.after(async () => { const { unlinkSync } = await import('node:fs'); unlinkSync(link); });
  assert.throws(() => new Store(link, { mode: 'fixture' }), /DATA_DIRECTORY_PERMISSIONS/);
  assert.throws(() => new Store('/tmp/foreign-signer', { create: true }), /DATA_DIRECTORY_ISOLATION/);
});

test('durable shutdown fences new decisions and signature release, without implying revocation', async test => {
  const { store } = open(test);
  const sample = await fixture(test);
  const record = await decide(store, sample.request, { loaded, fixtureContext: sample.context });
  await sample.signer.signApproved(store, record.identity, sample.context, loaded);
  store.setStopped(true);
  await assert.rejects(decide(store, sample.request, { loaded, fixtureContext: sample.context }), /ADMISSION_STOPPED/);
  await assert.rejects(releaseFixtureSignature(store, record.identity, sample.context, loaded), /FIXTURE_SIGNING_DISABLED/);
  assert.equal(verifySignature(sample.request, store.fixtureSignature(record.identity)), true);
  store.setStopped(false);
  assert.equal((await releaseFixtureSignature(store, record.identity, sample.context, loaded)).identity, record.identity);
});

test('audit integrity detects edited decisions/signatures/events, missing records, and truncated externally anchored history', async test => {
  for (const mutation of ['decision', 'signature', 'event', 'missing', 'truncate']) {
    const { store, path } = open(test);
    const sample = await fixture(test);
    const record = await decide(store, sample.request, { loaded, fixtureContext: sample.context });
    if (mutation === 'signature') await sample.signer.signApproved(store, record.identity, sample.context, loaded);
    store.setStopped(true);
    const anchor = store.tip().audit_tip;
    store.close();
    const corrupt = new DatabaseSync(resolve(path, 'signer.sqlite'));
    if (mutation === 'decision') {
      corrupt.exec('DROP TRIGGER immutable_decisions_update;');
      corrupt.exec("UPDATE decisions SET message_hash='00';");
    } else if (mutation === 'signature') {
      corrupt.exec('DROP TRIGGER immutable_signatures_update;');
      corrupt.exec("UPDATE signatures SET signature=lower(hex(zeroblob(64)));");
    } else if (mutation === 'event') {
      corrupt.exec('DROP TRIGGER immutable_audit_update;');
      corrupt.exec("UPDATE audit SET payload_json='{}' WHERE seq=2;");
    } else if (mutation === 'missing') {
      corrupt.exec('DROP TRIGGER immutable_decisions_delete; DELETE FROM decisions;');
    } else corrupt.exec('DROP TRIGGER immutable_audit_delete; DELETE FROM audit WHERE seq=2;');
    corrupt.close();
    if (mutation === 'truncate') {
      const truncated = new Store(path, { mode: 'fixture', readOnly: true });
      assert.throws(() => truncated.verify(anchor), /AUDIT_ANCHOR_MISMATCH/);
      truncated.close();
    } else assert.throws(() => new Store(path, { mode: 'fixture', readOnly: true }));
  }
});

test('operational storage never exposes a signing path and stores explicit missing evidence', async test => {
  const { store } = open(test, 'operational');
  const sample = await fixture(test);
  const record = await decide(store, sample.request, { loaded, fixtureContext: sample.context });
  assert.equal(record.context.kind, 'unavailable-v1');
  assert.equal(record.decision.status, 'unavailable');
  assert.equal(record.context.sdk_evidence_hash, loaded.evidenceHash);
  assert.throws(() => store.startSigning(record.identity), /FIXTURE_SIGNING_DISABLED/);
  assert.throws(() => store.fixtureSignature(record.identity), /FIXTURE_ONLY/);
  assert.equal(store.verify().fixture_signatures, 0);
});

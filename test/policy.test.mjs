import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluate, unavailableContext } from '../src/policy.mjs';
import { validateRequest } from '../src/core.mjs';
import { parseMessage } from '../src/message.mjs';
import { clone, encodeParsed, fixture, loaded, recompile, replaceMessage } from './helpers.mjs';

const inspect = sample => evaluate(validateRequest(sample.request), sample.context, loaded, { fixture: true });

test('only the publisher journal families are fixture approvable, for both formats and exact fees', async test => {
  for (const format of ['legacy', 'v0']) for (const [kind, reason] of [['PostJournal', 0], ['ReportFail', 0], ['ReportFail', 1]]) for (const priority of [null, '0', '125']) {
    const sample = await fixture(test, { format, kind, reason, priority });
    const decision = await inspect(sample);
    assert.equal(decision.status, 'fixture_approved', JSON.stringify(decision.reasons));
    assert.equal(decision.signing_enabled, false);
    assert.equal(decision.inspection.complete, true);
    assert.equal(decision.inspection.ending_hash, sample.context.job.ending_hash);
  }
});

test('operational mode never accepts synthetic claims or emits signing approval', async test => {
  const sample = await fixture(test, { format: 'v0' });
  const decision = await evaluate(validateRequest(sample.request), sample.context, loaded);
  assert.equal(decision.status, 'unavailable');
  for (const reason of ['TRUSTED_LOOKUP_EVIDENCE_UNAVAILABLE', 'REVIEWED_RELEASE_UNAVAILABLE', 'FENCING_AUTHORITY_UNAVAILABLE', 'TRUSTED_CHAIN_EVIDENCE_UNAVAILABLE']) assert(decision.reasons.includes(reason));
  assert.equal(decision.inspection.complete, false);
  assert.equal(decision.inspection.source_surface.application, 'post_journal');
  const absent = await evaluate(validateRequest(sample.request), unavailableContext(), null);
  assert(absent.reasons.includes('SDK_ADAPTER_UNAVAILABLE'));
});

test('unexpected programs, instruction families, trailing data and surplus instructions are refused', async test => {
  const sample = await fixture(test);
  const changes = [
    application => application.programId = new loaded.sdk.PublicKey(new Uint8Array(32).fill(99)),
    application => application.data = Buffer.from([136, 162, 112, 3, 11, 224, 120, 151]),
    application => application.data = Buffer.concat([application.data, Buffer.from([0])]),
    (application, instructions) => instructions.push(application)
  ];
  for (const mutate of changes) assert.equal((await inspect(recompile(sample, mutate))).status, 'refused');
});

test('account substitutions, account order, omitted markets, extra signers and writable privileges are refused', async test => {
  const sample = await fixture(test);
  for (const mutate of [
    application => application.keys[1].pubkey = new loaded.sdk.PublicKey(new Uint8Array(32).fill(99)),
    application => [application.keys[2], application.keys[3]] = [application.keys[3], application.keys[2]],
    application => application.keys.pop(),
    application => application.keys.at(-1).isWritable = true,
    application => application.keys[2].isSigner = true,
    application => application.keys[1].isWritable = false,
    application => application.keys.push({ pubkey: new loaded.sdk.PublicKey(new Uint8Array(32).fill(99)), isWritable: false, isSigner: false })
  ]) assert.equal((await inspect(recompile(sample, mutate))).status, 'refused');
  const parsed = parseMessage(sample.compiled.serializedMessage);
  const unused = clone(parsed);
  unused.accounts.push({ address: '99'.repeat(32), signer: false, writable: false, source: 'static' });
  assert((await inspect(replaceMessage(sample, encodeParsed(unused)))).reasons.includes('SURPLUS_ACCOUNT'));
});

test('independent origin, sequence/hash, immutable payload, provenance and fencing facts are all checked', async test => {
  const sample = await fixture(test);
  const changes = [
    context => context.origin.trader = '88'.repeat(32),
    context => context.origin.ruleset_version = 2,
    context => context.origin.account = '88'.repeat(32),
    context => context.origin.provenance = 'backend-claim',
    context => context.chain.sequence = '1',
    context => context.chain.previous_hash = '00'.repeat(32),
    context => context.chain.blockhash = '00'.repeat(32),
    context => context.chain.current_height = '101',
    context => context.chain.valid_until_ms = Date.now() - 1,
    context => context.fence.expires_ms = Date.now() - 1,
    context => context.fence.lease_epoch = '2',
    context => context.fence.holder = 'different-holder',
    context => context.fence.attempt_id = '2',
    context => context.fence.message_sha256 = '00'.repeat(32),
    context => context.job.payload_hex = context.job.payload_hex.slice(0, -2) + 'ff',
    context => context.job.ending_sequence = '2',
    context => context.job.ending_hash = '00'.repeat(32),
    context => context.job.markets = [],
    context => context.job.cu_limit = '270999',
    context => context.profile.sdk_evidence_hash = '00'.repeat(32),
    context => context.profile.cluster = 'mainnet-beta'
  ];
  for (const change of changes) {
    const context = clone(sample.context); change(context);
    const decision = await inspect({ ...sample, context });
    assert.equal(decision.status, 'refused', change.toString());
  }
  const mismatch = { ...sample, request: { ...sample.request, message_sha256: '00'.repeat(32) } };
  assert((await inspect(mismatch)).reasons.includes('MESSAGE_HASH_MISMATCH'));
});

test('compute and priority fees are exact and bounded; unexplained budgets are refused', async test => {
  const sample = await fixture(test, { priority: '125' });
  for (const change of [context => context.fee.priority_micro_lamports = '126', context => context.fee.max_priority_fee_lamports = '0', context => context.fee.max_total_fee_lamports = '5000', context => context.job.cu_limit = '1400001']) {
    const context = clone(sample.context); change(context); assert.equal((await inspect({ ...sample, context })).status, 'refused');
  }
  for (const mutate of [value => value.instructions[0].data = '0100000000', value => value.instructions[0].indices = [0], value => value.instructions[0].data = '0200000000', value => value.instructions.splice(1, 0, value.instructions[1])]) {
    const parsed = clone(parseMessage(sample.compiled.serializedMessage)); mutate(parsed);
    assert.equal((await inspect(replaceMessage(sample, encodeParsed(parsed)))).status, 'refused');
  }
});

test('lookup snapshots require matching raw data, owner, provenance, activity and extension evidence', async test => {
  const sample = await fixture(test, { format: 'v0' });
  for (const mutate of [
    context => context.lookups = [],
    context => context.lookups[0].owner = '00'.repeat(32),
    context => context.lookups[0].address = '00'.repeat(32),
    context => context.lookups[0].observed_slot = 1,
    context => context.lookups[0].provenance = 'backend',
    context => context.lookups[0].data_hex = '00',
    context => { const data = Buffer.from(context.lookups[0].data_hex, 'hex'); data.writeBigUInt64LE(0n, 4); context.lookups[0].data_hex = data.toString('hex'); },
    context => { const data = Buffer.from(context.lookups[0].data_hex, 'hex'); data[56] ^= 1; context.lookups[0].data_hex = data.toString('hex'); }
  ]) { const context = clone(sample.context); mutate(context); assert.equal((await inspect({ ...sample, context })).status, 'refused'); }
});

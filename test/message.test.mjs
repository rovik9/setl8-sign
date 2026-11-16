import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { LIMITS, parseJson, validateRequest } from '../src/core.mjs';
import { parseMessage, resolveAccounts } from '../src/message.mjs';
import { SDK_ROOT } from '../src/sdk.mjs';
import { clone, encodeParsed, fixture, loaded } from './helpers.mjs';

const web3 = createRequire(SDK_ROOT + '/package.json')('@solana/web3.js');

test('independent legacy/v0 parser agrees with official deserialization on source SDK fixtures', async test => {
  for (const format of ['legacy', 'v0']) for (const kind of ['PostJournal', 'ReportFail']) {
    const sample = await fixture(test, { format, kind, priority: '125' });
    const bytes = sample.compiled.serializedMessage;
    const parsed = parseMessage(bytes);
    const official = web3.VersionedMessage.deserialize(bytes);
    assert.equal(parsed.format, format);
    assert.deepEqual(parsed.accounts.map(account => account.address), official.staticAccountKeys.map(key => Buffer.from(key.toBytes()).toString('hex')));
    assert.deepEqual(parsed.instructions.map(instruction => [instruction.programIndex, instruction.indices, instruction.data]), official.compiledInstructions.map(instruction => [instruction.programIdIndex, [...instruction.accountKeyIndexes], Buffer.from(instruction.data).toString('hex')]));
    assert.deepEqual(encodeParsed(parsed), Buffer.from(bytes));
  }
});

test('every truncation and every nonempty suffix of a valid message is rejected', async test => {
  for (const format of ['legacy', 'v0']) {
    const sample = await fixture(test, { format });
    const bytes = Buffer.from(sample.compiled.serializedMessage);
    for (let length = 0; length < bytes.length; length++) assert.throws(() => parseMessage(bytes.subarray(0, length)), undefined, `${format} prefix ${length}`);
    for (const suffix of [[0], [1], [0, 0], [255, 255]]) assert.throws(() => parseMessage(Buffer.concat([bytes, Buffer.from(suffix)])), /MESSAGE_TRAILING_BYTES/);
  }
});

test('header, packet, version, count, shortvec and account indices fail within bounds', async test => {
  const sample = await fixture(test);
  const bytes = Buffer.from(sample.compiled.serializedMessage);
  assert.throws(() => parseMessage(Buffer.alloc(1233)), /MESSAGE_SIZE/);
  for (const version of [129, 130, 255]) { const changed = Buffer.from(bytes); changed[0] = version; assert.throws(() => parseMessage(changed), /UNSUPPORTED_MESSAGE_VERSION/); }
  for (const [offset, value] of [[0, 0], [0, 64], [1, 1], [2, 255], [3, 65]]) { const changed = Buffer.from(bytes); changed[offset] = value; assert.throws(() => parseMessage(changed)); }
  assert.throws(() => parseMessage(Buffer.concat([bytes.subarray(0, 3), Buffer.from([bytes[3] | 128, 0]), bytes.subarray(4)])), /SHORTVEC_NONCANONICAL/);
  assert.throws(() => parseMessage(Buffer.from([1, 0, 0, 255, 255, 255, 255])), /SHORTVEC_OVERFLOW/);
  const parsed = parseMessage(bytes);
  for (const mutate of [value => value.instructions[1].programIndex = 255, value => value.instructions[1].indices[0] = 255, value => value.accounts[2].address = value.accounts[1].address, value => value.instructions[1].programIndex = 0]) {
    const changed = clone(parsed); mutate(changed); assert.throws(() => parseMessage(encodeParsed(changed)));
  }
  const large = clone(parsed);
  large.instructions[1].data = 'ff'.repeat(1100);
  assert.throws(() => parseMessage(encodeParsed(large)), /MESSAGE_SIZE|TRANSACTION_PACKET_SIZE/);
});

test('v0 resolves all writable loads before readonly loads across tables, rejecting aliases and invalid indices', async test => {
  const sample = await fixture(test, { format: 'v0' });
  const parsed = parseMessage(sample.compiled.serializedMessage);
  const tables = sample.context.lookups.map(table => ({ address: table.address, addresses: loaded.sdk.decodeLookupTable({ address: new loaded.sdk.PublicKey(Buffer.from(table.address, 'hex')), owner: new loaded.sdk.PublicKey(Buffer.from(table.owner, 'hex')), data: Buffer.from(table.data_hex, 'hex'), observedSlot: table.observed_slot }).state.addresses.map(address => Buffer.from(address.toBytes()).toString('hex')) }));
  const resolved = resolveAccounts(parsed, tables);
  assert.equal(resolved.complete, true);
  assert.equal(resolved.accounts.length, parsed.accounts.length + parsed.loadedCount);
  assert.throws(() => resolveAccounts(parsed, []), /LOOKUP_EVIDENCE_MISMATCH/);
  const wrongIndex = clone(parsed); wrongIndex.lookups[0].writable = [255]; assert.throws(() => resolveAccounts(wrongIndex, tables), /LOOKUP_INDEX/);
  const duplicate = clone(tables); duplicate[0].addresses[0] = parsed.accounts[0].address; assert.throws(() => resolveAccounts(parsed, duplicate), /DUPLICATE_ACCOUNT/);
  const multi = { ...parsed, instructions: [], lookups: [{ address: 'aa', writable: [0], readonly: [1] }, { address: 'bb', writable: [0], readonly: [1] }] };
  assert.deepEqual(resolveAccounts(multi, [{ address: 'aa', addresses: ['w1', 'r1'] }, { address: 'bb', addresses: ['w2', 'r2'] }]).accounts.slice(parsed.accounts.length).map(account => account.address), ['w1', 'w2', 'r1', 'r2']);
  for (const change of [value => value.lookups.push(value.lookups[0]), value => value.lookups[0].readonly.push(value.lookups[0].writable[0]), value => { value.lookups[0].writable = []; value.lookups[0].readonly = []; }]) {
    const changed = clone(parsed); change(changed); assert.throws(() => parseMessage(encodeParsed(changed)));
  }
});

test('bounded UTF8 JSON rejects duplicate keys, unsafe numbers, prototype fields and excessive nesting', () => {
  for (const source of ['{"a":1,"a":2}', '{"a":1,"\\u0061":2}', '{"__proto__":{}}', '{"constructor":1}', '{"a":9007199254740992}', '{"a":1.5}', '[1,]', '{"a":1}junk', '['.repeat(18) + '0' + ']'.repeat(18)]) assert.throws(() => parseJson(Buffer.from(source)));
  assert.throws(() => parseJson(Buffer.from([255])), /INVALID_UTF8/);
  assert.throws(() => parseJson(Buffer.alloc(LIMITS.inputBytes + 1)), /INPUT_TOO_LARGE/);
  assert.deepEqual(parseJson(Buffer.from(' {"a":[true,false,null,"x"],"b":1}\n')), { a: [true, false, null, 'x'], b: 1 });
});

test('request transport is exact: canonical base64, lower-case hex, decimal strings, no unknown claims', async test => {
  const sample = await fixture(test);
  for (const change of [{ message_base64: sample.request.message_base64 + '\n' }, { account: sample.request.account.toUpperCase() }, { work_id: 1 }, { lease_epoch: '01' }, { attempt_id: '-1' }, { work_id: '9223372036854775808' }, { parsed: {} }, { trusted_context: sample.context }, { holder: 'space holder' }]) assert.throws(() => validateRequest({ ...sample.request, ...change }));
  assert.equal(validateRequest(sample.request).messageHash, sample.request.message_sha256);
});

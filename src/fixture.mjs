import { generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto';
import { canonical, digestObject, hex, requireThat, sha256, validateRequest } from './core.mjs';
import { evaluate } from './policy.mjs';
import { decide } from './service.mjs';
import { verifySignature } from './store.mjs';

export class FixtureSigner {
  #privateKey;
  constructor() {
    const pair = generateKeyPairSync('ed25519');
    this.#privateKey = pair.privateKey;
    this.publicKey = hex(pair.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32));
  }

  close() { this.#privateKey = null; }

  async signApproved(store, identity, context, loaded, { interrupt = () => {} } = {}) {
    requireThat(store.mode === 'fixture' && this.#privateKey, 'DISPOSABLE_KEY_UNAVAILABLE');
    const record = store.get(identity);
    requireThat(record.context.origin.evaluator === this.publicKey, 'DISPOSABLE_KEY_UNAVAILABLE');
    await revalidateFixture(store, record, context, loaded);
    if (record.state === 'FIXTURE_SIGNATURE') return { ...store.fixtureSignature(identity), duplicate: true };
    store.startSigning(identity);
    interrupt('after-signing-started');
    requireThat(Date.now() < context.fence.expires_ms && Date.now() < context.chain.valid_until_ms, 'FIXTURE_EVIDENCE_EXPIRED');
    const message = Buffer.from(record.request.message_base64, 'base64');
    const signature = hex(sign(null, message, this.#privateKey));
    requireThat(verifySignature(record.request, { public_key: this.publicKey, signature }), 'SIGNATURE_VERIFICATION');
    interrupt('after-signature-created');
    store.commitSignature(identity, signature, this.publicKey);
    interrupt('after-signature-committed');
    return releaseFixtureSignature(store, identity, context, loaded);
  }
}

async function revalidateFixture(store, record, context, loaded) {
  requireThat(store.mode === 'fixture' && !store.stopped(), 'FIXTURE_SIGNING_DISABLED');
  requireThat(digestObject(context) === record.decision.context_sha256, 'POLICY_CONTEXT_CHANGED');
  const result = await evaluate(validateRequest(record.request), JSON.parse(canonical(context)), loaded, { fixture: true });
  requireThat(result.status === 'fixture_approved' && digestObject(result) === digestObject(record.decision), 'FIXTURE_POLICY_REVALIDATION_FAILED');
}

export async function releaseFixtureSignature(store, identity, context, loaded) {
  const record = store.get(identity);
  await revalidateFixture(store, record, context, loaded);
  const result = store.fixtureSignature(identity);
  requireThat(verifySignature(record.request, result), 'SIGNATURE_VERIFICATION');
  return result;
}

export async function buildFixture(loaded, { format = 'legacy', kind = 'PostJournal', reason = 0, priority = null, now = Date.now() } = {}) {
  const { sdk } = loaded;
  const signer = new FixtureSigner();
  const runId = randomUUID();
  const provenance = `fixture:${runId}`;
  const config = sdk.createDevelopmentConfig({ interfaceId: sdk.protocol.interfaceId, cluster: 'localnet', genesisHash: randomBytes(32), levProgramId: new sdk.PublicKey(sdk.protocol.levProgramId), vaultProgramId: new sdk.PublicKey(sdk.protocol.vaultProgramId) });
  const accounts = { evaluator: new sdk.PublicKey(Buffer.from(signer.publicKey, 'hex')), trader: new sdk.PublicKey(randomBytes(32)), challengeId: 1n, rulesetVersion: 1 };
  const account = sdk.deriveTradingAccount(config, accounts.trader, accounts.challengeId)[0];
  const previousHash = await sdk.journalGenesisHash(account.toBytes());
  const event = kind === 'PostJournal' ? { type: 'Fee', kind: 0, market: 3, amount: 1n, time: 1n } : { type: 'Fail', time: 1n, reason, bAfter: 0n, proof: 255 };
  const batchBytes = sdk.encodeJournalBatch({ firstSeq: 1n, prevHash: previousHash, events: [event], proofs: [] });
  const input = { kind, ...(kind === 'ReportFail' ? { reason } : {}), batchBytes, markets: kind === 'PostJournal' ? [3] : [], cuLimit: 271000n, txFormat: format === 'legacy' ? 'Legacy' : 'V0Lookup' };
  const blockhash = new sdk.PublicKey(randomBytes(32));
  const plan = sdk.buildEvaluatorBatchPlan(config, accounts, input);
  const lookupTables = [];
  if (format === 'v0') {
    const keys = plan.instructions[1].keys.filter(meta => !meta.isSigner && !meta.pubkey.equals(config.levProgramId));
    const data = Buffer.alloc(56 + keys.length * 32);
    data.writeUInt32LE(1, 0);
    data.writeBigUInt64LE((1n << 64n) - 1n, 4);
    data.writeBigUInt64LE(1n, 12);
    keys.forEach((meta, index) => data.set(meta.pubkey.toBytes(), 56 + index * 32));
    lookupTables.push({ address: new sdk.PublicKey(randomBytes(32)), owner: new sdk.PublicKey('AddressLookupTab1e1111111111111111111111111'), data, observedSlot: 2 });
  }
  const transaction = { recentBlockhash: blockhash.toBase58(), ...(priority === null ? {} : { priorityFeeMicroLamports: BigInt(priority) }), lookupTables };
  const compiled = sdk.compileEvaluatorBatch(config, accounts, input, transaction);
  const request = { version: 'setl8-sign-request-v1', backend_instance: `fixture-${runId}`, account: hex(account.toBytes()), work_id: '1', attempt_id: '1', lease_epoch: '1', holder: 'fixture-publisher', message_base64: Buffer.from(compiled.serializedMessage).toString('base64'), message_sha256: '', last_valid_block_height: '100' };
  request.message_sha256 = sha256(compiled.serializedMessage);
  const context = {
    kind: 'synthetic-fixture-v1', run_id: runId,
    profile: { interface_id: sdk.protocol.interfaceId, sdk_version: '0.1.0-dev.4', runtime: '2c70883ac805f02844530cab5989a98f769ef73e', genesis_hash: hex(config.genesisHash), cluster: 'localnet', lev_program: config.levProgramId.toBase58(), vault_program: config.vaultProgramId.toBase58(), sdk_evidence_hash: loaded.evidenceHash },
    origin: { account: request.account, evaluator: signer.publicKey, trader: hex(accounts.trader.toBytes()), challenge_id: '1', ruleset_version: 1, configuration_sha256: digestObject({ synthetic: runId }), provenance },
    job: { kind, reason: kind === 'PostJournal' ? null : reason, payload_hex: hex(batchBytes), markets: input.markets, cu_limit: input.cuLimit.toString(), format, ending_sequence: '1', ending_hash: hex(await sdk.journalNextHash(previousHash, 1n, event)) },
    chain: { sequence: '0', previous_hash: hex(previousHash), blockhash: hex(blockhash.toBytes()), current_height: '1', last_valid_block_height: '100', observed_at_ms: now, valid_until_ms: now + 60000, provenance },
    fence: { backend_instance: request.backend_instance, account: request.account, work_id: request.work_id, attempt_id: request.attempt_id, lease_epoch: request.lease_epoch, holder: request.holder, message_sha256: request.message_sha256, expires_ms: now + 60000, provenance },
    fee: { priority_micro_lamports: priority, base_fee_lamports: '5000', max_priority_fee_lamports: '1000000', max_total_fee_lamports: '1005000' },
    lookups: lookupTables.map(table => ({ address: hex(table.address.toBytes()), owner: hex(table.owner.toBytes()), data_hex: hex(table.data), observed_slot: table.observedSlot, provenance }))
  };
  return { signer, request, context, config, accounts, input, transaction, compiled };
}

export async function fixtureDemo(store, loaded, includeSignature = false) {
  const fixture = await buildFixture(loaded);
  try {
    const first = await decide(store, fixture.request, { loaded, fixtureContext: fixture.context });
    requireThat(first.decision.status === 'fixture_approved', 'FIXTURE_DEMO_REFUSED');
    const signature = await fixture.signer.signApproved(store, first.identity, fixture.context, loaded);
    const retry = await decide(store, fixture.request, { loaded, fixtureContext: fixture.context });
    const changedMessage = Buffer.from(fixture.request.message_base64, 'base64');
    changedMessage[changedMessage.length - 1] ^= 1;
    const byteChangeRejected = !verifySignature({ ...fixture.request, message_base64: changedMessage.toString('base64') }, signature);
    const changedContext = JSON.parse(canonical(fixture.context));
    changedContext.origin.configuration_sha256 = 'ff'.repeat(32);
    let contextChangeRejected = false;
    try { await releaseFixtureSignature(store, first.identity, changedContext, loaded); } catch (error) { contextChangeRejected = error.code === 'POLICY_CONTEXT_CHANGED'; }
    let conflictingIdentityRejected = false;
    try { await decide(store, { ...fixture.request, holder: 'conflicting-fixture-holder' }, { loaded, fixtureContext: fixture.context }); } catch (error) { conflictingIdentityRejected = error.code === 'IDENTITY_CONFLICT'; }
    requireThat(byteChangeRejected && contextChangeRejected && conflictingIdentityRejected, 'FIXTURE_NEGATIVE_CHECK_FAILED');
    const result = { authority: 'disposable-synthetic-fixture-only', chain_observations: 'none', identity: first.identity, message_sha256: first.decision.message_sha256, context_sha256: first.decision.context_sha256, signature_verified: verifySignature(fixture.request, signature), byte_change_rejected: byteChangeRejected, context_change_rejected: contextChangeRejected, conflicting_identity_rejected: conflictingIdentityRejected, duplicate_retry: retry.duplicate, state: retry.state, ...store.verify() };
    if (includeSignature) result.fixture_signature = signature;
    return result;
  } finally { fixture.signer.close(); }
}

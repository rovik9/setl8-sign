import assert from 'node:assert/strict';
import test from 'node:test';
import { generateKeyPairSync, sign, verify } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { canonical,digestObject,sha256,SignerError } from '../../src/core.mjs';
import { JournalStore } from './store.mjs';
import { createJournalBridge } from './bridge.mjs';
import { createReleaseService, signExactSeed } from './custody.mjs';
import { backendReference, fenceDigest, mapBackendWork, nsToMs, BACKEND_WIRE_SHA256 } from './backend-map.mjs';
import { createFixedLocalWorkSource, createResolverSourceForTests } from './backend-source.mjs';
import { createReceiptReconciler } from './reconcile.mjs';
import { createFixedRpcObserver } from './rpc-observer.mjs';
import { PROFILE, PROFILE_HASH } from './policy.mjs';
import { REFERENCE } from '../preflight.mjs';
import { DEV6_SHA,DEV6_SOURCE_SHA,DEV6_DESCRIPTOR_SHA,DEV6_REVIEW_SHA } from './dev6.mjs';
import { sample,refresh,inspect,fixtureBridge,fixtureFinality,bindings,clone,NOW } from './fixture-adapters.mjs';
import { inspectJournal } from './policy.mjs';
import { semanticHash,verifySemanticGrant } from './semantic.mjs';

const ROOT=fileURLToPath(new URL('./',import.meta.url)),data=resolve(ROOT,'data');
if(!existsSync(data))mkdirSync(data,{mode:0o700});
const directory=mkdtempSync(resolve(data,'tests-')),stores=[],checks=[];
function open(name){const store=new JournalStore(resolve(directory,name),{create:true});stores.push(store);return store;}
function reject(s,code){assert.throws(()=>inspect(s),e=>e.code===code);checks.push(code);}
function child(directory,mode,account='31'.repeat(32)){return new Promise(resolve=>{
 const p=spawn(process.execPath,[fileURLToPath(new URL('./store-worker.mjs',import.meta.url)),directory,mode,account],{stdio:['ignore','pipe','pipe']});let output='';p.stdout.on('data',x=>output+=x);p.on('close',code=>resolve({code,output}));
});}
test('positive unsigned prepare, durable duplicate with fresh observer context, and restart recovery consume one slot only',async()=>{
 const store=open('positive'),s=sample(),bridge=fixtureBridge(store,s);
 const first=await bridge.prepare(s.input);assert.equal(first.status,'prepared_unsigned');assert.equal(first.signature,null);assert.equal(first.evidence_mode,'offline-fixture');
 s.now+=1;s.observations.forEach(o=>o.provenance.observed_at_ms++);
 const second=await bridge.prepare(s.input);assert.equal(second.duplicate,true);assert.equal(second.context_sha256,first.context_sha256);assert.notEqual(second.current_context_sha256,first.current_context_sha256);
 assert.equal(store.verify().transactions_reserved,1);assert.equal(store.verify().fee_reserved_lamports,'10000');assert.equal(store.verify().real_signatures,0);
 store.close();const reopened=new JournalStore(resolve(directory,'positive'));stores.push(reopened);
 assert.equal((await fixtureBridge(reopened,s).prepare(s.input)).duplicate,true);assert.equal(reopened.verify().transactions_reserved,1);
});
test('two post_journal slots enforce Market finality then whole Close; no third or phase action',async()=>{
 const store=open('pair'),market=sample(),close=sample('Close');
 assert.equal(close.work.intent.target_nonce,0);
 assert.equal((await fixtureBridge(store,close).prepare(close.input)).reasons[0],'PRIOR_JOURNAL_RECONCILIATION_REQUIRED');
 assert.equal(store.verify().transactions_reserved,0);
 const a=await fixtureBridge(store,market).prepare(market.input);assert.equal(a.status,'prepared_unsigned');
 assert.equal((await fixtureBridge(store,close).prepare(close.input)).reasons[0],'PRIOR_JOURNAL_RECONCILIATION_REQUIRED');
 let receiptCalls=0;
 const receipts=['solana','onfinality'].map((operator,i)=>({operator,source_id:bindings[operator+'_source_id'],async observeFinalized(){receiptCalls++;return {operator,source_id:bindings[operator+'_source_id'],commitment:'finalized',account:market.work.account,message_sha256:market.input.sign_request.message_sha256,observed_at_ms:NOW,evidence_sha256:sha256('receipt-'+i),evidence_mode:'offline-fixture',packet_base64:null,end:market.work.journal.end,fee_lamports:'5000',rent_lamports:'0'};}}));
 const reconciler=createReceiptReconciler({store,observers:receipts,bindings,clock:()=>NOW});await reconciler.reconcile(a.identity);
 const recovered=await reconciler.reconcile(a.identity);assert.equal(recovered.duplicate,true);assert.equal(recovered.acquisition,'not_performed');assert.equal(receiptCalls,2);
 const wireOne=sample('Close');wireOne.work.intent.target_nonce=1;
 assert.equal((await fixtureBridge(store,wireOne).prepare(wireOne.input)).reasons[0],'FIXED_FIRST_RUN_NONCE_HISTORY');
 assert.equal(store.verify().transactions_reserved,1);
 assert.equal((await fixtureBridge(store,close).prepare(close.input)).status,'prepared_unsigned');
 assert.equal(store.verify().transactions_reserved,2);assert.equal(store.verify().fee_reserved_lamports,'20000');
 const third=sample();third.input.sign_request.attempt_id='2';third.work.attempt_id='2';
 assert.equal((await fixtureBridge(store,third).prepare(third.input)).reasons[0],'SIGNED_OR_UNKNOWN_REPLACEMENT_FORBIDDEN');
 const phase=sample();phase.input.stage='confirm_pass';
 assert.equal((await fixtureBridge(store,phase).prepare(phase.input)).reasons[0],'STAGE_OUT_OF_SCOPE');
});
test('unknown outcome, expired context and different account/run/fence cannot unlock a slot or replacement',async()=>{
 const store=open('unknown'),s=sample(),a=await fixtureBridge(store,s).prepare(s.input);
 store.markUnknown(a.identity,sha256('transport-unknown'));
 assert.equal((await fixtureBridge(store,s).prepare(s.input)).reasons[0],'UNKNOWN_OUTCOME_RECONCILIATION_REQUIRED');
 const other=sample('Market','32'.repeat(32));assert.notEqual((await fixtureBridge(store,other).prepare(other.input)).status,'prepared_unsigned');
 const conflict=sample();conflict.work.fence_id=sha256('different-fence');
 assert.equal((await fixtureBridge(store,conflict).prepare(conflict.input)).reasons[0],'IDENTITY_CONFLICT');
 s.now+=20000;assert.equal((await fixtureBridge(store,s).prepare(s.input)).reasons[0],'RUN_OR_LEASE_EXPIRED');
 assert.equal(store.verify().fee_reserved_lamports,'10000');assert.equal(store.state(a.identity),'UNKNOWN');
});
test('exact deployment, bytes, semantic journal, accounts, trust roles, fees and purpose are independently refused',()=>{
 const mutations=[
  [s=>s.input.work_evidence_sha256=sha256('other'),'WORK_EVIDENCE_MISMATCH'],
  [s=>s.work.account=sha256('other'),'PREPARED_FENCE_MISMATCH'],
  [s=>s.work.account_state_sha256=sha256('other'),'OBSERVED_ACCOUNT_HEAD_MISMATCH'],
  [s=>s.work.runtime_fingerprint=sha256('other'),'CANONICAL_RUNTIME_MISMATCH'],
  [s=>s.work.run_expires_at_ms=NOW+PROFILE.max_run_ms+1000,'RUN_OR_LEASE_EXPIRED'],
  [s=>s.work.context_expires_at_ms=NOW,'CONTEXT_EXPIRED'],
  [s=>s.observations[0].genesis_hex='00'.repeat(32),'DEPLOYMENT_IDENTITY_MISMATCH'],
  [s=>s.observations[1].lev_image_sha256='00'.repeat(32),'DEPLOYMENT_IDENTITY_MISMATCH'],
  [s=>s.observations[1].vault_image_sha256='00'.repeat(32),'DEPLOYMENT_IDENTITY_MISMATCH'],
  [s=>s.observations[1].evaluator_hex='00'.repeat(32),'CONFIG_EVALUATOR_MISMATCH'],
  [s=>s.observations[1].config_hex='00'.repeat(32),'CONFIG_EVALUATOR_MISMATCH'],
  [s=>s.observations[1].ruleset_hex='00'.repeat(32),'CONFIG_EVALUATOR_MISMATCH'],
  [s=>s.observations[1].fee_lamports='10001','FEE_OR_RENT_CAP'],
  [s=>s.observations[1].evaluator_rent_lamports='1','FEE_OR_RENT_CAP'],
  [s=>s.observations[1].fee_lamports='5001','OPERATOR_FEE_DISAGREEMENT'],
  [s=>s.observations[1].provenance.operator='solana','ROLE_SOURCE_MISMATCH'],
  [s=>s.observations[1].provenance.source_id='request-selected-url','ROLE_SOURCE_MISMATCH'],
  [s=>s.decoded.kind='confirm_pass','JOURNAL_ONLY'],
  [s=>s.decoded.kind='report_fail','JOURNAL_ONLY'],
  [s=>s.decoded.candidate_sha256='00'.repeat(32),'DECODER_IDENTITY_MISMATCH'],
  [s=>s.decoded.application_data_hex='00','DECODER_EXACT_BYTES'],
  [s=>s.decoded.journal.raw_batch_hex='00','CANONICAL_BATCH_MISMATCH'],
  [s=>s.decoded.ordered_accounts.reverse(),'ORDERED_ACCOUNTS_MISMATCH'],
  [s=>s.decoded.account_privileges[0].signer=false,'PRIVILEGES_MISMATCH'],
  [s=>s.input.approved=true,'INVALID_FIELDS'],
  [s=>s.observations.push(clone(s.observations[0])),'TWO_OPERATORS_REQUIRED']
 ];
 for(const[mutation,code]of mutations){const s=sample();mutation(s);reject(s,code);}
 const s=sample();s.input.sign_request.message_base64=Buffer.concat([Buffer.from(s.input.sign_request.message_base64,'base64'),Buffer.from([0])]).toString('base64');s.input.sign_request.message_sha256=sha256(Buffer.from(s.input.sign_request.message_base64,'base64'));reject(s,'MESSAGE_TRAILING_BYTES');
 const a1=sample('Market',REFERENCE.excluded_owner_claimed_completed_account_hex);reject(a1,'COMPLETED_A1_EXCLUDED');
});
test('different operator slots/heights are valid; stale/future evidence, invalid chosen blockhash and source floor are not',()=>{
 const s=sample();assert.equal(inspect(s).decision.policy_eligibility,'eligible');
 for(const[mutation,code]of [
  [s=>s.observations[0].provenance.observed_at_ms=NOW-15001,'STALE_OR_FUTURE_EVIDENCE'],
  [s=>s.observations[0].provenance.observed_at_ms=NOW+1,'STALE_OR_FUTURE_EVIDENCE'],
  [s=>s.observations[0].valid_blockhash_hex='00'.repeat(32),'BLOCKHASH_INVALID_OR_EXPIRED'],
  [s=>s.observations[1].current_height='101','BLOCKHASH_INVALID_OR_EXPIRED'],
  [s=>s.observations[1].slot='98','MIN_CONTEXT_SLOT_FLOOR']
 ]){const value=sample();mutation(value);reject(value,code);}
});
function backendFixture() {
 const s=sample(),{privateKey,publicKey}=generateKeyPairSync('ed25519'),rawPublic=publicKey.export({type:'spki',format:'der'}).subarray(-32);
 const alphabet='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
 function b58(buffer){let n=BigInt('0x'+buffer.toString('hex')),out='';while(n){out=alphabet[Number(n%58n)]+out;n/=58n;}let zero=0;while(buffer[zero]===0)zero++;return '1'.repeat(zero)+out;}
 const wallet=Buffer.alloc(93,7),signature=sign(null,wallet,privateKey),origin=Buffer.from('original public origin evidence fixture'),account=Buffer.from('actual raw fixture account state'),ordered=Buffer.from(' { "b":2, "a":1 } '),state=Buffer.from('{"processed":1}');
 const ref=backendReference(s.input),out={
 format:'setl8-devnet-signing-work-v1',run_id:s.input.run_id,stage:s.input.stage,run_created_unix_ns:s.work.source_time_ns.run_created,run_expires_unix_ns:s.work.source_time_ns.run_expires,backend_instance:s.work.backend_instance,
 account:s.work.account,account_address:b58(Buffer.from(s.work.account,'hex')),trader:b58(rawPublic),work_id:ref.work_id,attempt_id:ref.attempt_id,holder:ref.holder,lease_epoch:ref.lease_epoch,fence_id:fenceDigest(ref),
 lease_valid_until_unix_ns:s.work.source_time_ns.lease_expires,context_expires_unix_ns:s.work.source_time_ns.context_expires,message_hex:Buffer.from(s.input.sign_request.message_base64,'base64').toString('hex'),message_sha256:ref.message_sha256,
 canonical_batch_hex:s.work.journal.raw_batch_hex,canonical_batch_sha256:sha256(Buffer.from(s.work.journal.raw_batch_hex,'hex')),start_seq:s.work.journal.start.sequence,start_journal_hash:s.work.journal.start.hash,end_seq:s.work.journal.end.sequence,end_journal_hash:s.work.journal.end.hash,
 work_payload_sha256:sha256('stored JournalWork bytes'),work_evidence_id:ref.work_evidence_id,work_evidence_sha256:ref.work_evidence_sha256,runtime_fingerprint:PROFILE.runtime_fingerprint,wallet_signing_message_hex:wallet.toString('hex'),wallet_signature_hex:signature.toString('hex'),wallet_intent_sha256:sha256(Buffer.concat([wallet,signature])),
 ordered_input_json_utf8_hex:ordered.toString('hex'),ordered_input_sha256:sha256(ordered),verifier_evidence_sha256:sha256('export manifest bytes'),canonical_state_json_utf8_hex:state.toString('hex'),canonical_state_sha256:sha256(state),account_state_bytes_hex:account.toString('hex'),account_state_sha256:sha256(account),compute_units:String(s.work.compute_units),
 provenance:{source_id:bindings.backend_source_id,operator:'backend',evidence_sha256:ref.work_evidence_sha256,observed_unix_ns:s.work.source_time_ns.observed},source_proof_refs:[],genuine_origin_ref:sha256(origin),configuration_sha256:sha256('config'),origin_sha256:sha256(origin),source_profile_sha256:sha256('source-profile'),database_marker_sha256:sha256('setl8-localhost3000-v1'),source_policy_sha256:sha256('policy bytes'),prepared_compile_context:{fixture:true},
 chain_profile:{genesis_hash:REFERENCE.genesis_hash,lev_program:REFERENCE.lev.id,vault_program:REFERENCE.vault.id,configured_evaluator:REFERENCE.evaluator_public_key,sdk_profile:'p30-devnet-actions-2026-11-02-v1',sdk_artifact_sha256:DEV6_SOURCE_SHA,approved_npm_artifact_sha256:DEV6_SHA,descriptor_sha256:DEV6_DESCRIPTOR_SHA,review_sha256:DEV6_REVIEW_SHA},action:'post_journal',publication_state:'prepared'};
 out.genuine_origin_evidence={fixture:'raw-map-fixture-only-not-real-origin-proof'};
 return {s,out,origin};
}
test('strict backend byte mapping rehashes original bytes and wallet packet; ns floors conservatively and fence matches independent golden',()=>{
 const {s,out,origin}=backendFixture(),mapped=mapBackendWork(s.input,out,origin);
 assert.equal(mapped.journal.raw_batch_hex,out.canonical_batch_hex);assert.equal(mapped.origin_sha256,sha256(origin));assert.equal(mapped.source_time_ns.lease_expires,out.lease_valid_until_unix_ns);
 assert.equal(nsToMs('1000001'),1);assert.equal(nsToMs('1999999'),1);assert.equal(nsToMs('18446744073709551615'),18446744073709);assert.throws(()=>nsToMs('18446744073709551616'),/INTEGER_RANGE/);
 const golden=JSON.parse(readFileSync(new URL('./fence-golden.json',import.meta.url)));assert.equal(fenceDigest(golden.ref),golden.sha256);
 for(const key of ['message_hex','canonical_batch_hex','account_state_bytes_hex','ordered_input_json_utf8_hex','canonical_state_json_utf8_hex']){const bad=clone(out);bad[key]+='00';assert.throws(()=>mapBackendWork(s.input,bad,origin),/BACKEND_RAW_HASH_MISMATCH/);}
 const wrong=clone(out);wrong.wallet_signature_hex='00'.repeat(64);wrong.wallet_intent_sha256=sha256(Buffer.concat([Buffer.from(wrong.wallet_signing_message_hex,'hex'),Buffer.alloc(64)]));assert.throws(()=>mapBackendWork(s.input,wrong,origin),/WALLET_SIGNATURE_INVALID/);
 assert.throws(()=>mapBackendWork(s.input,out),/ORIGINAL_ORIGIN_ARTIFACT_REQUIRED/);
 for(const field of ['approved_npm_artifact_sha256','descriptor_sha256']){const bad=clone(out);delete bad.chain_profile[field];assert.throws(()=>mapBackendWork(s.input,bad,origin),/INVALID_FIELDS/);}
 const swapped=clone(out);swapped.chain_profile.sdk_artifact_sha256=DEV6_SHA;assert.throws(()=>mapBackendWork(s.input,swapped,origin),/BACKEND_REVIEWED_SDK_COHORT/);
 const descriptor=clone(out);descriptor.chain_profile.descriptor_sha256='00'.repeat(32);assert.throws(()=>mapBackendWork(s.input,descriptor,origin),/BACKEND_REVIEWED_SDK_COHORT/);
 const marker=clone(out);marker.database_marker_sha256='00'.repeat(32);assert.throws(()=>mapBackendWork(s.input,marker,origin),/ORIGIN_OR_DATABASE_MARKER_MISMATCH/);
});
test('async fixed-local adapter re-resolves exact trusted wire and rejects changed work; reviewed bootstrap cannot be faked by caller flags',async()=>{
 const {s,out,origin}=backendFixture();let calls=0;
 const descriptor={source_id:bindings.backend_source_id,profile_sha256:out.source_profile_sha256};
 const source=createResolverSourceForTests(async()=>{calls++;return clone(out);},()=>origin,descriptor);
 await source.withPreparedWork(s.input,async(_w,guard)=>{await Promise.resolve();assert.equal((await guard.revalidate()).fence_id,out.fence_id);});assert.equal(calls,2);
 let n=0;const changed=createResolverSourceForTests(async()=>{const value=clone(out);if(n++)value.canonical_batch_sha256='00'.repeat(32);return value;},()=>origin,descriptor);
 await assert.rejects(changed.withPreparedWork(s.input,async(_w,g)=>g.revalidate()),/PREPARED_WORK_CHANGED_DURING_CHECK/);
 const reviewed=createFixedLocalWorkSource();
 await assert.rejects(reviewed.withPreparedWork(s.input,()=>assert.fail('Unapproved source must not resolve')),/READ_ONLY_ACQUISITION_GO_REQUIRED/);
 assert.throws(()=>createJournalBridge({store:{},bindings:{...bindings,evidence_mode:'reviewed-adapters'}}),/REVIEWED_ADAPTER_PIN_MISMATCH/);
});
test('fixture or unapproved release never reads a key; crypto primitive uses disposable memory-only key and exact bytes',async()=>{
 const store=open('custody'),s=sample(),bridge=fixtureBridge(store,s);
 await bridge.prepare(s.input);
 assert.equal((await createReleaseService({store,bridge,clock:()=>NOW}).release(s.input)).reasons[0],'FIXTURE_AUTHORITY_FORBIDDEN');
 const reviewedFacade={evidence_mode:'reviewed-adapters',async withCurrent(_input,callback){return callback(inspect(s));}};
 assert.equal((await createReleaseService({store,bridge:reviewedFacade,clock:()=>NOW}).release(s.input)).reasons[0],'CONCRETE_HUMAN_AUTHORITY_APPROVAL_REQUIRED');
 assert.equal(store.verify().real_signatures,0);assert.equal(store.events().filter(e=>e.kind==='RELEASE_STARTED').length,0);
 const {privateKey,publicKey}=generateKeyPairSync('ed25519'),pub=publicKey.export({type:'spki',format:'der'}).subarray(-32),seed=privateKey.export({type:'pkcs8',format:'der'}).subarray(-32),secret=Buffer.concat([seed,pub]);
 try{const message=Buffer.from('disposable fixture only'),signature=signExactSeed(secret,message,pub.toString('hex'));assert(verify(null,message,publicKey,Buffer.from(signature,'hex')));assert(!verify(null,Buffer.from('changed'),publicKey,Buffer.from(signature,'hex')));assert.throws(()=>signExactSeed(secret,message,REFERENCE.evaluator_hex),/KEY_PUBLIC_MISMATCH/);}finally{secret.fill(0);seed.fill(0);}
});
test('SQLite atomic crash rollback and concurrent account competition preserve a single reservation',async()=>{
 const crash=open('crash');crash.close();const crashed=await child(resolve(directory,'crash'),'crash');assert.equal(crashed.code,77);
 const reopened=new JournalStore(resolve(directory,'crash'));stores.push(reopened);assert.equal(reopened.verify().transactions_reserved,0);assert.equal(reopened.verify().decisions,0);
 const race=open('race');race.close();
 const results=await Promise.all([child(resolve(directory,'race'),'race','31'.repeat(32)),child(resolve(directory,'race'),'race','32'.repeat(32))]);
 assert.equal(results.filter(r=>r.code===0).length,1);
 const checked=new JournalStore(resolve(directory,'race'));stores.push(checked);assert.equal(checked.verify().transactions_reserved,1);assert.equal(checked.verify().fee_reserved_lamports,'10000');
});
test('durable finite read budget survives restart and unreviewed RPC bootstrap performs no network',()=>{
 const store=open('rpc-budget'),plan=sha256('offline-read-plan');
 const a=store.reserveReadCall(plan,'solana','getGenesisHash',sha256('request-1'),3,2,NOW);
 store.recordReadResponse(a.seq,Buffer.from('{"jsonrpc":"2.0","id":1,"result":"OFFLINE FIXTURE"}'),NOW);
 const b=store.reserveReadCall(plan,'solana','getBlockHeight',sha256('request-2'),3,2,NOW+1000);store.recordReadResponse(b.seq,Buffer.from('{"jsonrpc":"2.0","id":1,"result":1}'),NOW+1000);
 assert.throws(()=>store.reserveReadCall(plan,'solana','getBlockHeight',sha256('request-3'),3,2,NOW+2000),/RPC_CALL_BUDGET/);
 const c=store.reserveReadCall(plan,'onfinality','getBlockHeight',sha256('request-4'),3,2,NOW+2000);store.recordReadResponse(c.seq,Buffer.from('{"jsonrpc":"2.0","id":1,"result":1}'),NOW+2000);
 assert.throws(()=>store.reserveReadCall(plan,'onfinality','sendTransaction',sha256('request-5'),3,2,NOW+3000),/RPC_METHOD_SCOPE/);
 store.close();const reopened=new JournalStore(resolve(directory,'rpc-budget'));stores.push(reopened);
 assert.equal(reopened.verify().rpc_calls_reserved,3);
 assert.throws(()=>reopened.reserveReadCall(plan,'onfinality','getBlockHeight',sha256('request-6'),3,2,NOW+3000),/RPC_CALL_BUDGET/);
 assert.throws(()=>createFixedRpcObserver({operator:'solana',store:reopened,readers:{candidate_sha256:bindings.candidate_sha256}}),/ORIGIN_STATE_READER_REVIEW_REQUIRED/);
});
test('immutable audit/counts reject SQL edits; restart never recycles unknown reservations or creates signatures',async()=>{
 const store=open('audit'),s=sample(),first=await fixtureBridge(store,s).prepare(s.input);
 assert.throws(()=>store.base.db.exec('DELETE FROM journal_reservations'),/immutable rehearsal history/);
 assert.throws(()=>store.base.db.exec("UPDATE journal_scope SET scope_json='{}'"),/immutable rehearsal history/);
 store.markUnknown(first.identity,sha256('unknown'));store.close();
 const reopened=new JournalStore(resolve(directory,'audit'));stores.push(reopened);assert.equal(reopened.recover().released_slots,0);assert.equal(reopened.state(first.identity),'UNKNOWN');assert.equal(reopened.verify().real_signatures,0);
});
test.after(()=>{
 const summaries=[];
 for(const store of stores){if(store.base.db?.isOpen){summaries.push({path:store.base.path,...store.verify()});store.close();}}
 const evidence={fixture_semantics:'Opaque bytes + explicit offline adapters; not SDK P30 ABI packets or real chain outcomes.',backend_wire_sha256:BACKEND_WIRE_SHA256,policy_sha256:PROFILE_HASH,profile:PROFILE,refusal_cases:checks,store_summaries:summaries,directory,operational_key_files_read:0,real_authority_signatures:0,disposable_memory_crypto_fixture:true,rpc_requests:0,submissions:0,candidate_builds_or_imports:0};
 const evidenceDir=resolve(ROOT,'evidence');if(!existsSync(evidenceDir))mkdirSync(evidenceDir,{mode:0o700});writeFileSync(resolve(evidenceDir,'fixtures.json'),JSON.stringify(evidence,null,2)+'\n',{mode:0o600});
});

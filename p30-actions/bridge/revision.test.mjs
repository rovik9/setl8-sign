import assert from 'node:assert/strict';
import test from 'node:test';
import {generateKeyPairSync,sign} from 'node:crypto';
import {readFileSync,existsSync,mkdirSync,mkdtempSync,writeFileSync}from'node:fs';
import{resolve}from'node:path';import{fileURLToPath}from'node:url';
import{canonical,digestObject,sha256,SignerError}from'../../src/core.mjs';
import{JournalStore}from'./store.mjs';
import{inspectJournal,PROFILE,PROFILE_HASH}from'./policy.mjs';
import{sample,refresh,inspect,fixtureBridge,bindings,clone,NOW}from'./fixture-adapters.mjs';
import{createDev6Decoder,decodedBatch,sdkAccountBinding,sdkIntentFacts}from'./dev6-decoder.mjs';
import{sdk,web3,DEV6_SHA}from'./dev6.mjs';
import{semanticHash,verifySemanticGrant,verifyCloseGrantPredecessor}from'./semantic.mjs';
import{verifyHumanApproval}from'./custody.mjs';
import{validateFirstRunPolicy}from'./chain-evidence.mjs';
import{REFERENCE}from'../preflight.mjs';
const ROOT=fileURLToPath(new URL('./',import.meta.url)),parent=resolve(ROOT,'data');if(!existsSync(parent))mkdirSync(parent,{mode:0o700});
const directory=mkdtempSync(resolve(parent,'revision-tests-')),stores=[];
function open(name){const s=new JournalStore(resolve(directory,name),{create:true});stores.push(s);return s;}
test('unsigned refresh preserves every exact revision, fences obsolete attempts, and retains one slot and fee reservation',async()=>{
 const store=open('refresh'),s=sample(),first=await fixtureBridge(store,s).prepare(s.input),next=refresh(s,2);
 const second=await fixtureBridge(store,next).prepare(next.input);assert.equal(second.status,'prepared_unsigned');assert.equal(second.refreshed_unsigned,true);
 assert.notEqual(second.message_sha256,first.message_sha256);assert.equal(store.state(first.identity),'OBSOLETE');assert.equal(store.state(second.identity),'RESERVED');
 assert.equal(store.base.get(first.identity).request.message_base64,s.input.sign_request.message_base64);
 assert.equal(store.base.get(second.identity).request.message_base64,next.input.sign_request.message_base64);
 assert.equal(store.verify().transactions_reserved,1);assert.equal(store.verify().unsigned_revisions,2);assert.equal(store.verify().fee_reserved_lamports,'10000');
 assert.equal((await fixtureBridge(store,s).prepare(s.input)).reasons[0],'UNSIGNED_REVISION_OBSOLETE');
 store.markUnknown(second.identity,sha256('fixture unknown'));
 const third=refresh(s,3);assert.equal((await fixtureBridge(store,third).prepare(third.input)).reasons[0],'SIGNED_OR_UNKNOWN_REPLACEMENT_FORBIDDEN');
 assert.equal(store.verify().unsigned_revisions,2);assert.equal(store.state(second.identity),'UNKNOWN');
});
test('a simulated durable release-start fences unsigned replacement, and restart conservatively recovers UNKNOWN without key access',()=>{
 const store=open('possible-release'),s=sample();
 // Direct internal state-machine role simulation ONLY, never an activated
 // reviewed-adapter bridge. Its fixture source IDs cannot pass production pins.
 const prepared=inspectJournal(s.input,s.work,s.observations,s.decoded,{...bindings,evidence_mode:'reviewed-adapters'},s.now);
 store.reserve(prepared);store.startRelease(prepared,sha256('UNAPPROVED OFFLINE STATE GRAPH TOKEN'));
 assert.equal(store.state(prepared.validated.identity),'RELEASE_STARTED');
 assert.throws(()=>store.reserve(inspect(refresh(s,2))),/SIGNED_OR_UNKNOWN_REPLACEMENT_FORBIDDEN/);
 assert.throws(()=>store.commitSignature(prepared.validated.identity,{public_key:REFERENCE.evaluator_hex,signature:'00'.repeat(64),message_hash:prepared.validated.messageHash,context_hash:prepared.decision.context_sha256}),/SIGNATURE_INTEGRITY/);
 store.close();const reopened=new JournalStore(resolve(directory,'possible-release'));stores.push(reopened);
 assert.equal(reopened.state(prepared.validated.identity),'UNKNOWN');assert.equal(reopened.verify().real_signatures,0);
 assert.throws(()=>reopened.reserve(inspect(refresh(s,3))),/SIGNED_OR_UNKNOWN_REPLACEMENT_FORBIDDEN/);
});
test('fixed first-run nonce and quantity semantics reject allocator drift or a changed durable job during refresh',async()=>{
 const wire={format:'setl8-devnet-fixed-first-run-intents-v1',account_size_micro:'2500000000',market_nonce:'1',whole_close_nonce:'2',market_max_units:'10000',market_qty_scale:'1000000',market_qty_step:'200',market_qty_min:'200',whole_close_qty:'0',nonce_allocator:false,unknown_submission_blocks_next_action:true};
 const quantity={scale:'1000000',max_units:'10000',step_units:'200',min_units:'200'};validateFirstRunPolicy(wire,quantity);
 assert.throws(()=>validateFirstRunPolicy({...wire,whole_close_nonce:'3'},quantity),/BACKEND_FIRST_RUN_NONCE_POLICY/);
 assert.throws(()=>validateFirstRunPolicy(wire,{...quantity,max_units:'20000'}),/BACKEND_ARMED_QUANTITY_POLICY/);
 const store=open('semantic'),s=sample();await fixtureBridge(store,s).prepare(s.input);
 const drift=refresh(s,2);drift.work.wallet_intent_sha256=sha256('different actual intent');
 assert.equal((await fixtureBridge(store,drift).prepare(drift.input)).reasons[0],'FINITE_STAGE_OR_COUNT');
 for(const[change,code]of [
  [w=>w.intent.nonce=2,'FIXED_FIRST_RUN_NONCE_HISTORY'],
  [w=>w.intent.qty='1000000','MARKET_QUANTITY_ARMED_CEILING'],
  [w=>w.intent.qty='201','MARKET_QUANTITY_ARMED_CEILING']
 ]){const v=sample();change(v.work);assert.throws(()=>semanticHash(v.work),e=>e.code===code);}
 const close=sample('Close');close.work.intent.qty='200';assert.throws(()=>semanticHash(close.work),/WHOLE_CLOSE_REQUIRED/);
 const market=sample(),prepared=inspect(market);
 const job=work=>({stage:work.stage,work_id:work.work_id,wallet_intent_sha256:work.wallet_intent_sha256,semantic_sha256:semanticHash(work)});
 const plan={version:'p30-stage-journal-semantic-grant-v1',key_alias:'p30-devnet-throwaway-evaluator',evaluator_hex:REFERENCE.evaluator_hex,candidate_sha256:bindings.candidate_sha256,policy_sha256:PROFILE_HASH,reference_sha256:PROFILE.reference_sha256,run_id:s.work.run_id,account:s.work.account,trader:s.work.account_binding.trader,max_market_qty:'10000',run_deadline_ms:s.work.run_expires_at_ms,expires_at_ms:NOW+1000,approval_evidence_sha256:sha256('OFFLINE SEMANTIC PLAN ONLY'),job:job(market.work),predecessor:null};
 assert(verifySemanticGrant(plan,prepared,NOW,bindings.candidate_sha256));
 assert(verifySemanticGrant(plan,inspect(refresh(market,2)),NOW,bindings.candidate_sha256));
 const wrong=clone(plan);wrong.max_market_qty='100';assert.throws(()=>verifySemanticGrant(wrong,prepared,NOW,bindings.candidate_sha256),/SEMANTIC_GRANT_QUANTITY/);
 const closePrepared=inspect(sample('Close')),marketHash=digestObject(plan);
 const retained={identity:prepared.validated.identity,authority_plan_sha256:marketHash};
 const closePlan={...plan,job:job(closePrepared.work),predecessor:retained,expires_at_ms:NOW+3000,approval_evidence_sha256:sha256('SEPARATE OFFLINE CLOSE APPROVAL')};
 assert.throws(()=>verifySemanticGrant(plan,prepared,NOW+2000,bindings.candidate_sha256),/SEMANTIC_GRANT_EXPIRED/);
 assert.throws(()=>verifySemanticGrant(plan,closePrepared,NOW,bindings.candidate_sha256),/SEMANTIC_GRANT_JOB_MISMATCH/);
 assert(verifySemanticGrant(closePlan,closePrepared,NOW+2000,bindings.candidate_sha256));
 assert.doesNotThrow(()=>verifyCloseGrantPredecessor(closePlan,plan,marketHash,retained));
 assert.throws(()=>verifyCloseGrantPredecessor(closePlan,plan,marketHash,null),/SEMANTIC_GRANT_PREDECESSOR/);
 assert.throws(()=>verifyCloseGrantPredecessor(closePlan,plan,marketHash,{...retained,authority_plan_sha256:'ab'.repeat(32)}),/SEMANTIC_GRANT_PREDECESSOR/);
 assert.throws(()=>verifyCloseGrantPredecessor(closePlan,plan,marketHash,{...retained,identity:'cd'.repeat(32)}),/SEMANTIC_GRANT_PREDECESSOR/);
 assert.throws(()=>verifyCloseGrantPredecessor({...closePlan,max_market_qty:'200'},plan,marketHash,retained),/SEMANTIC_GRANT_RUN_SCOPE/);
 assert.throws(()=>verifyCloseGrantPredecessor({...closePlan,run_deadline_ms:plan.run_deadline_ms+1},plan,marketHash,retained),/SEMANTIC_GRANT_RUN_SCOPE/);
});
test('detached stage approval binds verbatim bytes and domain with a disposable human key',()=>{
 const {publicKey,privateKey}=generateKeyPairSync('ed25519');
 const key=publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('hex');
 const bytes=Buffer.from('{"fixture":"disposable staged approval"}\n'),digest=sha256(bytes);
 const approvalMessage=Buffer.concat([Buffer.from('setl8-p30-stage-grant-approval-v1\0'),Buffer.from(digest,'hex')]);
 const detached=Buffer.from(sign(null,approvalMessage,privateKey).toString('hex')+'\n');
 assert.equal(verifyHumanApproval(bytes,detached,key),digest);
 assert.throws(()=>verifyHumanApproval(bytes.subarray(0,-1),detached,key),/AUTHORITY_APPROVAL_INVALID/);
 const otherDomain=Buffer.from(sign(null,Buffer.from(digest,'hex'),privateKey).toString('hex')+'\n');
 assert.throws(()=>verifyHumanApproval(bytes,otherDomain,key),/AUTHORITY_APPROVAL_INVALID/);
 assert.throws(()=>verifyHumanApproval(bytes,detached.subarray(0,-1),key),/AUTHORITY_APPROVAL_ENCODING/);
});
test('committed source evidence may age while publication context stays fresh; waiting for finalized Clock never consumes a job',async()=>{
 const store=open('committed'),s=sample();s.work.run_created_at_ms=NOW-60000;s.work.source_time_ns.run_created=String(BigInt(NOW-60000)*1000000n);s.work.provenance.observed_at_ms=NOW-20000;s.work.source_time_ns.observed=String(BigInt(NOW-20000)*1000000n);
 const pending=fixtureBridge(store,s,{decoder:{candidate_sha256:bindings.candidate_sha256,async decodePostJournal(){throw new SignerError('WAITING_FOR_FINALIZED_CLOCK');}}});
 const waiting=await pending.prepare(s.input);assert.equal(waiting.status,'blocked');assert.equal(waiting.reasons[0],'WAITING_FOR_FINALIZED_CLOCK');assert.equal(store.verify().transactions_reserved,0);
 const ready=await fixtureBridge(store,s).prepare(s.input);assert.equal(ready.status,'prepared_unsigned');assert.equal(store.verify().transactions_reserved,1);
 s.observations[0].provenance.observed_at_ms=NOW-15001;assert.equal((await fixtureBridge(store,s).prepare(s.input)).reasons[0],'STALE_OR_FUTURE_EVIDENCE');
});
test('real dev6 typed instruction validator preserves serialized bytes and journal hash; ABI fixture is never a signable A1 job',async()=>{
 const fixture=JSON.parse(readFileSync(new URL('./fixtures/dev6-post-journal-abi.json',import.meta.url))),c=fixture.case;
 assert.equal(fixture.synthetic_abi_only,true);assert.equal(fixture.A1_excluded_from_all_signer_jobs,true);
 const ctx=new sdk.p30Actions.Context(sdk.p30Actions.reviewedDescriptor(),sdk.p30Devnet.reviewedDescriptor(),new web3.PublicKey(fixture.trader),BigInt(fixture.challenge_id),BigInt(fixture.size_s));
 const raw={observedSlot:c.observedSlot,chainTime:c.chainTime,...clone(c.snapshots)};
 const records=Object.fromEntries(Object.entries(c.snapshots).map(([k,r])=>[k,{address:new web3.PublicKey(r.address),owner:new web3.PublicKey(r.owner),data:Buffer.from(r.data,'hex')}]));
 const snapshots={...records,observedSlot:BigInt(c.observedSlot),chainTime:BigInt(c.chainTime)};
 const compiled=ctx.compile({kind:'post_journal',batchBytes:Buffer.from(c.batchHex,'hex'),markets:c.markets},new web3.PublicKey(c.actor),snapshots,c.cuLimit,new web3.PublicKey(Buffer.alloc(32,9)).toBase58());
 const message=Buffer.from(compiled.serializedMessage),work={account:Buffer.from(ctx.accountAddress().toBytes()).toString('hex'),account_binding:sdkAccountBinding(Buffer.from(ctx.accountAddress().toBytes()).toString('hex'),c.snapshots.trading.data),journal:(await decodedBatch(c.batchHex)).journal,compute_units:c.cuLimit};
 const decoder=createDev6Decoder(),observations=[{sdk_snapshots:raw},{sdk_snapshots:clone(raw)}],before=sha256(message);
 const decoded=await decoder.decodePostJournal(message.toString('base64'),work,observations);
 assert.equal(decoded.kind,'post_journal');assert.equal(decoded.candidate_sha256,DEV6_SHA);assert.equal(decoded.journal.raw_batch_hex,c.batchHex);assert.equal(sha256(message),before);
 const old=clone(observations);old[1].sdk_snapshots.chainTime=String(BigInt(c.chainTime)-3n);
 await assert.rejects(decoder.decodePostJournal(message.toString('base64'),work,old),/WAITING_FOR_FINALIZED_CLOCK/);
 const changed=web3.TransactionMessage.decompile(compiled.message);
 const config=changed.instructions.at(-1).keys.find(m=>Buffer.from(m.pubkey.toBytes()).toString('hex')===REFERENCE.config_hex);assert(config&&!config.isWritable);config.isWritable=true;
 await assert.rejects(decoder.decodePostJournal(Buffer.from(changed.compileToLegacyMessage().serialize()).toString('base64'),work,observations),/DEV6_GLOBAL_PRIVILEGES/);
 const account=Buffer.alloc(32,8),order={kind:sdk.IntentKind.Market,market:0,side:0,qty:10000n,priceE12:0n,slE12:0n,tpE12:0n,targetNonce:0,clientTime:1n};
 const wallet=sdk.signingMessage(account,1,sdk.encodeOrder(order));assert.equal(sdkIntentFacts(account.toString('hex'),Buffer.from(wallet).toString('hex'),'Market').qty,'10000');
 const closeOrder={...order,kind:sdk.IntentKind.Close,qty:0n};
 const close=sample('Close');
 for(const targetNonce of [0,1]){
  const wallet=sdk.signingMessage(account,2,sdk.encodeOrder({...closeOrder,targetNonce}));
  close.work.intent=sdkIntentFacts(account.toString('hex'),Buffer.from(wallet).toString('hex'),'Close');
  if(targetNonce===0)assert.doesNotThrow(()=>semanticHash(close.work));
  else assert.throws(()=>semanticHash(close.work),/FIXED_FIRST_RUN_NONCE_HISTORY/);
 }
 const other=Buffer.from(wallet);other[7]^=1;assert.throws(()=>sdkIntentFacts(account.toString('hex'),other.toString('hex'),'Market'),/SDK_WALLET_ACCOUNT_DOMAIN/);
});
test.after(()=>{
 const summaries=[];for(const s of stores)if(s.base.db?.isOpen){summaries.push({path:s.base.path,...s.verify()});s.close();}
 writeFileSync(resolve(ROOT,'evidence/revision-fixtures.json'),JSON.stringify({operational_key_reads:0,actual_authority_signatures:0,actual_rpc_requests:0,actual_submissions:0,scope:'offline normalized roles + explicitly synthetic dev6 ABI test; A1 excluded',simulated_release_start_events_are_not_actual_authority_use:true,stores:summaries},null,2)+'\n',{mode:0o600});
});

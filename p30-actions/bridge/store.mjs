import { Store, verifySignature } from '../../src/store.mjs';
import { canonical,digestObject,exactFields,fixedHex,requireThat,sha256,SignerError } from '../../src/core.mjs';
import { FIRST_RUN,PROFILE,PROFILE_HASH } from './policy.mjs';
import { semanticHash } from './semantic.mjs';
import { REFERENCE } from '../preflight.mjs';
import { verifyFinalizedPacket } from './reconcile.mjs';
import { appendProvider,providerDisposition,providerState,verifyProviders,RESPONSE_BYTES } from './provider-state.mjs';
const ZERO='0'.repeat(64),MAX_REVISIONS=PROFILE.max_unsigned_revisions_per_job;
const SCHEMA=`
CREATE TABLE journal_scope(singleton INTEGER PRIMARY KEY CHECK(singleton=1),scope_json TEXT NOT NULL) STRICT;
CREATE TABLE journal_reservations(identity TEXT PRIMARY KEY REFERENCES decisions(identity),ordinal INTEGER NOT NULL UNIQUE CHECK(ordinal IN(0,1)),reservation_json TEXT NOT NULL) STRICT;
CREATE TABLE journal_revisions(identity TEXT PRIMARY KEY REFERENCES decisions(identity),root_identity TEXT NOT NULL REFERENCES journal_reservations(identity),revision INTEGER NOT NULL CHECK(revision>=0 AND revision<4),revision_json TEXT NOT NULL,UNIQUE(root_identity,revision)) STRICT;
CREATE TABLE journal_events(seq INTEGER PRIMARY KEY,identity TEXT NOT NULL REFERENCES journal_reservations(identity),kind TEXT NOT NULL CHECK(kind IN('RESERVED','UNSIGNED_REFRESH','RELEASE_STARTED','SIGNED','UNKNOWN','FINALIZED')),payload_json TEXT NOT NULL,previous_hash TEXT NOT NULL,event_hash TEXT NOT NULL UNIQUE) STRICT;
CREATE TABLE journal_signatures(identity TEXT PRIMARY KEY REFERENCES journal_revisions(identity),signature_json TEXT NOT NULL) STRICT;
CREATE TABLE journal_rpc_calls(seq INTEGER PRIMARY KEY,call_json TEXT NOT NULL,previous_hash TEXT NOT NULL,event_hash TEXT NOT NULL UNIQUE) STRICT;
CREATE TABLE journal_rpc_evidence(call_seq INTEGER PRIMARY KEY REFERENCES journal_rpc_calls(seq),raw_response BLOB NOT NULL,response_sha256 TEXT NOT NULL) STRICT;
CREATE TABLE journal_provider_events(seq INTEGER PRIMARY KEY,operator TEXT NOT NULL,event_json TEXT NOT NULL,previous_hash TEXT NOT NULL,event_hash TEXT NOT NULL UNIQUE) STRICT;`;
const bindingHash=context=>digestObject({...context.binding,work:{...context.binding.work,provenance:{...context.binding.work.provenance,observed_at_ms:0}}});
export class JournalStore {
 constructor(directory,{create=false,readOnly=false}={}){
  this.base=new Store(directory,{create,readOnly,mode:'operational'});
  try{
   const exists=this.base.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='journal_scope'").get();
   if(!exists){
    requireThat(create&&!readOnly&&this.base.verify().decisions===0,'SEPARATE_REHEARSAL_STORE_REQUIRED');
    this.base.atomic(()=>{this.base.db.exec(SCHEMA);for(const table of ['journal_scope','journal_reservations','journal_revisions','journal_events','journal_signatures','journal_rpc_calls','journal_rpc_evidence','journal_provider_events'])for(const operation of ['UPDATE','DELETE'])this.base.db.exec(`CREATE TRIGGER immutable_${table}_${operation.toLowerCase()} BEFORE ${operation} ON ${table} BEGIN SELECT RAISE(ABORT,'immutable rehearsal history'); END;`);});
   }
   this.verify();if(!readOnly)this.recover();
  }catch(error){this.close();throw error;}
 }
 close(){this.base.close();}
 scope(){const row=this.base.db.prepare('SELECT scope_json FROM journal_scope WHERE singleton=1').get();return row?JSON.parse(row.scope_json):null;}
 events(){return this.base.db.prepare('SELECT * FROM journal_events ORDER BY seq').all();}
 reservations(){return this.base.db.prepare('SELECT * FROM journal_reservations ORDER BY ordinal').all().map(r=>({...r,value:JSON.parse(r.reservation_json)}));}
 revisions(){return this.base.db.prepare('SELECT * FROM journal_revisions ORDER BY root_identity,revision').all().map(r=>({...r,value:JSON.parse(r.revision_json)}));}
 revision(identity){const r=this.base.db.prepare('SELECT * FROM journal_revisions WHERE identity=?').get(identity);return r?{...r,value:JSON.parse(r.revision_json)}:null;}
 active(root){const r=this.base.db.prepare('SELECT * FROM journal_revisions WHERE root_identity=? ORDER BY revision DESC LIMIT 1').get(root);return r?{...r,value:JSON.parse(r.revision_json)}:null;}
 rootState(root){return this.base.db.prepare("SELECT kind FROM journal_events WHERE identity=? AND kind!='UNSIGNED_REFRESH' ORDER BY seq DESC LIMIT 1").get(root)?.kind??null;}
 state(identity){const r=this.revision(identity);if(!r)return null;return this.active(r.root_identity).identity===identity?this.rootState(r.root_identity):'OBSOLETE';}
 append(identity,kind,payload){
  const prior=this.base.db.prepare('SELECT seq,event_hash FROM journal_events ORDER BY seq DESC LIMIT 1').get();
  const row={seq:(prior?.seq??0)+1,identity,kind,payload_json:canonical(payload),previous_hash:prior?.event_hash??ZERO},event_hash=digestObject({domain:'p30-journal-ledger-v2',...row});
  this.base.db.prepare('INSERT INTO journal_events VALUES(?,?,?,?,?,?)').run(row.seq,identity,kind,row.payload_json,row.previous_hash,event_hash);
 }
 verify(inside=false){
  if(!inside)this.base.db.exec('BEGIN;');
  try{
   const base=this.base.verify(undefined,true),scope=this.scope(),slots=this.reservations(),revisions=this.revisions(),events=this.events();
   requireThat(slots.length<=2&&revisions.length<=8&&base.decisions===revisions.length&&Boolean(scope)===Boolean(slots.length)&&this.base.db.prepare('SELECT count(*) AS n FROM journal_scope').get().n<=1,'RESERVATION_COVERAGE');
   const active=new Map(),states=new Map();let previous=ZERO;
   for(const[index,event]of events.entries()){
    const payload=JSON.parse(event.payload_json),row={seq:event.seq,identity:event.identity,kind:event.kind,payload_json:event.payload_json,previous_hash:event.previous_hash};
    requireThat(event.seq===index+1&&event.previous_hash===previous&&canonical(payload)===event.payload_json&&event.event_hash===digestObject({domain:'p30-journal-ledger-v2',...row}),'REHEARSAL_AUDIT_INTEGRITY');
    const slot=slots.find(s=>s.identity===event.identity);requireThat(slot,'ORPHAN_REHEARSAL_EVENT');const state=states.get(slot.identity);
    if(event.kind==='RESERVED'){
     const revision=revisions.find(r=>r.root_identity===slot.identity&&r.revision===0);
     requireThat(!state&&revision&&payload.slot_sha256===digestObject(slot)&&payload.revision_sha256===digestObject(revision)&&payload.scope_sha256===digestObject(scope),'RESERVATION_INTEGRITY');
     if(slot.ordinal===1){const prior=slots[0];requireThat(states.get(prior.identity)==='FINALIZED'&&canonical(revision.value.start)===canonical(active.get(prior.identity).value.end),'CLOSE_BEFORE_MARKET_FINALIZED');}
     active.set(slot.identity,revision);states.set(slot.identity,'RESERVED');
    }else if(event.kind==='UNSIGNED_REFRESH'){
     const prior=active.get(slot.identity),revision=revisions.find(r=>r.identity===payload.revision_identity);
     requireThat(state==='RESERVED'&&prior&&revision&&revision.root_identity===slot.identity&&revision.revision===prior.revision+1&&payload.previous_identity===prior.identity&&payload.revision_sha256===digestObject(revision)&&revision.value.semantic_sha256===prior.value.semantic_sha256,'UNSIGNED_REFRESH_INTEGRITY');
     active.set(slot.identity,revision);
    }else{
     const revision=active.get(slot.identity);requireThat(revision&&payload.revision_identity===revision.identity,'OBSOLETE_REVISION_EVENT');
     if(event.kind==='RELEASE_STARTED'){
      fixedHex(payload.authority_plan_sha256,32);requireThat(state==='RESERVED'&&this.base.get(revision.identity).context.evidence_mode==='reviewed-adapters','RELEASE_TRANSITION');states.set(slot.identity,event.kind);
     }else if(event.kind==='SIGNED'){
      const signed=this.signature(revision.identity,false);
      requireThat(state==='RELEASE_STARTED'&&signed&&payload.signature_sha256===digestObject(signed)&&signed.public_key===REFERENCE.evaluator_hex&&signed.message_hash===revision.value.message_sha256&&verifySignature(this.base.get(revision.identity).request,signed),'SIGNATURE_INTEGRITY');states.set(slot.identity,event.kind);
     }else if(event.kind==='UNKNOWN'){
      requireThat(['RESERVED','RELEASE_STARTED'].includes(state),'UNKNOWN_TRANSITION');fixedHex(payload.evidence_sha256,32);states.set(slot.identity,event.kind);
     }else{
      requireThat(event.kind==='FINALIZED'&&['RESERVED','SIGNED','UNKNOWN'].includes(state),'FINALITY_TRANSITION');
      const record=this.base.get(revision.identity);
      requireThat(payload.message_sha256===revision.value.message_sha256&&canonical(payload.end)===canonical(revision.value.end)&&BigInt(payload.fee_lamports)<=BigInt(PROFILE.fee_cap_lamports)&&payload.rent_lamports==='0'&&payload.evidence_mode===record.context.evidence_mode,'FINALITY_INTEGRITY');
      if(payload.evidence_mode==='reviewed-adapters')verifyFinalizedPacket(record.request,payload.packet_base64);
      else requireThat(payload.evidence_mode==='offline-fixture'&&payload.packet_base64===null,'FIXTURE_RECEIPT_REQUIRED');
      states.set(slot.identity,'FINALIZED');
     }
    }
    previous=event.event_hash;
   }
   for(const[ordinal,slot]of slots.entries()){
    requireThat(slot.ordinal===ordinal&&slot.value.ordinal===ordinal&&slot.value.stage===PROFILE.stages[ordinal]&&slot.value.run_id===scope.run_id&&slot.value.account===scope.account&&states.has(slot.identity),'SLOT_INTEGRITY');
    const list=revisions.filter(r=>r.root_identity===slot.identity);requireThat(list.length>=1&&list.length<=MAX_REVISIONS,'REVISION_CAP');
    for(const[index,r]of list.entries()){
     const record=this.base.get(r.identity),v=r.value;
     requireThat(r.revision===index&&v.identity===r.identity&&v.root_identity===slot.identity&&v.ordinal===ordinal&&v.revision===index&&v.semantic_sha256===slot.value.semantic_sha256&&v.semantic_sha256===semanticHash(record.context.binding.work)&&v.binding_hash===bindingHash(record.context)&&v.policy_sha256===PROFILE_HASH&&v.candidate_sha256===scope.candidate_sha256&&v.message_sha256===record.decision.message_sha256&&v.context_sha256===record.decision.context_sha256&&record.decision.policy_eligibility==='eligible','REVISION_INTEGRITY');
    }
    requireThat(active.get(slot.identity)?.identity===list.at(-1).identity,'REVISION_AUDIT_COVERAGE');
   }
   const signedCount=this.base.db.prepare('SELECT count(*) AS n FROM journal_signatures').get().n;
   requireThat(signedCount===events.filter(e=>e.kind==='SIGNED').length,'SIGNATURE_COVERAGE');
   const calls=this.base.db.prepare('SELECT * FROM journal_rpc_calls ORDER BY seq').all();let rpcTip=ZERO;
   requireThat(calls.length<=64,'RPC_CALL_BUDGET');
   for(const[index,row]of calls.entries()){requireThat(row.seq===index+1&&row.previous_hash===rpcTip&&row.event_hash===digestObject({domain:'p30-read-calls-v1',seq:row.seq,call_json:row.call_json,previous_hash:row.previous_hash}),'RPC_AUDIT_INTEGRITY');rpcTip=row.event_hash;}
   for(const row of this.base.db.prepare('SELECT * FROM journal_rpc_evidence').all())requireThat(calls.some(c=>c.seq===row.call_seq)&&row.raw_response.length<=RESPONSE_BYTES&&sha256(row.raw_response)===row.response_sha256,'RPC_RAW_EVIDENCE_INTEGRITY');
   const providers=verifyProviders(this.base.db,calls);
   const result={...base,provider_policy:providers,scope,transactions_reserved:slots.length,unsigned_revisions:revisions.length,fee_reserved_lamports:String(BigInt(slots.length)*BigInt(PROFILE.fee_cap_lamports)),real_signatures:signedCount,rehearsal_events:events.length,rehearsal_audit_tip:previous,rpc_calls_reserved:calls.length,rpc_audit_tip:rpcTip,states:Object.fromEntries(revisions.map(r=>[r.identity,active.get(r.root_identity)?.identity===r.identity?states.get(r.root_identity):'OBSOLETE']))};
   if(!inside)this.base.db.exec('COMMIT;');return result;
  }catch(error){if(!inside&&this.base.db.isTransaction)this.base.db.exec('ROLLBACK;');throw error;}
 }
 recordDecision(prepared){
  const {validated,context,decision,now}=prepared;
  const row={identity:validated.identity,request_hash:validated.requestHash,context_hash:decision.context_sha256,policy_hash:PROFILE_HASH,message_hash:validated.messageHash,request_json:canonical(validated.request),context_json:canonical(context),decision_json:canonical(decision),created_at_ms:now};
  requireThat(Buffer.byteLength(row.context_json)<=65536&&Buffer.byteLength(row.decision_json)<=65536,'DECISION_SIZE');
  this.base.db.prepare('INSERT INTO decisions VALUES(?,?,?,?,?,?,?,?,?)').run(...Object.values(row));this.base.append('DECISION',row.identity,{row_sha256:digestObject(row)});
 }
 reserve(prepared){
  const {validated,context,binding_hash,work,now}=prepared,semantic_sha256=semanticHash(work);
  const outcome=this.base.atomic(()=>{
   this.verify(true);requireThat(!this.base.stopped(),'ADMISSION_STOPPED');
   const prior=this.revision(validated.identity);
   if(prior){
    if(prior.value.binding_hash!==binding_hash){
     const fingerprint=digestObject({binding_hash,request_hash:validated.requestHash}),conflicts=this.base.db.prepare("SELECT payload_json FROM audit WHERE identity=? AND kind='CONFLICT'").all(validated.identity);
     if(conflicts.length<16&&!conflicts.some(r=>JSON.parse(r.payload_json).data.fingerprint===fingerprint))this.base.append('CONFLICT',validated.identity,{fingerprint});
     return {conflict:true};
    }
    return {duplicate:true};
   }
   const slots=this.reservations(),ordinal=PROFILE.stages.indexOf(work.stage),scope=this.scope();
   const proposedScope={run_id:work.run_id,account:work.account,created_at_ms:work.run_created_at_ms,expires_at_ms:work.run_expires_at_ms,candidate_sha256:context.binding.candidate_sha256,policy_sha256:PROFILE_HASH};
   if(scope)requireThat(canonical(scope)===canonical(proposedScope),'ONE_ACCOUNT_RUN_SCOPE');
   requireThat(now<work.lease_expires_at_ms&&now<work.run_expires_at_ms,'RUN_OR_LEASE_EXPIRED');
   let root=validated.identity,revision=0,slot=slots.find(s=>s.ordinal===ordinal),previous=null;
   if(slot){
    root=slot.identity;previous=this.active(root);revision=previous.revision+1;
    requireThat(this.rootState(root)==='RESERVED','SIGNED_OR_UNKNOWN_REPLACEMENT_FORBIDDEN');
    requireThat(revision<MAX_REVISIONS,'UNSIGNED_REVISION_CAP');
    requireThat(previous.value.semantic_sha256===semantic_sha256,'FINITE_STAGE_OR_COUNT');
    const old=this.base.get(previous.identity).request;
    requireThat(BigInt(work.attempt_id)>BigInt(old.attempt_id)&&BigInt(work.lease_epoch)>=BigInt(old.lease_epoch)&&(work.lease_epoch!==old.lease_epoch||work.holder===old.holder),'REVISION_FENCE_NOT_MONOTONIC');
   }else{
    if(ordinal===1){
     const market=slots[0];
     requireThat(market?.ordinal===0&&this.rootState(market.identity)==='FINALIZED','PRIOR_JOURNAL_RECONCILIATION_REQUIRED');
     const revision=this.active(market.identity);
     requireThat(canonical(work.journal.start)===canonical(revision.value.end),'PRIOR_JOURNAL_RECONCILIATION_REQUIRED');
     const predecessor=this.base.get(revision.identity).context.binding.work;
     requireThat(predecessor.stage==='Market'&&predecessor.intent.nonce===FIRST_RUN.whole_close.predecessor_market_nonce,'WHOLE_CLOSE_MARKET_NONCE_BINDING');
    }
    requireThat(ordinal===slots.length&&slots.length<2,'FINITE_STAGE_OR_COUNT');
   }
   this.recordDecision(prepared);
   const value={identity:validated.identity,root_identity:root,ordinal,revision,stage:work.stage,run_id:work.run_id,account:work.account,binding_hash,semantic_sha256,policy_sha256:PROFILE_HASH,candidate_sha256:context.binding.candidate_sha256,message_sha256:validated.messageHash,context_sha256:prepared.decision.context_sha256,start:work.journal.start,end:work.journal.end,fee_cap_lamports:PROFILE.fee_cap_lamports,lease_expires_at_ms:work.lease_expires_at_ms,run_expires_at_ms:work.run_expires_at_ms};
   if(!scope)this.base.db.prepare('INSERT INTO journal_scope VALUES(1,?)').run(canonical(proposedScope));
   if(!slot)this.base.db.prepare('INSERT INTO journal_reservations VALUES(?,?,?)').run(root,ordinal,canonical(value));
   this.base.db.prepare('INSERT INTO journal_revisions VALUES(?,?,?,?)').run(validated.identity,root,revision,canonical(value));
   const newRevision=this.revision(validated.identity);
   if(previous)this.append(root,'UNSIGNED_REFRESH',{revision_identity:validated.identity,previous_identity:previous.identity,revision_sha256:digestObject(newRevision)});
   else this.append(root,'RESERVED',{slot_sha256:digestObject(this.reservations().find(s=>s.identity===root)),revision_sha256:digestObject(newRevision),scope_sha256:digestObject(proposedScope)});
   this.verify(true);return {duplicate:false,refreshed_unsigned:Boolean(previous)};
  });
  if(outcome.conflict)throw new SignerError('IDENTITY_CONFLICT');
  return {...outcome,record:this.base.get(validated.identity),reservation_state:this.state(validated.identity)};
 }
 markUnknown(identity,evidence_sha256){
  fixedHex(identity,32);fixedHex(evidence_sha256,32);
  return this.base.atomic(()=>{this.verify(true);const r=this.revision(identity);requireThat(r&&['RESERVED','RELEASE_STARTED'].includes(this.state(identity)),'UNKNOWN_TRANSITION');this.append(r.root_identity,'UNKNOWN',{revision_identity:identity,evidence_sha256});this.verify(true);return {state:'UNKNOWN',slot_and_budget_released:false};});
 }
 finalize(identity,proof){
  fixedHex(identity,32);exactFields(proof,['evidence_mode','message_sha256','end','fee_lamports','rent_lamports','operator_evidence_sha256','packet_base64']);
  return this.base.atomic(()=>{this.verify(true);const r=this.revision(identity);
   requireThat(r&&['RESERVED','SIGNED','UNKNOWN'].includes(this.state(identity)),'FINALITY_TRANSITION');
   requireThat(proof.message_sha256===r.value.message_sha256&&canonical(proof.end)===canonical(r.value.end)&&/^(0|[1-9][0-9]{0,19})$/.test(proof.fee_lamports)&&BigInt(proof.fee_lamports)<=BigInt(PROFILE.fee_cap_lamports)&&proof.rent_lamports==='0','FINALIZED_EFFECT_MISMATCH');
   requireThat(Array.isArray(proof.operator_evidence_sha256)&&proof.operator_evidence_sha256.length===2,'TWO_OPERATORS_REQUIRED');proof.operator_evidence_sha256.forEach(x=>fixedHex(x,32));
   this.append(r.root_identity,'FINALIZED',{...proof,revision_identity:identity});this.verify(true);return {state:'FINALIZED',slot_and_budget_released:false};
  });
 }
 startRelease(prepared,authority_plan_sha256){
  fixedHex(authority_plan_sha256,32);
  return this.base.atomic(()=>{this.verify(true);const identity=prepared.validated.identity,r=this.revision(identity),record=this.base.get(identity);
   requireThat(record.context.evidence_mode==='reviewed-adapters'&&prepared.context.evidence_mode==='reviewed-adapters','FIXTURE_AUTHORITY_FORBIDDEN');
   requireThat(r?.value.binding_hash===prepared.binding_hash&&this.state(identity)==='RESERVED'&&!this.base.stopped(),'RELEASE_RECONCILIATION_REQUIRED');
   requireThat(prepared.now<prepared.work.lease_expires_at_ms&&prepared.now<prepared.work.run_expires_at_ms,'RUN_OR_LEASE_EXPIRED');
   this.append(r.root_identity,'RELEASE_STARTED',{revision_identity:identity,authority_plan_sha256});this.verify(true);
  });
 }
 finalizedMarketAuthority(){
  const market=this.reservations().find(slot=>slot.ordinal===0);
  if(!market||this.rootState(market.identity)!=='FINALIZED')return null;
  const identity=this.active(market.identity).identity;
  const event=this.events().find(e=>e.identity===market.identity&&e.kind==='RELEASE_STARTED');
  if(!event)return null;
  const release=JSON.parse(event.payload_json);
  requireThat(release.revision_identity===identity,'SEMANTIC_GRANT_PREDECESSOR');
  return {identity,authority_plan_sha256:release.authority_plan_sha256};
 }
 commitSignature(identity,value){
  return this.base.atomic(()=>{this.verify(true);const r=this.revision(identity),record=this.base.get(identity);
   requireThat(this.state(identity)==='RELEASE_STARTED'&&value.public_key===REFERENCE.evaluator_hex&&value.message_hash===record.decision.message_sha256&&verifySignature(record.request,value),'SIGNATURE_INTEGRITY');
   this.base.db.prepare('INSERT INTO journal_signatures VALUES(?,?)').run(identity,canonical(value));this.append(r.root_identity,'SIGNED',{revision_identity:identity,signature_sha256:digestObject(value)});this.verify(true);return value;
  });
 }
 signature(identity,requireSigned=true){if(requireSigned)requireThat(['SIGNED','FINALIZED'].includes(this.state(identity)),'SIGNATURE_UNAVAILABLE');const row=this.base.db.prepare('SELECT signature_json FROM journal_signatures WHERE identity=?').get(identity);return row?JSON.parse(row.signature_json):null;}
 recover(){return this.base.atomic(()=>{this.verify(true);let unknown=0;for(const slot of this.reservations())if(this.rootState(slot.identity)==='RELEASE_STARTED'){const identity=this.active(slot.identity).identity;this.append(slot.identity,'UNKNOWN',{revision_identity:identity,evidence_sha256:digestObject({reason:'restart-after-release-start',identity})});unknown++;}this.verify(true);return {unknown,released_slots:0};});}
 providerStatus(operator){requireThat(['solana','onfinality'].includes(operator),'PROVIDER_OPERATOR');return providerState(this.base.db,operator);}
 reserveReadCall(plan_sha256,operator,method,request_sha256,maxCalls,maxPerOperator,now=Date.now()){
  fixedHex(plan_sha256,32);fixedHex(request_sha256,32);requireThat(['solana','onfinality'].includes(operator)&&['getGenesisHash','getMultipleAccounts','getBlockHeight','isBlockhashValid','getFeeForMessage','simulateTransaction','getTransaction'].includes(method),'RPC_METHOD_SCOPE');
  requireThat(Number.isSafeInteger(now)&&now>=0&&Number.isInteger(maxCalls)&&maxCalls>=1&&maxCalls<=64&&Number.isInteger(maxPerOperator)&&maxPerOperator>=1&&maxPerOperator<=32,'RPC_PLAN_CAP');
  return this.base.atomic(()=>{this.verify(true);
   const state=providerState(this.base.db,operator);
   requireThat(!state.manual_block,'PROVIDER_MANUAL_BLOCK');
   requireThat(state.in_flight===null,'PROVIDER_REQUEST_IN_FLIGHT');
   requireThat(state.last_event_ms===null||now>=state.last_event_ms,'PROVIDER_CLOCK_REGRESSION');
   if(now<state.next_allowed_at_ms){requireThat(state.reason===null&&state.next_allowed_at_ms-now<=1000,'PROVIDER_BACKOFF_ACTIVE');return {deferred_until_ms:state.next_allowed_at_ms};}
   const rows=this.base.db.prepare('SELECT * FROM journal_rpc_calls ORDER BY seq').all();requireThat(rows.length<maxCalls&&rows.filter(x=>JSON.parse(x.call_json).operator===operator).length<maxPerOperator,'RPC_CALL_BUDGET');
   const call_json=canonical({plan_sha256,operator,method,request_sha256,recorded_at_ms:now}),seq=rows.length+1,previous_hash=rows.at(-1)?.event_hash??ZERO,event_hash=digestObject({domain:'p30-read-calls-v1',seq,call_json,previous_hash});
   this.base.db.prepare('INSERT INTO journal_rpc_calls VALUES(?,?,?,?)').run(seq,call_json,previous_hash,event_hash);
   appendProvider(this.base.db,operator,{kind:'BEGIN',call_seq:seq,at_ms:now,pid:process.pid});
   this.verify(true);return {seq,event_hash};
  });
 }
 finishReadCall(call_seq,raw,metadata,now=Date.now()){
  requireThat(Number.isSafeInteger(call_seq)&&Buffer.isBuffer(raw)&&raw.length<=RESPONSE_BYTES&&Number.isSafeInteger(now)&&now>=0,'RPC_RESPONSE_BOUND');
  requireThat(metadata.call_seq===call_seq&&Number.isInteger(metadata.http_status)&&metadata.http_status>=0&&metadata.http_status<=599&&Buffer.byteLength(canonical(metadata))<=16384,'RPC_RESPONSE_METADATA');
  return this.base.atomic(()=>{this.verify(true);
   const call=this.base.db.prepare('SELECT call_json FROM journal_rpc_calls WHERE seq=?').get(call_seq);requireThat(call,'RPC_CALL_NOT_RESERVED');const request=JSON.parse(call.call_json),state=providerState(this.base.db,request.operator);
   requireThat(state.in_flight===call_seq&&now>=state.last_start_ms,'RPC_PROVIDER_FENCE');
   this.base.db.prepare('INSERT INTO journal_rpc_evidence VALUES(?,?,?)').run(call_seq,raw,sha256(raw));
   appendProvider(this.base.db,request.operator,providerDisposition({...metadata,response_sha256:sha256(raw),response_bytes:raw.length},state.last_start_ms,now));
   this.verify(true);return {response_sha256:sha256(raw)};
  });
 }
 recordReadResponse(call_seq,raw,now=Date.now()){
  return this.finishReadCall(call_seq,raw,{call_seq,http_status:200,headers:{},headers_truncated:false,retry_after_raw:null,transport_error:null,parse_error:null,rpc_error:null,body_truncated:false},now);
 }
}

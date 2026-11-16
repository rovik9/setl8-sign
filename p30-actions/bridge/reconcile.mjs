import { canonical, digestObject, fixedHex, requireThat } from '../../src/core.mjs';
import { verifySignature } from '../../src/store.mjs';
import { REFERENCE } from '../preflight.mjs';
import { PROFILE } from './policy.mjs';

export function verifyFinalizedPacket(request,packetBase64) {
  requireThat(typeof packetBase64==='string'&&packetBase64.length<=1644,'FINALIZED_PACKET_BOUND');
  const packet=Buffer.from(packetBase64,'base64'),message=Buffer.from(request.message_base64,'base64');
  requireThat(packet.toString('base64')===packetBase64&&packet.length===message.length+65&&packet[0]===1&&packet.subarray(65).equals(message),'FINALIZED_EXACT_PACKET');
  const signature=packet.subarray(1,65).toString('hex');
  requireThat(verifySignature(request,{public_key:REFERENCE.evaluator_hex,signature}),'FINALIZED_SIGNATURE_INVALID');
  return signature;
}
export function recordedFinality(store,identity){
  fixedHex(identity,32);if(store.state(identity)!=='FINALIZED')return null;
  const event=store.events().findLast(e=>e.kind==='FINALIZED'&&JSON.parse(e.payload_json).revision_identity===identity);
  requireThat(event,'FINALITY_RECORD_REQUIRED');const proof=JSON.parse(event.payload_json);
  return {state:'FINALIZED',identity,duplicate:true,message_sha256:proof.message_sha256,original_proof_sha256:digestObject(proof),slot_and_budget_released:false,acquisition:'not_performed'};
}
export function createReceiptReconciler({store,observers,bindings,clock=Date.now}) {
  requireThat(Array.isArray(observers)&&observers.length===2,'TWO_OPERATORS_REQUIRED');
  const fetch=observers.map((o,i)=>{
    const op=['solana','onfinality'][i];
    requireThat(o.operator===op&&o.source_id===bindings[op+'_source_id']&&typeof o.observeFinalized==='function','RECEIPT_OBSERVER_ROLE');
    return o.observeFinalized.bind(o);
  });
  return Object.freeze({async reconcile(identity) {
    fixedHex(identity,32);const record=store.base.get(identity);
    const existing=recordedFinality(store,identity);if(existing)return existing;
    requireThat(store.state(identity)!=='OBSOLETE','UNSIGNED_REVISION_OBSOLETE');
    const cancellation=new AbortController();
    const settled=await Promise.allSettled(fetch.map(f=>Promise.resolve().then(()=>f({identity,request:record.request,context:record.context},{signal:cancellation.signal})).catch(error=>{cancellation.abort();throw error;})));
    const failed=settled.find(r=>r.status==='rejected');if(failed)throw failed.reason;const rows=settled.map(r=>r.value);
    const now=clock();
    for(let i=0;i<2;i++) {
      const o=rows[i],op=['solana','onfinality'][i];
      requireThat(o.operator===op&&o.source_id===bindings[op+'_source_id']&&o.commitment==='finalized'&&o.account===record.request.account&&o.message_sha256===record.decision.message_sha256,'FINALITY_IDENTITY');
      requireThat(Number.isSafeInteger(o.observed_at_ms)&&o.observed_at_ms<=now&&now-o.observed_at_ms<=PROFILE.max_context_age_ms,'FINALITY_FRESHNESS');
      fixedHex(o.evidence_sha256,32);
      if(record.context.evidence_mode==='reviewed-adapters')verifyFinalizedPacket(record.request,o.packet_base64);
      else requireThat(o.evidence_mode==='offline-fixture'&&o.packet_base64===null,'FIXTURE_RECEIPT_REQUIRED');
    }
    requireThat(canonical(rows[0].end)===canonical(rows[1].end)&&rows[0].fee_lamports===rows[1].fee_lamports&&rows[0].rent_lamports===rows[1].rent_lamports&&rows[0].packet_base64===rows[1].packet_base64,'FINALITY_OPERATOR_DISAGREEMENT');
    const proof={evidence_mode:record.context.evidence_mode,message_sha256:record.decision.message_sha256,end:rows[0].end,fee_lamports:rows[0].fee_lamports,rent_lamports:rows[0].rent_lamports,operator_evidence_sha256:rows.map(o=>o.evidence_sha256),packet_base64:rows[0].packet_base64};
    return store.finalize(identity,proof);
  }});
}

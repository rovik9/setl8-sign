import { readFileSync } from 'node:fs';
import { canonical, digestObject, requireThat, SignerError } from '../../src/core.mjs';
import { inspectJournal, PROFILE_HASH, validateEnvelope } from './policy.mjs';

const PINS=JSON.parse(readFileSync(new URL('./reviewed-adapters.json',import.meta.url)));
function snapshot(value) { return JSON.parse(canonical(value)); }
// This is a library bootstrap, not an unauthenticated transport. Only service-owned
// closures may occupy the decoder/work/observer roles; none comes from request JSON.
export function createJournalBridge({store,bindings,decoder,workSource,observers,clock=Date.now}) {
  const binding=snapshot(bindings);
  if(binding.evidence_mode==='reviewed-adapters') {
    requireThat(PINS.candidate_sha256!==null && PINS.backend_profile_sha256!==null,'ORIGIN_ADAPTER_REVIEW_REQUIRED');
    requireThat(binding.candidate_sha256===PINS.candidate_sha256 && binding.backend_source_id===PINS.backend_source_id && binding.solana_source_id===PINS.solana_source_id && binding.onfinality_source_id===PINS.onfinality_source_id && workSource.profile_sha256===PINS.backend_profile_sha256,'REVIEWED_ADAPTER_PIN_MISMATCH');
  } else requireThat(binding.evidence_mode==='offline-fixture','EVIDENCE_MODE');
  requireThat(decoder?.candidate_sha256===binding.candidate_sha256 && typeof decoder.decodePostJournal==='function','APPROVED_DECODER_REQUIRED');
  requireThat(workSource?.source_id===binding.backend_source_id && typeof workSource.withPreparedWork==='function','TRUSTED_WORK_SOURCE_REQUIRED');
  requireThat(Array.isArray(observers)&&observers.length===2,'TWO_OPERATORS_REQUIRED');
  const observe=observers.map((o,i)=>{
    const operator=['solana','onfinality'][i];
    requireThat(o.operator===operator && o.source_id===binding[operator+'_source_id'] && typeof o.observe==='function','OBSERVER_ROLE_MISMATCH');
    return o.observe.bind(o);
  });
  const decode=decoder.decodePostJournal.bind(decoder), withWork=workSource.withPreparedWork.bind(workSource);
  async function withCurrent(input,callback) {
    const request=snapshot(input);validateEnvelope(request);
    return withWork(request,async (initialWork,guard)=>{
      const cancellation=new AbortController();
      const observed=await Promise.allSettled(observe.map(fn=>Promise.resolve().then(()=>fn(snapshot(request),snapshot(initialWork),{signal:cancellation.signal})).catch(error=>{cancellation.abort();throw error;})));
      const failed=observed.find(r=>r.status==='rejected');if(failed)throw failed.reason;
      const observations=observed.map(r=>r.value);
      requireThat(guard && ['held-transaction','fresh-recheck'].includes(guard.mode) && typeof guard.revalidate==='function','CURRENT_FENCE_GUARD_REQUIRED');
      const decoded=await decode(request.sign_request.message_base64,snapshot(initialWork),snapshot(observations));
      const work=await guard.revalidate();
      // Snapshot mutable adapter return objects before the pure policy comparison.
      const prepared=inspectJournal(request,snapshot(work),snapshot(observations),snapshot(decoded),binding,clock());
      return callback(prepared);
    });
  }
  return Object.freeze({
    evidence_mode:binding.evidence_mode,
    candidate_sha256:binding.candidate_sha256,
    withCurrent,
    async prepare(input) {
      let validated=null;
      try {
        validated=validateEnvelope(input);
        return await withCurrent(input,prepared=>{
          const result=store.reserve(prepared);
          const ready=result.reservation_state==='RESERVED';
          const stateReason={FINALIZED:'ALREADY_FINALIZED',OBSOLETE:'UNSIGNED_REVISION_OBSOLETE',SIGNED:'SIGNATURE_ALREADY_STORED',RELEASE_STARTED:'UNKNOWN_OUTCOME_RECONCILIATION_REQUIRED',UNKNOWN:'UNKNOWN_OUTCOME_RECONCILIATION_REQUIRED'};
          return {version:'p30-devnet-journal-result-v1',status:ready?'prepared_unsigned':'blocked',identity:validated.identity,duplicate:result.duplicate,refreshed_unsigned:result.refreshed_unsigned??false,reservation_state:result.reservation_state,message_base64:validated.request.message_base64,message_sha256:validated.messageHash,context_sha256:result.record.decision.context_sha256,current_context_sha256:prepared.decision.context_sha256,policy_sha256:PROFILE_HASH,candidate_sha256:binding.candidate_sha256,reasons:ready?[]:[stateReason[result.reservation_state]],signature:null,submission:'not_performed',authority:'none',evidence_mode:binding.evidence_mode};
        });
      } catch(error) {
        const waiting=error instanceof SignerError&&(/^(WAITING_|PROVIDER_|RPC_)/.test(error.code));
        return {version:'p30-devnet-journal-result-v1',status:error instanceof SignerError&&!waiting?'refused':'blocked',identity:validated?.identity??null,duplicate:false,reservation_state:null,message_base64:null,message_sha256:validated?.messageHash??null,context_sha256:null,current_context_sha256:null,policy_sha256:PROFILE_HASH,candidate_sha256:binding.candidate_sha256,reasons:[error instanceof SignerError?error.code:'TRUSTED_ADAPTER_FAILURE'],signature:null,submission:'not_performed',authority:'none',evidence_mode:binding.evidence_mode};
      }
    }
  });
}

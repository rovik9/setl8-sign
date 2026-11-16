import { canonical, decimal, digestObject, exactFields, fixedHex, requireThat } from '../../src/core.mjs';
import { PROFILE,PROFILE_HASH,FIRST_RUN } from './policy.mjs';
export function semanticWork(work) {
 for(const field of ['canonical_job_sha256','source_policy_sha256'])fixedHex(work[field],32);
 exactFields(work.intent,['kind','market','qty','nonce','target_nonce']);
 requireThat(work.intent.market===0&&work.intent.kind===work.stage,'BTC_STAGE_INTENT_MISMATCH');
 decimal(work.intent.qty);
 requireThat(Number.isInteger(work.intent.nonce)&&work.intent.nonce>0&&Number.isInteger(work.intent.target_nonce)&&work.intent.target_nonce>=0,'INTENT_NONCE');
 const isMarket=work.stage==='Market';
 const stagePolicy=isMarket?FIRST_RUN.market:FIRST_RUN.whole_close;
 requireThat(work.intent.nonce===stagePolicy.nonce&&(!isMarket||work.journal.start.sequence===FIRST_RUN.market.required_chain_start_sequence),'FIXED_FIRST_RUN_NONCE_HISTORY');
 requireThat(work.intent.target_nonce===(isMarket?0:stagePolicy.wire_target_nonce),'FIXED_FIRST_RUN_NONCE_HISTORY');
 requireThat(work.stage==='Market'?BigInt(work.intent.qty)>0n:work.intent.qty==='0','WHOLE_CLOSE_REQUIRED');
 requireThat(work.stage!=='Market'||(BigInt(work.intent.qty)>=BigInt(FIRST_RUN.market.qty_min_units)&&BigInt(work.intent.qty)<=BigInt(FIRST_RUN.market.qty_max_units)&&BigInt(work.intent.qty)%BigInt(FIRST_RUN.market.qty_step_units)===0n),'MARKET_QUANTITY_ARMED_CEILING');
 return {domain:'p30-semantic-journal-job-v1',policy_sha256:PROFILE_HASH,run_id:work.run_id,account:work.account,stage:work.stage,work_id:work.work_id,run_created_at_ms:work.run_created_at_ms,run_expires_at_ms:work.run_expires_at_ms,canonical_job_sha256:work.canonical_job_sha256,source_policy_sha256:work.source_policy_sha256,runtime_fingerprint:work.runtime_fingerprint,wallet_intent_sha256:work.wallet_intent_sha256,verifier_evidence_sha256:work.verifier_evidence_sha256,canonical_state_sha256:work.canonical_state_sha256,journal:work.journal,intent:work.intent,account_binding:work.account_binding??null};
}
export const semanticHash=work=>digestObject(semanticWork(work));
export function verifySemanticGrant(plan,prepared,now,candidateSha) {
 exactFields(plan,['version','key_alias','evaluator_hex','candidate_sha256','policy_sha256','reference_sha256','run_id','account','trader','max_market_qty','run_deadline_ms','expires_at_ms','approval_evidence_sha256','job','predecessor']);
 requireThat(plan.version==='p30-stage-journal-semantic-grant-v1'&&plan.candidate_sha256===candidateSha&&plan.policy_sha256===PROFILE_HASH&&plan.reference_sha256===PROFILE.reference_sha256,'SEMANTIC_GRANT_PROFILE');
 const work=prepared.work,facts=semanticWork(work);
 requireThat(plan.run_id===work.run_id&&plan.account===work.account&&work.account_binding?.trader===plan.trader&&plan.run_deadline_ms===work.run_expires_at_ms&&Number.isSafeInteger(plan.expires_at_ms)&&plan.expires_at_ms<=plan.run_deadline_ms,'SEMANTIC_GRANT_ACCOUNT_OR_DEADLINE');
 requireThat(now<plan.expires_at_ms,'SEMANTIC_GRANT_EXPIRED');
 requireThat(decimal(plan.max_market_qty)>0n&&BigInt(plan.max_market_qty)<=BigInt(FIRST_RUN.market.qty_max_units)&&BigInt(work.intent.qty)<=BigInt(plan.max_market_qty),'SEMANTIC_GRANT_QUANTITY');
 const job=plan.job;
 exactFields(job,['stage','work_id','wallet_intent_sha256','semantic_sha256']);
 fixedHex(job.wallet_intent_sha256,32);fixedHex(job.semantic_sha256,32);
 requireThat(job.stage===work.stage&&job.work_id===work.work_id&&job.wallet_intent_sha256===work.wallet_intent_sha256&&job.semantic_sha256===digestObject(facts),'SEMANTIC_GRANT_JOB_MISMATCH');
 if(work.stage==='Market')requireThat(plan.predecessor===null,'SEMANTIC_GRANT_PREDECESSOR');
 else{
  exactFields(plan.predecessor,['identity','authority_plan_sha256']);
  fixedHex(plan.predecessor.identity,32);fixedHex(plan.predecessor.authority_plan_sha256,32);
 }
 return facts;
}
export function verifyCloseGrantPredecessor(close,market,marketPlanHash,retained){
 requireThat(market.job?.stage==='Market'&&market.predecessor===null&&retained&&close.predecessor.identity===retained.identity&&close.predecessor.authority_plan_sha256===marketPlanHash&&retained.authority_plan_sha256===marketPlanHash,'SEMANTIC_GRANT_PREDECESSOR');
 const scope=['version','key_alias','evaluator_hex','candidate_sha256','policy_sha256','reference_sha256','run_id','account','trader','max_market_qty','run_deadline_ms'];
 requireThat(scope.every(field=>close[field]===market[field]),'SEMANTIC_GRANT_RUN_SCOPE');
}

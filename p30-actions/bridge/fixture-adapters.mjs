import { createRequire } from 'node:module';
import { canonical, sha256 } from '../../src/core.mjs';
import { parseMessage } from '../../src/message.mjs';
import { REFERENCE } from '../preflight.mjs';
import { inspectJournal, PROFILE } from './policy.mjs';
import { createJournalBridge } from './bridge.mjs';
const {PublicKey,Message,ComputeBudgetProgram,TransactionInstruction,TransactionMessage}=createRequire('/Users/rovik/Documents/setl8-sdk/packages/typescript/package.json')('@solana/web3.js');
export const clone=x=>JSON.parse(canonical(x));
export const NOW=1793640400000;
export const bindings={candidate_sha256:sha256('offline-opaque-decoder-fixture'),backend_source_id:'fixture-backend',solana_source_id:'fixture-solana',onfinality_source_id:'fixture-onfinality',evidence_mode:'offline-fixture'};
export function sample(stage='Market',account='31'.repeat(32)) {
  const n=stage==='Market'?0:1,pk=new PublicKey(Buffer.from(account,'hex')),blockhash=new PublicKey(Buffer.from('42'.repeat(32),'hex'));
  const app=new TransactionInstruction({programId:new PublicKey(REFERENCE.lev.id),keys:[{pubkey:pk,isSigner:false,isWritable:true},{pubkey:new PublicKey(Buffer.from(REFERENCE.config_hex,'hex')),isSigner:false,isWritable:false},{pubkey:new PublicKey(Buffer.from(REFERENCE.ruleset_hex,'hex')),isSigner:false,isWritable:false}],data:Buffer.from('OPAQUE OFFLINE FIXTURE '+stage)});
  const message=Buffer.from(new TransactionMessage({payerKey:new PublicKey(REFERENCE.evaluator_public_key),recentBlockhash:blockhash.toBase58(),instructions:[ComputeBudgetProgram.setComputeUnitLimit({units:271000}),app]}).compileToLegacyMessage().serialize());
  const parsed=parseMessage(message),evidence=sha256('work-evidence-'+stage);
  const request={version:'setl8-sign-request-v1',backend_instance:'fixture-backend',account,work_id:String(n+1),attempt_id:'1',lease_epoch:'1',holder:'fixture-holder',message_base64:message.toString('base64'),message_sha256:sha256(message),last_valid_block_height:'100'};
  const input={version:'p30-devnet-journal-prepare-v1',run_id:sha256('fixture-run'),stage,trusted_work_id:sha256('work-id-'+stage),work_evidence_sha256:evidence,sign_request:request};
  const journal={raw_batch_hex:Buffer.from('opaque canonical fixture '+stage).toString('hex'),start:{sequence:String(n),hash:n===0?'00'.repeat(32):'77'.repeat(32)},end:{sequence:String(n+1),hash:n===0?'77'.repeat(32):'88'.repeat(32)}};
  const times={run_created:String(BigInt(NOW-1000)*1000000n),run_expires:String(BigInt(NOW+60000)*1000000n),lease_expires:String(BigInt(NOW+10000)*1000000n),context_expires:String(BigInt(NOW+10000)*1000000n),observed:String(BigInt(NOW)*1000000n)};
  const work={version:'p30-trusted-prepared-work-v1',trusted_work_id:input.trusted_work_id,run_id:input.run_id,run_created_at_ms:NOW-1000,run_expires_at_ms:NOW+60000,stage,backend_instance:request.backend_instance,account,origin_sha256:sha256('origin-artifact'),account_state_sha256:sha256('account-state-'+stage),work_id:request.work_id,attempt_id:request.attempt_id,holder:request.holder,lease_epoch:request.lease_epoch,lease_expires_at_ms:NOW+10000,context_expires_at_ms:NOW+10000,source_time_ns:times,fence_id:sha256('fence-'+stage),runtime_fingerprint:PROFILE.runtime_fingerprint,wallet_intent_sha256:sha256('fixture-wallet-intent'),verifier_evidence_sha256:sha256('fixture-verifier'),canonical_state_sha256:sha256('fixture-canonical-state'),compile_context:{fixture:true,blockhash_source_slot:'99'},journal,compute_units:271000,provenance:{source_id:bindings.backend_source_id,operator:'backend',evidence_sha256:evidence,observed_at_ms:NOW}};
  work.canonical_job_sha256=sha256('durable-job-'+stage);work.source_policy_sha256=sha256('fixture-source-policy');
  work.wallet_intent_sha256=sha256('fixture-wallet-intent-'+stage);
  work.intent={kind:stage,market:0,qty:stage==='Market'?'200':'0',nonce:n+1,target_nonce:0};
  work.account_binding={trader:new PublicKey(Buffer.from('65'.repeat(32),'hex')).toBase58(),challenge_id:'0',size_s:'2500000000'};
  const decoded={version:'p30-decoded-post-journal-v1',kind:'post_journal',candidate_sha256:bindings.candidate_sha256,account,application_data_hex:parsed.instructions.at(-1).data,ordered_accounts:app.keys.map(k=>Buffer.from(k.pubkey.toBytes()).toString('hex')),account_privileges:parsed.accounts.map(({address,signer,writable})=>({address,signer,writable})),journal:clone(journal)};
  const observations=['solana','onfinality'].map((operator,i)=>({version:'p30-journal-observation-v1',provenance:{operator,source_id:bindings[operator+'_source_id'],evidence_sha256:sha256('fixture-observation-'+operator),observed_at_ms:NOW},commitment:'finalized',slot:String(100+i),genesis_hex:REFERENCE.genesis_hex,lev_image_sha256:REFERENCE.lev.image_sha256,vault_image_sha256:REFERENCE.vault.image_sha256,config_hex:REFERENCE.config_hex,ruleset_hex:REFERENCE.ruleset_hex,evaluator_hex:REFERENCE.evaluator_hex,account,origin_sha256:work.origin_sha256,account_state_sha256:work.account_state_sha256,head:clone(journal.start),message_sha256:request.message_sha256,blockhash_hex:parsed.blockhash,blockhash_source_slot:'99',valid_blockhash_hex:parsed.blockhash,current_height:String(1+i),last_valid_block_height:'100',fee_lamports:'5000',evaluator_rent_lamports:'0',simulation_sha256:sha256('fixture-simulation-'+operator)}));
  return {input,work,decoded,observations,now:NOW};
}
export const inspect=s=>inspectJournal(s.input,s.work,s.observations,s.decoded,bindings,s.now);
export function refresh(s,attempt){
 const result=clone(s),message=Message.from(Buffer.from(result.input.sign_request.message_base64,'base64'));
 message.recentBlockhash=new PublicKey(Buffer.alloc(32,70+attempt)).toBase58();
 const raw=Buffer.from(message.serialize()),parsed=parseMessage(raw);
 result.input.sign_request.message_base64=raw.toString('base64');result.input.sign_request.message_sha256=sha256(raw);
 result.input.sign_request.attempt_id=String(attempt);result.work.attempt_id=String(attempt);result.work.fence_id=sha256('fixture-refresh-'+attempt);
 result.input.trusted_work_id=sha256('fixture-work-revision-'+attempt);result.work.trusted_work_id=result.input.trusted_work_id;
 result.input.work_evidence_sha256=sha256('fixture-work-evidence-'+attempt);result.work.provenance.evidence_sha256=result.input.work_evidence_sha256;
 result.observations.forEach(o=>{o.message_sha256=sha256(raw);o.blockhash_hex=parsed.blockhash;o.valid_blockhash_hex=parsed.blockhash;});
 return result;
}
export function fixtureBridge(store,s,extra={}) {
  return createJournalBridge({store,bindings,decoder:{candidate_sha256:bindings.candidate_sha256,decodePostJournal:()=>clone(s.decoded)},workSource:{source_id:bindings.backend_source_id,async withPreparedWork(_r,callback){return callback(clone(s.work),{mode:'fresh-recheck',async revalidate(){return clone(s.work);}});}},observers:['solana','onfinality'].map((operator,i)=>({operator,source_id:bindings[operator+'_source_id'],async observe(){return clone(s.observations[i]);}})),clock:()=>s.now,...extra});
}
export function fixtureFinality(s) {return {evidence_mode:'offline-fixture',message_sha256:s.input.sign_request.message_sha256,end:clone(s.work.journal.end),fee_lamports:'5000',rent_lamports:'0',operator_evidence_sha256:[sha256('fixture-finalized-solana'),sha256('fixture-finalized-onfinality')],packet_base64:null};}

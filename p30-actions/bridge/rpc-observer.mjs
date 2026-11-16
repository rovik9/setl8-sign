import { readFileSync } from 'node:fs';
import { canonical,decimal,digestObject,exactFields,parseJson,requireThat,sha256 } from '../../src/core.mjs';
import { parseMessage } from '../../src/message.mjs';
import { validateEnvelope } from './policy.mjs';
import { decodeBase58 } from './backend-map.mjs';
import { REFERENCE } from '../preflight.mjs';
import { createReadTransport } from './rpc-transport.mjs';
import { rpcU64,rpcDecimal } from './rpc-json.mjs';
const PINS=JSON.parse(readFileSync(new URL('./reviewed-adapters.json',import.meta.url)));
const PLAN=new URL('./observation-plan.json',import.meta.url);
export function approvedReadPlan(input,now){
 requireThat(typeof PINS.observation_plan_sha256==='string','READ_ONLY_ACQUISITION_GO_REQUIRED');
 const raw=readFileSync(PLAN);requireThat(raw.length<=8192&&sha256(raw)===PINS.observation_plan_sha256,'READ_PLAN_PIN_MISMATCH');
 const plan=parseJson(raw);exactFields(plan,['version','run_id','account','candidate_sha256','expires_at_ms','max_calls','max_calls_per_operator']);
 requireThat(plan.version==='p30-finite-read-plan-v1'&&plan.run_id===input.run_id&&plan.account===input.sign_request.account&&plan.candidate_sha256===PINS.candidate_sha256&&Number.isSafeInteger(plan.expires_at_ms)&&now<plan.expires_at_ms,'READ_PLAN_SCOPE_OR_EXPIRY');return plan;
}
export function createFixedRpcObserver({operator,store,readers,clock=Date.now}){
 requireThat(['solana','onfinality'].includes(operator),'OBSERVER_OPERATOR');
 requireThat(PINS.candidate_sha256!==null&&readers?.candidate_sha256===PINS.candidate_sha256&&typeof readers.queryContext==='function'&&typeof readers.normalizeObservation==='function','ORIGIN_STATE_READER_REVIEW_REQUIRED');
 const url=PINS[operator+'_rpc_url'];requireThat(typeof url==='string'&&new URL(url).protocol==='https:','FIXED_RPC_SOURCE_REVIEW_REQUIRED');
 const source_id=PINS[operator+'_source_id'];
 return Object.freeze({operator,source_id,async observe(input,work,{signal}={}){
  const validated=validateEnvelope(input),parsed=parseMessage(validated.message),plan=approvedReadPlan(input,clock());
  requireThat(parsed.format==='legacy'&&parsed.complete&&parsed.requiredSignatures===1&&parsed.accounts[0].address===REFERENCE.evaluator_hex,'RPC_MESSAGE_PROFILE');
  const query=readers.queryContext(input,work);
  requireThat(Array.isArray(query.addresses)&&query.addresses.length>0&&query.addresses.length<=16&&typeof query.blockhash_base58==='string','READER_QUERY_BOUND');
  requireThat(Array.isArray(query.simulation_addresses)&&query.simulation_addresses.length>0&&query.simulation_addresses.length<=16&&query.simulation_addresses.every(a=>parsed.accounts.some(p=>p.address===decodeBase58(a).toString('hex'))),'SIMULATION_ACCOUNT_SCOPE');
  requireThat(decodeBase58(query.blockhash_base58).toString('hex')===parsed.blockhash&&query.last_valid_block_height===validated.request.last_valid_block_height,'READER_BLOCKHASH_SOURCE_MISMATCH');
  const slot=decimal(query.blockhash_source_slot);requireThat(slot<=BigInt(Number.MAX_SAFE_INTEGER),'SLOT_RANGE');
  const observed_at_ms=clock(),commitment={commitment:'finalized',minContextSlot:Number(slot)};
  const transport=createReadTransport({store,operator,plan_sha256:PINS.observation_plan_sha256,max_calls:plan.max_calls,max_calls_per_operator:plan.max_calls_per_operator,clock,send:async body=>{
   approvedReadPlan(input,clock());requireThat(!signal?.aborted,'RPC_OBSERVATION_CANCELLED');
   return fetch(url,{method:'POST',headers:{'content-type':'application/json'},body,signal:signal?AbortSignal.any([signal,AbortSignal.timeout(5000)]):AbortSignal.timeout(5000),redirect:'error'});
  }});
  const call=(method,params)=>transport.call(method,params,{signal});
  // One HTTP request in flight and >=1 second between starts PER operator.
  // Different operators run concurrently at the bridge layer only.
  const genesis=await call('getGenesisHash',[]);
  const accounts=await call('getMultipleAccounts',[query.addresses,{...commitment,encoding:'base64'}]);
  const height=await call('getBlockHeight',[commitment]);
  const validity=await call('isBlockhashValid',[query.blockhash_base58,commitment]);
  const fee=await call('getFeeForMessage',[validated.message.toString('base64'),commitment]);
  const simulation=await call('simulateTransaction',[Buffer.concat([Buffer.from([1]),Buffer.alloc(64),validated.message]).toString('base64'),{...commitment,encoding:'base64',sigVerify:false,replaceRecentBlockhash:false,innerInstructions:true,accounts:{encoding:'base64',addresses:query.simulation_addresses}}]);
  requireThat(validity.result?.value===true&&fee.result?.value!==null&&simulation.result?.value?.err===null,'RPC_BLOCKHASH_FEE_OR_SIMULATION');
  requireThat(genesis.result===REFERENCE.genesis_hash&&rpcU64(accounts.result?.context?.slot)>=slot,'RPC_IDENTITY_OR_NUMERIC_CONTEXT');
  rpcU64(height.result);rpcU64(fee.result.value);
  const bundle={operator,source_id,query,genesis,accounts,height,validity,fee,simulation,message_sha256:validated.messageHash,blockhash_hex:parsed.blockhash};
  const normalized=await readers.normalizeObservation(bundle,input,work);
  const evidence_sha256=digestObject({operator,source_id,query,observed_at_ms,responses:[genesis,accounts,height,validity,fee,simulation].map(r=>({request_sha256:r.request_sha256,response_sha256:r.raw_sha256,call_sequence:r.call_sequence}))});
  return {...normalized,version:'p30-journal-observation-v1',commitment:'finalized',slot:rpcDecimal(accounts.result.context.slot),genesis_hex:REFERENCE.genesis_hex,provenance:{operator,source_id,evidence_sha256,observed_at_ms},message_sha256:validated.messageHash,blockhash_hex:parsed.blockhash,valid_blockhash_hex:parsed.blockhash,blockhash_source_slot:query.blockhash_source_slot,current_height:rpcDecimal(height.result),last_valid_block_height:validated.request.last_valid_block_height,fee_lamports:rpcDecimal(fee.result.value),simulation_sha256:simulation.raw_sha256};
 }});
}

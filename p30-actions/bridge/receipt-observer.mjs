import {readFileSync}from'node:fs';
import{digestObject,requireThat}from'../../src/core.mjs';
import{REFERENCE}from'../preflight.mjs';
import{approvedReadPlan}from'./rpc-observer.mjs';
import{createReadTransport}from'./rpc-transport.mjs';
import{rpcU64,rpcDecimal,rpcSafeInteger}from'./rpc-json.mjs';
import{verifyFinalizedPacket}from'./reconcile.mjs';
import{decodeFinalizedJournalState}from'./dev6-state.mjs';
import{base58}from'./chain-evidence.mjs';
const PINS=JSON.parse(readFileSync(new URL('./reviewed-adapters.json',import.meta.url)));
export function createFixedReceiptObserver({operator,store,readers,clock=Date.now}){
 requireThat(['solana','onfinality'].includes(operator),'RECEIPT_OPERATOR');
 const source_id=PINS[operator+'_source_id'],url=PINS[operator+'_rpc_url'];
 requireThat(typeof url==='string'&&new URL(url).protocol==='https:','FIXED_RPC_SOURCE_REVIEW_REQUIRED');
 return Object.freeze({operator,source_id,async observeFinalized(reference,{signal}={}){
  const record=store.base.get(reference.identity),input=record.context.binding.input,work=record.context.binding.work;
  const signed=store.signature(reference.identity,false);requireThat(signed,'ORIGINAL_SIGNED_PACKET_REQUIRED');
  const expected=Buffer.concat([Buffer.from([1]),Buffer.from(signed.signature,'hex'),Buffer.from(record.request.message_base64,'base64')]);
  verifyFinalizedPacket(record.request,expected.toString('base64'));
  const plan=approvedReadPlan(input,clock()),observed_at_ms=clock();
  const transport=createReadTransport({store,operator,plan_sha256:PINS.observation_plan_sha256,max_calls:plan.max_calls,max_calls_per_operator:plan.max_calls_per_operator,clock,send:async body=>{approvedReadPlan(input,clock());return fetch(url,{method:'POST',headers:{'content-type':'application/json'},body,signal:signal?AbortSignal.any([signal,AbortSignal.timeout(5000)]):AbortSignal.timeout(5000),redirect:'error'});}});
  const genesis=await transport.call('getGenesisHash',[],{signal});requireThat(genesis.result===REFERENCE.genesis_hash,'FINALITY_GENESIS');
  const tx=await transport.call('getTransaction',[base58(Buffer.from(signed.signature,'hex')),{encoding:'base64',commitment:'finalized',maxSupportedTransactionVersion:0}],{signal});
  requireThat(tx.result!==null,'WAITING_FOR_FINALIZED_TRANSACTION');
  requireThat(tx.result.meta?.err===null&&Array.isArray(tx.result.transaction)&&tx.result.transaction[1]==='base64'&&Buffer.from(tx.result.transaction[0],'base64').equals(expected),'FINALITY_EXACT_SIGNED_TRANSACTION');
  const packet_base64=tx.result.transaction[0];verifyFinalizedPacket(record.request,packet_base64);
  const fee=rpcU64(tx.result.meta.fee),pre=tx.result.meta.preBalances?.[0],post=tx.result.meta.postBalances?.[0];
  requireThat(fee<=10000n&&rpcU64(pre)-rpcU64(post)===fee,'FINALITY_PAYER_DEBIT');
  const query=readers.queryContext(input,work),accounts=await transport.call('getMultipleAccounts',[query.addresses,{encoding:'base64',commitment:'finalized',minContextSlot:rpcSafeInteger(tx.result.slot)}],{signal});
  requireThat(rpcU64(accounts.result.context.slot)>=rpcU64(tx.result.slot),'FINALITY_CONTEXT_FLOOR');
  const current=decodeFinalizedJournalState(accounts.result,query,work);
  return {operator,source_id,commitment:'finalized',account:record.request.account,message_sha256:record.decision.message_sha256,observed_at_ms,evidence_sha256:digestObject({operator,source_id,observed_at_ms,response_hashes:[genesis.raw_sha256,tx.raw_sha256,accounts.raw_sha256],transaction_slot:rpcDecimal(tx.result.slot),account_slot:current.slot}),evidence_mode:'reviewed-adapters',packet_base64,end:current.end,fee_lamports:String(fee),rent_lamports:'0'};
 }});
}

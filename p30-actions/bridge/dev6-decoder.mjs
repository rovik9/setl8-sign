import { canonical, decimal, exactFields, requireThat } from '../../src/core.mjs';
import { parseMessage } from '../../src/message.mjs';
import { REFERENCE } from '../preflight.mjs';
import { DEV6_SHA,sdk,web3 } from './dev6.mjs';
const {PublicKey,TransactionInstruction}=web3;
const base=new sdk.p30Devnet.Context(sdk.p30Devnet.reviewedDescriptor());
const publicHex=k=>Buffer.from(k.toBytes()).toString('hex');
export function sdkAccountBinding(addressHex,dataHex){
 const a=base.decodeTradingAccount(new PublicKey(Buffer.from(addressHex,'hex')),new PublicKey(REFERENCE.lev.id),Buffer.from(dataHex,'hex'));
 return {trader:a.trader.toBase58(),challenge_id:String(a.challengeId),size_s:String(a.sizeS)};
}
export function sdkIntentFacts(accountHex,walletHex,stage){
 const packet=Buffer.from(walletHex,'hex');requireThat(packet.length===93,'SDK_WALLET_PACKET');
 const nonce=packet.readUInt32LE(40),order=sdk.decodeOrder(packet.subarray(45));
 requireThat(Buffer.from(sdk.signingMessage(Buffer.from(accountHex,'hex'),nonce,sdk.encodeOrder(order))).equals(packet),'SDK_WALLET_ACCOUNT_DOMAIN');
 requireThat(order.market===0&&order.kind===(stage==='Market'?sdk.IntentKind.Market:sdk.IntentKind.Close),'SDK_BTC_INTENT_STAGE');
 requireThat(stage==='Market'?order.qty>0n:order.qty===0n,'SDK_WHOLE_CLOSE_REQUIRED');
 return {kind:stage,market:order.market,qty:String(order.qty),nonce,target_nonce:order.targetNonce};
}
export function toSnapshots(raw) {
 exactFields(raw,['observedSlot','chainTime','trading','wallet','config','ruleset','registry','vault','traderState']);
 const snapshots={observedSlot:decimal(raw.observedSlot),chainTime:decimal(raw.chainTime)};
 for(const n of ['trading','wallet','config','ruleset','registry','vault','traderState']){
  exactFields(raw[n],['address','owner','data']);requireThat(/^(?:[0-9a-f]{2})+$/.test(raw[n].data),'SNAPSHOT_RAW_BYTES');
  snapshots[n]={address:new PublicKey(raw[n].address),owner:new PublicKey(raw[n].owner),data:Buffer.from(raw[n].data,'hex')};
 }
 return snapshots;
}
export async function decodedBatch(rawHex) {
 const batch=sdk.decodeJournalBatch(Buffer.from(rawHex,'hex'));
 requireThat(batch.events.length>=1&&batch.events.length<=8&&batch.proofs.length<=3,'CANONICAL_BATCH_BOUNDS');
 let hash=batch.prevHash;
 for(let i=0;i<batch.events.length;i++){
  const e=batch.events[i],proof='proof'in e&&e.proof!==255?batch.proofs[e.proof]:undefined;
  hash=await sdk.journalNextHash(hash,batch.firstSeq+BigInt(i),e,proof);
 }
 const markets=[...new Set(batch.events.filter(e=>['Fill','Close','Fee'].includes(e.type)).map(e=>e.market))].sort((a,b)=>a-b);
 requireThat(markets.every(m=>m===0),'BTC_ONLY');
 return {batch,markets,journal:{raw_batch_hex:rawHex,start:{sequence:String(batch.firstSeq-1n),hash:Buffer.from(batch.prevHash).toString('hex')},end:{sequence:String(batch.firstSeq+BigInt(batch.events.length)-1n),hash:Buffer.from(hash).toString('hex')}}};
}
export function createDev6Decoder() {
 return Object.freeze({candidate_sha256:DEV6_SHA,source_id:'origin-reviewed-dev6',async decodePostJournal(messageBase64,work,observations){
  const parsed=parseMessage(Buffer.from(messageBase64,'base64'));
  requireThat(parsed.format==='legacy'&&parsed.requiredSignatures===1&&parsed.accounts[0].address===REFERENCE.evaluator_hex,'DEV6_MESSAGE_PROFILE');
  requireThat(observations.length===2&&observations.every(o=>o.sdk_snapshots),'TYPED_FRESH_SNAPSHOTS_REQUIRED');
  const decoded=await decodedBatch(work.journal.raw_batch_hex);
  requireThat(canonical(decoded.journal)===canonical(work.journal),'CANONICAL_REHASH_MISMATCH');
  let expected;
  for(const observation of observations){
   const snapshots=toSnapshots(observation.sdk_snapshots);
   const trading=base.decodeTradingAccount(snapshots.trading.address,snapshots.trading.owner,snapshots.trading.data);
   const ctx=new sdk.p30Actions.Context(sdk.p30Actions.reviewedDescriptor(),sdk.p30Devnet.reviewedDescriptor(),trading.trader,trading.challengeId,trading.sizeS);
   requireThat(publicHex(ctx.accountAddress())===work.account,'DEV6_TRADING_ACCOUNT_BINDING');
   if(work.account_binding)requireThat(canonical(sdkAccountBinding(work.account,Buffer.from(snapshots.trading.data).toString('hex')))===canonical(work.account_binding),'DEV6_ORIGIN_ACCOUNT_BINDING');
   const meta=decoded.batch.events.at(-1);
   requireThat(meta?.type==='Meta','FINAL_META_REQUIRED');
   requireThat(meta.time<=snapshots.chainTime+2n,'WAITING_FOR_FINALIZED_CLOCK');
   const request={kind:'post_journal',batchBytes:Buffer.from(work.journal.raw_batch_hex,'hex'),markets:decoded.markets};
   const actor=new PublicKey(REFERENCE.evaluator_public_key),plan=ctx.prepare(request,actor,snapshots,work.compute_units);
   const actual=parsed.instructions.at(-1);
   requireThat(publicHex(plan.instruction.programId)===parsed.accounts[actual.programIndex].address&&Buffer.from(plan.instruction.data).toString('hex')===actual.data&&plan.instruction.keys.length===actual.indices.length,'DEV6_EXACT_INSTRUCTION');
   // Compare ordered addresses first, then exact aggregate privileges separately.
   // Reconstructed per-instruction flags must use the SDK's exact meta schema.
   const instruction=new TransactionInstruction({programId:plan.instruction.programId,data:Buffer.from(actual.data,'hex'),keys:plan.instruction.keys.map((m,i)=>({...m,pubkey:new PublicKey(Buffer.from(parsed.accounts[actual.indices[i]].address,'hex'))}))});
   ctx.validateInstruction(request,actor,snapshots,work.compute_units,instruction);
   const privileges=new Map();
   for(const m of plan.instruction.keys){const address=publicHex(m.pubkey),old=privileges.get(address)??{address,signer:false,writable:false};privileges.set(address,{address,signer:old.signer||m.isSigner,writable:old.writable||m.isWritable});}
   privileges.set(REFERENCE.evaluator_hex,{address:REFERENCE.evaluator_hex,signer:true,writable:true});
   for(const address of [REFERENCE.compute_program_hex,REFERENCE.lev.address_hex]){const old=privileges.get(address);requireThat(!old||(!old.signer&&!old.writable),'DEV6_PROGRAM_PRIVILEGES');privileges.set(address,{address,signer:false,writable:false});}
   requireThat(privileges.size===parsed.accounts.length&&parsed.accounts.every(a=>{const want=privileges.get(a.address);return want&&want.signer===a.signer&&want.writable===a.writable;}),'DEV6_GLOBAL_PRIVILEGES');
   const normalized={version:'p30-decoded-post-journal-v1',kind:'post_journal',candidate_sha256:DEV6_SHA,account:work.account,application_data_hex:actual.data,ordered_accounts:plan.instruction.keys.map(m=>publicHex(m.pubkey)),account_privileges:[...privileges.values()],journal:decoded.journal};
   if(expected)requireThat(canonical(normalized)===canonical(expected),'DEV6_OPERATOR_STATE_DISAGREEMENT');
   expected=normalized;
  }
  return expected;
 }});
}

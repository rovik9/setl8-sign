import { canonical,digestObject,requireThat } from '../../src/core.mjs';
export const RESPONSE_BYTES=3*1024*1024,REQUEST_SPACING_MS=1000,ERROR_BACKOFF_MS=60000;
const ZERO='0'.repeat(64);
export function providerState(db,operator){
 let state={operator,in_flight:null,last_start_ms:null,last_event_ms:null,next_allowed_at_ms:0,manual_block:false,reason:null};
 for(const row of db.prepare('SELECT event_json FROM journal_provider_events WHERE operator=? ORDER BY seq').all(operator)){
  const e=JSON.parse(row.event_json);
  if(e.kind==='BEGIN')state={...state,in_flight:e.call_seq,last_start_ms:e.at_ms,last_event_ms:e.at_ms};
  else state={...state,in_flight:null,last_event_ms:e.at_ms,next_allowed_at_ms:e.next_allowed_at_ms,manual_block:e.disposition==='manual',reason:e.reason};
 }
 return state;
}
export function appendProvider(db,operator,event){
 requireThat(db.isTransaction,'TRANSACTION_REQUIRED');
 const previous=db.prepare('SELECT seq,event_hash FROM journal_provider_events ORDER BY seq DESC LIMIT 1').get();
 const row={seq:(previous?.seq??0)+1,operator,event_json:canonical(event),previous_hash:previous?.event_hash??ZERO};
 const event_hash=digestObject({domain:'p30-provider-lanes-v1',...row});
 db.prepare('INSERT INTO journal_provider_events VALUES(?,?,?,?,?)').run(row.seq,operator,row.event_json,row.previous_hash,event_hash);
}
export function verifyProviders(db,calls){
 let previous=ZERO;const states=new Map();
 for(const[index,row]of db.prepare('SELECT * FROM journal_provider_events ORDER BY seq').all().entries()){
  const e=JSON.parse(row.event_json),old=states.get(row.operator)??{in_flight:null,last_start_ms:null};
  requireThat(row.seq===index+1&&row.previous_hash===previous&&row.event_json===canonical(e)&&row.event_hash===digestObject({domain:'p30-provider-lanes-v1',seq:row.seq,operator:row.operator,event_json:row.event_json,previous_hash:row.previous_hash})&&['solana','onfinality'].includes(row.operator),'PROVIDER_AUDIT_INTEGRITY');
  const call=calls.find(c=>c.seq===e.call_seq);requireThat(call&&JSON.parse(call.call_json).operator===row.operator,'PROVIDER_CALL_LINK');
  if(e.kind==='BEGIN'){
   requireThat(old.in_flight===null&&(!old.last_start_ms||e.at_ms>=old.last_start_ms+REQUEST_SPACING_MS)&&e.at_ms>=(old.last_event_ms??0)&&!old.manual_block&&e.at_ms>=(old.next_allowed_at_ms??0),'PROVIDER_SERIALIZATION_INTEGRITY');
   states.set(row.operator,{...old,in_flight:e.call_seq,last_start_ms:e.at_ms,last_event_ms:e.at_ms});
  }else{
   requireThat(e.kind==='END'&&old.in_flight===e.call_seq&&e.at_ms>=old.last_event_ms&&['allow','manual','backoff'].includes(e.disposition)&&e.next_allowed_at_ms>=old.last_start_ms+REQUEST_SPACING_MS,'PROVIDER_COMPLETION_INTEGRITY');
   states.set(row.operator,{...old,in_flight:null,last_event_ms:e.at_ms,next_allowed_at_ms:e.next_allowed_at_ms,manual_block:e.disposition==='manual'});
  }
  previous=row.event_hash;
 }
 requireThat(calls.every(c=>db.prepare("SELECT seq FROM journal_provider_events WHERE json_extract(event_json,'$.kind')='BEGIN' AND json_extract(event_json,'$.call_seq')=?").get(c.seq)),'PROVIDER_BEGIN_COVERAGE');
 return {audit_tip:previous,states:Object.fromEntries(states)};
}
function retryAfter(raw,now){
 if(raw===null)return {until_ms:null,invalid:false};
 if(/^[0-9]+$/.test(raw)){const n=BigInt(raw)*1000n+BigInt(now);return n<=BigInt(Number.MAX_SAFE_INTEGER)?{until_ms:Number(n),invalid:false}:{until_ms:null,invalid:true};}
 if(!/^[A-Z][a-z]{2}, [0-9]{2} [A-Z][a-z]{2} [0-9]{4} [0-9]{2}:[0-9]{2}:[0-9]{2} GMT$/.test(raw))return {until_ms:null,invalid:true};
 const parsed=Date.parse(raw);return Number.isSafeInteger(parsed)?{until_ms:Math.max(now,parsed),invalid:false}:{until_ms:null,invalid:true};
}
export function providerDisposition(metadata,start,now){
 const retry=retryAfter(metadata.retry_after_raw??null,now);
 const denied=metadata.http_status===403||metadata.http_status===429||metadata.rpc_error==='RPC_POLICY_DENIAL';
 const error=metadata.transport_error!==null||metadata.parse_error!==null||metadata.rpc_error!==null||metadata.http_status!==200||metadata.body_truncated;
 const manual=denied||retry.invalid||metadata.headers_truncated;
 return {kind:'END',call_seq:metadata.call_seq,at_ms:now,disposition:manual?'manual':error?'backoff':'allow',reason:denied?'HTTP_POLICY_DENIAL':retry.invalid?'INVALID_RETRY_AFTER':metadata.headers_truncated?'HEADERS_BOUND':error?'RECORDED_PROVIDER_FAILURE':null,next_allowed_at_ms:Math.max(start+REQUEST_SPACING_MS,manual||error?now+ERROR_BACKOFF_MS:0,retry.until_ms??0),retry_after_until_ms:retry.until_ms,metadata};
}

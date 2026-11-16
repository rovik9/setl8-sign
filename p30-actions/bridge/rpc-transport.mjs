import { canonical,digestObject,requireThat,sha256,SignerError } from '../../src/core.mjs';
import { parseRpcJson } from './rpc-json.mjs';
import { RESPONSE_BYTES } from './provider-state.mjs';
function headersOf(headers){
 const result={};let total=0,count=0,truncated=false;
 for(const[name,value]of headers.entries()){
  if(++count>128){truncated=true;break;}const bounded=value.slice(0,1024);total+=Buffer.byteLength(name)+Buffer.byteLength(bounded);
  if(total>8192){truncated=true;break;}result[name]=bounded;if(value.length>1024)truncated=true;
 }
 const retry=headers.get('retry-after');
 return {headers:result,headers_truncated:truncated,retry_after_raw:retry===null?null:retry.slice(0,1024)};
}
async function bodyOf(response){
 let size=0,truncated=false,error=null;const chunks=[];
 if(!response.body)return {raw:Buffer.alloc(0),truncated:false,error:'MISSING_RESPONSE_BODY'};
 const reader=response.body.getReader();
 try{
  while(true){const next=await reader.read();if(next.done)break;const chunk=Buffer.from(next.value),remaining=RESPONSE_BYTES-size;
   if(chunk.length>remaining){if(remaining>0)chunks.push(chunk.subarray(0,remaining));size=RESPONSE_BYTES;truncated=true;try{await reader.cancel();}catch{}break;}
   chunks.push(chunk);size+=chunk.length;
  }
 }catch{error='RESPONSE_BODY_TRANSPORT_FAILURE';}
 return {raw:Buffer.concat(chunks,size),truncated,error};
}
// Explicit offline seam. Production passes only its closed fixed-URL sender,
// fixed approved plan, store and real clock; none is accepted from request JSON.
export function createReadTransport({store,operator,plan_sha256,max_calls,max_calls_per_operator,send,clock=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms))}){
 requireThat(['solana','onfinality'].includes(operator)&&typeof send==='function','PROVIDER_TRANSPORT_ROLE');
 return Object.freeze({async call(method,params,{signal}={}){
  requireThat(!signal?.aborted,'RPC_OBSERVATION_CANCELLED');
  const body={jsonrpc:'2.0',id:1,method,params},request_sha256=digestObject(body);
  let reservation=store.reserveReadCall(plan_sha256,operator,method,request_sha256,max_calls,max_calls_per_operator,clock());
  if(reservation.deferred_until_ms!==undefined){
   const delay=reservation.deferred_until_ms-clock();requireThat(delay>=0&&delay<=1000,'PROVIDER_PACING_BOUND');
   await sleep(delay);requireThat(!signal?.aborted,'RPC_OBSERVATION_CANCELLED');
   reservation=store.reserveReadCall(plan_sha256,operator,method,request_sha256,max_calls,max_calls_per_operator,clock());
   requireThat(reservation.seq!==undefined,'PROVIDER_PACING_RACE');
  }
  const metadata={call_seq:reservation.seq,http_status:0,headers:{},headers_truncated:false,retry_after_raw:null,transport_error:null,parse_error:null,rpc_error:null,body_truncated:false};
  let raw=Buffer.alloc(0),parsed=null;
  try{
   const response=await send(canonical(body),signal);
   metadata.http_status=response.status;Object.assign(metadata,headersOf(response.headers));
   const read=await bodyOf(response);raw=read.raw;metadata.body_truncated=read.truncated;metadata.transport_error=read.error;
   if(metadata.http_status===200&&!read.truncated&&!read.error){
    try{parsed=parseRpcJson(raw);if(parsed&&Object.hasOwn(parsed,'error'))metadata.rpc_error=[403,429,-32604].includes(parsed.error?.code)?'RPC_POLICY_DENIAL':'RPC_ERROR';requireThat(parsed?.jsonrpc==='2.0'&&parsed.id===1&&Object.hasOwn(parsed,'result')&&!Object.hasOwn(parsed,'error'),'RPC_RESPONSE_ERROR');}
    catch(error){metadata.parse_error=error instanceof SignerError?error.code:'RPC_JSON_FAILURE';}
   }
  }catch{metadata.transport_error=signal?.aborted?'PEER_OBSERVATION_CANCELLED':'RPC_TRANSPORT_FAILURE';}
  // Raw bytes/status/headers and lane disposition commit together. Any failure
  // here retains BEGIN as unknown in-flight; another process cannot bypass it.
  store.finishReadCall(reservation.seq,raw,metadata,clock());
  requireThat(metadata.http_status===200&&!metadata.transport_error&&!metadata.parse_error&&!metadata.body_truncated&&!metadata.headers_truncated,'RPC_RECORDED_PROVIDER_FAILURE');
  return {result:parsed.result,raw_sha256:sha256(raw),call_sequence:reservation.seq,request_sha256};
 }});
}

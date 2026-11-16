import{spawn}from'node:child_process';
import{readFileSync}from'node:fs';
import{canonical,exactFields,fixedHex,parseJson,requireThat,sha256,SignerError}from'../../src/core.mjs';
import{backendReference,mapBackendWork,stableBackendBody}from'./backend-map.mjs';
import{sdkAccountBinding,sdkIntentFacts}from'./dev6-decoder.mjs';
import{validateCompileContext,validateOriginEvidence,originFactsFromBytes}from'./chain-evidence.mjs';
const PINS=JSON.parse(readFileSync(new URL('./reviewed-adapters.json',import.meta.url)));
export const EVIDENCE_CAPS=Object.freeze({origin:65536,params:8192,response:6291456,capture_record:65536});
const cache=new Map(),pending=new Map();let cacheBytes=0;
function readPermission(){
 requireThat(typeof PINS.observation_plan_sha256==='string','READ_ONLY_ACQUISITION_GO_REQUIRED');
 const bytes=readFileSync(new URL('./observation-plan.json',import.meta.url));requireThat(bytes.length<=8192&&sha256(bytes)===PINS.observation_plan_sha256,'READ_PLAN_PIN_MISMATCH');
 const plan=parseJson(bytes);requireThat(plan.version==='p30-finite-read-plan-v1'&&Number.isSafeInteger(plan.expires_at_ms)&&Date.now()<plan.expires_at_ms,'READ_PLAN_SCOPE_OR_EXPIRY');
}
async function fixedCommand(args,input,limit){
 requireThat(typeof PINS.backend_profile_sha256==='string'&&typeof PINS.backend_executable==='string'&&typeof PINS.backend_executable_sha256==='string','BACKEND_EXECUTABLE_REVIEW_REQUIRED');
 readPermission();requireThat(sha256(readFileSync(PINS.backend_executable))===PINS.backend_executable_sha256,'BACKEND_EXECUTABLE_PIN_MISMATCH');
 return new Promise((resolve,reject)=>{
  const child=spawn(PINS.backend_executable,args,{env:{PATH:'/usr/bin:/bin'},stdio:['pipe','pipe','pipe']});let stdoutBytes=0,stderrBytes=0,done=false;const chunks=[];
  const finish=(error,value)=>{if(done)return;done=true;clearTimeout(timer);error?reject(error):resolve(value);};
  const timer=setTimeout(()=>{child.kill('SIGKILL');finish(new SignerError('FIXED_BACKEND_RESOLVER_TIMEOUT'));},2000);
  child.stdout.on('data',chunk=>{stdoutBytes+=chunk.length;if(stdoutBytes>limit){child.kill('SIGKILL');finish(new SignerError('FIXED_BACKEND_STDOUT_BOUND'));}else chunks.push(chunk);});
  child.stderr.on('data',chunk=>{stderrBytes+=chunk.length;if(stderrBytes>8192){child.kill('SIGKILL');finish(new SignerError('FIXED_BACKEND_STDERR_BOUND'));}});
  child.on('error',()=>finish(new SignerError('FIXED_BACKEND_RESOLVER_UNAVAILABLE')));
  child.on('close',code=>code===0?finish(null,Buffer.concat(chunks)):finish(new SignerError('FIXED_BACKEND_RESOLVER_UNAVAILABLE')));
  child.stdin.on('error',()=>finish(new SignerError('FIXED_BACKEND_INPUT_FAILURE')));child.stdin.end(input);
 });
}
async function fixedResolve(reference){
 const input=Buffer.from(canonical(reference));requireThat(input.length<=8192,'BACKEND_REFERENCE_BOUND');
 return parseJson(await fixedCommand(['dev3000','resolve-signing-work'],input,65536));
}
export function evidenceReference(kind,digest){
 requireThat(Object.hasOwn(EVIDENCE_CAPS,kind),'BACKEND_EVIDENCE_KIND');fixedHex(digest,32);
 const ref={format:'setl8-devnet-chain-evidence-ref-v1',kind,sha256:digest};
 requireThat(Buffer.byteLength(canonical(ref))<=1024,'BACKEND_EVIDENCE_REFERENCE_BOUND');return ref;
}
export function validateEvidenceBytes(ref,bytes){
 exactFields(ref,['format','kind','sha256']);requireThat(ref.format==='setl8-devnet-chain-evidence-ref-v1'&&Object.hasOwn(EVIDENCE_CAPS,ref.kind),'BACKEND_EVIDENCE_KIND');
 fixedHex(ref.sha256,32);requireThat(Buffer.isBuffer(bytes)&&bytes.length<=EVIDENCE_CAPS[ref.kind]&&sha256(bytes)===ref.sha256,'BACKEND_EVIDENCE_ORIGINAL_BYTES');
 try{new TextDecoder('utf8',{fatal:true}).decode(bytes);}catch{requireThat(false,'BACKEND_EVIDENCE_UTF8');}return bytes;
}
export async function resolveChainEvidence(kind,digest){
 const ref=evidenceReference(kind,digest),key=kind+':'+digest;readPermission();
 if(cache.has(key))return Buffer.from(cache.get(key));
 if(pending.has(key))return Buffer.from(await pending.get(key));
 const task=(async()=>{
  const bytes=validateEvidenceBytes(ref,await fixedCommand(['dev3000','resolve-chain-evidence'],Buffer.from(canonical(ref)),EVIDENCE_CAPS[kind]));
  while(cache.size>=32||cacheBytes+bytes.length>16*1024*1024){const first=cache.keys().next().value;if(first===undefined)break;cacheBytes-=cache.get(first).length;cache.delete(first);}
  cache.set(key,Buffer.from(bytes));cacheBytes+=bytes.length;return bytes;
 })();pending.set(key,task);
 try{return Buffer.from(await task);}finally{pending.delete(key);}
}
export const loadOriginalOrigin=digest=>resolveChainEvidence('origin',digest);
export function validateCaptureRecord(ref,bytes){
 validateEvidenceBytes(evidenceReference('capture_record',ref.capture_id),bytes);const record=parseJson(bytes);
 exactFields(record,['format','slot_id','job_id','operator','endpoint','method','params','params_sha256','response_sha256','received_unix_ns','http_status','headers','error']);
 requireThat(record.format==='setl8-devnet-rpc-capture-v1'&&record.operator===ref.operator&&record.method===ref.method&&record.params_sha256===ref.params_sha256&&record.response_sha256===ref.response_sha256&&record.received_unix_ns===ref.received_unix_ns&&record.http_status===200&&ref.http_status==='200'&&record.error===null,'BACKEND_CAPTURE_RECORD_BINDING');return record;
}
export async function loadOriginalCapture(ref,kind){
 // The backend owns immutable capture records and raw params/response bytes.
 // No paths, URLs, manual file copies or new acquisition are accepted here.
 requireThat(['params','response'].includes(kind),'BACKEND_EVIDENCE_KIND');
 validateCaptureRecord(ref,await resolveChainEvidence('capture_record',ref.capture_id));
 return resolveChainEvidence(kind==='params'?'params':'response',kind==='params'?ref.params_sha256:ref.response_sha256);
}
export async function authenticateOriginalOrigin(work){return originFactsFromBytes(await loadOriginalOrigin(work.origin_sha256),work.origin_sha256,loadOriginalCapture);}
export function createFixedLocalWorkSource(){
 requireThat(typeof PINS.backend_profile_sha256==='string'&&typeof PINS.backend_executable_sha256==='string'&&typeof PINS.backend_executable==='string','ORIGIN_BACKEND_SOURCE_REVIEW_REQUIRED');
 return createResolverSourceForTests(fixedResolve,loadOriginalOrigin,{source_id:PINS.backend_source_id,profile_sha256:PINS.backend_profile_sha256,
  async validateEvidence(input,out,origin){const c=validateCompileContext(out);requireThat(c.blockhash.last_valid_block_height===input.sign_request.last_valid_block_height,'BACKEND_BLOCKHASH_EXPIRY');await validateOriginEvidence(out,origin,loadOriginalCapture);},
  normalizeAccount:out=>{const binding=sdkAccountBinding(out.account,out.account_state_bytes_hex);requireThat(binding.trader===out.trader,'BACKEND_TRADER_ACCOUNT_BINDING');return binding;}});
}
// Offline-only dependency seam; production bootstrap above fixes executable,
// source profile/database marker and digest resolver. Request JSON cannot select it.
export function createResolverSourceForTests(resolveReference,originReader,descriptor){
 return Object.freeze({source_id:descriptor.source_id,profile_sha256:descriptor.profile_sha256,async withPreparedWork(input,callback){
  const reference=backendReference(input),first=await resolveReference(reference);
  const validate=async out=>{
   requireThat(out.source_profile_sha256===descriptor.profile_sha256,'BACKEND_SOURCE_PROFILE_MISMATCH');
   const origin=await originReader(out.origin_sha256);
   if(descriptor.validateEvidence)await descriptor.validateEvidence(input,out,origin);
   const mapped=mapBackendWork(input,out,origin);
   if(descriptor.normalizeAccount){mapped.account_binding=descriptor.normalizeAccount(out);mapped.intent=sdkIntentFacts(out.account,out.wallet_signing_message_hex,out.stage);mapped.canonical_job_sha256=out.work_payload_sha256;mapped.source_policy_sha256=out.source_policy_sha256;const armed=out.prepared_compile_context.market_quantity_policy;requireThat(mapped.account_binding.size_s==='2500000000'&&(mapped.intent.kind!=='Market'||BigInt(mapped.intent.qty)<=BigInt(armed.max_units)),'TRUSTED_ARMED_QUANTITY_CEILING');}
   requireThat(mapped.provenance.source_id===descriptor.source_id,'BACKEND_SOURCE_ID_MISMATCH');return mapped;
  };
  const initial=await validate(first),baseline=stableBackendBody(first);
  const guard=Object.freeze({mode:'fresh-recheck',async revalidate(){const current=await resolveReference(reference);requireThat(stableBackendBody(current)===baseline,'PREPARED_WORK_CHANGED_DURING_CHECK');return validate(current);}});
  return await callback(initial,guard);
 }});
}

import assert from 'node:assert/strict';
import test from 'node:test';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {sha256} from '../../src/core.mjs';
import {JournalStore} from './store.mjs';
import {parseRpcJson,rpcU64,rpcSafeInteger,RpcNumber} from './rpc-json.mjs';
import {createReadTransport} from './rpc-transport.mjs';
import {RESPONSE_BYTES} from './provider-state.mjs';
import {verifyProgramImage} from './dev6-state.mjs';
import {REFERENCE} from '../preflight.mjs';
const ROOT=fileURLToPath(new URL('./',import.meta.url)),parent=resolve(ROOT,'data');
if(!existsSync(parent))mkdirSync(parent,{mode:0o700});const directory=mkdtempSync(resolve(parent,'rpc-tests-')),stores=[],outcomes=[];
const NOW=1793640400000,plan=sha256('OFFLINE RPC PLAN'),json=result=>JSON.stringify({jsonrpc:'2.0',id:1,result});
function open(name){const s=new JournalStore(resolve(directory,name),{create:true});stores.push(s);return s;}
function transport(store,operator,send,t={now:NOW}){return createReadTransport({store,operator,plan_sha256:plan,max_calls:64,max_calls_per_operator:32,send,clock:()=>t.now,sleep:async ms=>{t.now+=ms;}});}
function lastMetadata(store){return JSON.parse(store.base.db.prepare("SELECT event_json FROM journal_provider_events ORDER BY seq DESC LIMIT 1").get().event_json).metadata;}
test('strict RPC parser preserves u64 and decimal lexemes without rounding; rejects duplicate/UTF8/depth/trailing data',()=>{
 const parsed=parseRpcJson(Buffer.from('{"rentEpoch":18446744073709551615,"decimal":0.10000000000000000001,"slot":9007199254740993,"id":1}'));
 assert.equal(rpcU64(parsed.rentEpoch),18446744073709551615n);assert.equal(rpcU64(parsed.slot),9007199254740993n);
 assert(parsed.decimal instanceof RpcNumber);assert.equal(parsed.decimal.lexeme,'0.10000000000000000001');
 assert.throws(()=>rpcU64(parsed.decimal),/RPC_U64/);assert.throws(()=>rpcSafeInteger(parsed.slot),/RPC_SAFE_INTEGER/);
 for(const source of ['{"a":1,"a":2}','{"a":1,"\\u0061":2}','{"__proto__":1}','[1] true','['.repeat(34)+'0'+']'.repeat(34)])assert.throws(()=>parseRpcJson(Buffer.from(source)),/RPC_JSON_/);
 assert.throws(()=>parseRpcJson(Buffer.from([0xc0,0xaf])),/RPC_JSON_UTF8/);
 const huge=parseRpcJson(Buffer.from('{"value":'+'9'.repeat(1000)+'}'));assert(huge.value instanceof RpcNumber);assert.throws(()=>rpcU64(huge.value),/RPC_U64/);
});
test('full historical two-image captures fit measured cap and pass strict lossless parser and exact image/link checks',()=>{
 const root='/Users/rovik/Documents/setl8-back/.local/p30-acquisition/run-1793503578075041000/';
 for(const[name,expected]of [['05-solana_public_devnet-getMultipleAccounts','e334fa2b7eeec2c510d954bc2527b4268387198fcb191d23f9b38cf0ae72c5e5'],['06-onfinality_public_devnet-getMultipleAccounts','bf5f8a7a27edf6c14651e7c704d8742d95e64bcd4158978c075d3b3d80457ec0']]){
  const raw=readFileSync(root+name+'.response.bin');assert.equal(sha256(raw),expected);assert(raw.length<RESPONSE_BYTES);
  const req=JSON.parse(readFileSync(root+name+'.request.json')),parsed=parseRpcJson(raw),values=parsed.result.value;
  const rec=address=>{const value=values[req.params[0].indexOf(address)];return {address,owner:value.owner,data:Buffer.from(value.data[0],'base64'),executable:value.executable};};
  for(const[pin,pda]of [[REFERENCE.lev,'3yb1VTr3Vnkesw1KZpv7ix74doyXEow373AxWR5inxF5'],[REFERENCE.vault,'AkTjG81Ky68b7S1EcvoC1vpBcysUAjRkzHxv8pBypRVb']]){
   assert.equal(verifyProgramImage(rec(pin.id),rec(pda),pin),pin.image_sha256);
   const bad=rec(pda);bad.data[45]^=1;assert.throws(()=>verifyProgramImage(rec(pin.id),bad,pin),/PROGRAM_IMAGE_HASH/);
  }
  outcomes.push({historical_capture:name,bytes:raw.length,sha256:expected,fresh_attestation:false});
 }
});
test('per-operator requests serialize and pace starts; independent operators may be in flight concurrently',async()=>{
 const store=open('serialized'),t={now:NOW},starts=[];let finish;
 const first=transport(store,'solana',async()=>{starts.push(t.now);return await new Promise(r=>finish=r);},t);
 const pending=first.call('getGenesisHash',[]);await Promise.resolve();
 await assert.rejects(transport(store,'solana',async()=>new Response(json('forbidden')),t).call('getBlockHeight',[]),/PROVIDER_REQUEST_IN_FLIGHT/);
 const other=await transport(store,'onfinality',async()=>new Response(json('independent')),t).call('getGenesisHash',[]);assert.equal(other.result,'independent');
 finish(new Response(json('first')));await pending;
 const next=transport(store,'solana',async()=>{starts.push(t.now);return new Response(json('next'));},t);
 await next.call('getBlockHeight',[]);assert.equal(starts[1]-starts[0],1000);assert.equal(store.providerStatus('solana').in_flight,null);
});
test('403/429 preserve status headers Retry-After and full body, and manual denial survives new jobs/restarts',async()=>{
 for(const status of [403,429]){
  const name='manual-'+status,store=open(name),t={now:NOW},body='OFFLINE denial body '+status;
  await assert.rejects(transport(store,'solana',async()=>new Response(body,{status,headers:{'retry-after':'120','x-fixture':'retained'}}),t).call('getGenesisHash',[]),/RPC_RECORDED_PROVIDER_FAILURE/);
  const meta=lastMetadata(store);assert.equal(meta.http_status,status);assert.equal(meta.headers['retry-after'],'120');assert.equal(meta.retry_after_raw,'120');
  assert.equal(Buffer.from(store.base.db.prepare('SELECT raw_response FROM journal_rpc_evidence').get().raw_response).toString('utf8'),body);
  store.close();const reopened=new JournalStore(resolve(directory,name));stores.push(reopened);t.now+=86400000;
  const request=createReadTransport({store:reopened,operator:'solana',plan_sha256:sha256('DIFFERENT JOB PLAN'),max_calls:64,max_calls_per_operator:32,send:async()=>{throw Error('must not fetch');},clock:()=>t.now});
  await assert.rejects(request.call('getGenesisHash',[]),/PROVIDER_MANUAL_BLOCK/);assert.equal(reopened.verify().rpc_calls_reserved,1);
 }
});
test('503 Retry-After and transport failures record bounded persistent backoff with no automatic retry',async()=>{
 const store=open('backoff'),t={now:NOW};let sends=0;
 await assert.rejects(transport(store,'solana',async()=>{sends++;return new Response('offline 503',{status:503,headers:{'retry-after':'120'}});},t).call('getGenesisHash',[]),/RPC_RECORDED_PROVIDER_FAILURE/);
 assert.equal(sends,1);assert.equal(store.providerStatus('solana').next_allowed_at_ms,NOW+120000);
 t.now+=119999;await assert.rejects(transport(store,'solana',async()=>{sends++;return new Response(json('not yet'));},t).call('getBlockHeight',[]),/PROVIDER_BACKOFF_ACTIVE/);assert.equal(sends,1);
 const failed=open('transport-error');
 await assert.rejects(transport(failed,'onfinality',async()=>{throw Error('network failure');}).call('getGenesisHash',[]),/RPC_RECORDED_PROVIDER_FAILURE/);
 assert.equal(lastMetadata(failed).transport_error,'RPC_TRANSPORT_FAILURE');assert.equal(failed.providerStatus('onfinality').next_allowed_at_ms,NOW+60000);
});
test('duplicate JSON, invalid UTF8 and over-cap bodies preserve bounded error evidence and never become chain observations',async()=>{
 const cases=[['duplicate',Buffer.from('{"jsonrpc":"2.0","id":1,"result":1,"result":2}'),'RPC_JSON_DUPLICATE_FIELD'],['utf8',Buffer.from([0xff]),'RPC_JSON_UTF8']];
 for(const[name,raw,code]of cases){
  const store=open(name);
  await assert.rejects(transport(store,'solana',async()=>new Response(raw)).call('getGenesisHash',[]),/RPC_RECORDED_PROVIDER_FAILURE/);
  assert.equal(lastMetadata(store).parse_error,code);assert.equal(store.base.db.prepare('SELECT response_sha256 FROM journal_rpc_evidence').get().response_sha256,sha256(raw));
 }
 const cap=open('cap'),raw=Buffer.alloc(RESPONSE_BYTES+1,120);
 await assert.rejects(transport(cap,'solana',async()=>new Response(raw)).call('getMultipleAccounts',[]),/RPC_RECORDED_PROVIDER_FAILURE/);
 assert.equal(lastMetadata(cap).body_truncated,true);assert.equal(lastMetadata(cap).response_bytes,RESPONSE_BYTES);
 assert.equal(cap.base.db.prepare('SELECT length(raw_response) AS n FROM journal_rpc_evidence').get().n,RESPONSE_BYTES);
});
test('unknown in-flight reservation survives process exit and fences a second signer process',async()=>{
 const name='process-fence',store=open(name);store.close();
 const result=await new Promise(resolve=>{
  const child=spawn(process.execPath,[fileURLToPath(new URL('./store-worker.mjs',import.meta.url)),resolvePath(name),'rpc-pending'],{stdio:['ignore','pipe','pipe']});let text='';child.stdout.on('data',x=>text+=x);child.on('close',code=>resolve({code,text}));
 });
 assert.equal(result.code,0);
 const reopened=new JournalStore(resolvePath(name));stores.push(reopened);
 assert.notEqual(reopened.providerStatus('solana').in_flight,null);
 await assert.rejects(transport(reopened,'solana',async()=>{throw Error('must not fetch');},{now:NOW+100000}).call('getGenesisHash',[]),/PROVIDER_REQUEST_IN_FLIGHT/);
});
function resolvePath(name){return resolve(directory,name);}
test.after(()=>{
 const summaries=[];for(const store of stores)if(store.base.db?.isOpen){summaries.push({path:store.base.path,...store.verify()});store.close();}
 const evidence={actual_network_requests:0,actual_key_reads:0,actual_signatures:0,body_cap_bytes:RESPONSE_BYTES,per_operator_start_spacing_ms:1000,one_in_flight_per_operator:true,shared_process_fence:true,automatic_retries:0,provider_rotation:false,historical_capture_checks:outcomes,store_summaries:summaries};
 writeFileSync(resolve(ROOT,'evidence/rpc-fixtures.json'),JSON.stringify(evidence,null,2)+'\n',{mode:0o600});
});

import assert from'node:assert/strict';
import test from'node:test';
import{generateKeyPairSync,sign}from'node:crypto';
import{mkdtempSync,readFileSync,writeFileSync}from'node:fs';
import{fileURLToPath}from'node:url';import{join}from'node:path';
import{sha256}from'../../src/core.mjs';
import{evidenceReference,validateEvidenceBytes,validateCaptureRecord,EVIDENCE_CAPS}from'./backend-source.mjs';
import{originFactsFromBytes}from'./chain-evidence.mjs';
import{parseRpcJson}from'./rpc-json.mjs';
import{recoverSignature,reconstructVerifiedPacket}from'./recover-signature.mjs';
import{runCliCommand}from'./cli-runner.mjs';
import{JournalStore}from'./store.mjs';
import{sample,fixtureBridge}from'./fixture-adapters.mjs';
import{REFERENCE}from'../preflight.mjs';
test('DB evidence validates verbatim original bytes, strict refs, hash, kind bounds and UTF8',()=>{
 const b=Buffer.from(' {"n":9007199254740993}\n'),r=evidenceReference('origin',sha256(b));assert.equal(validateEvidenceBytes(r,b),b);
 for(const [ref,raw]of [[{...r,path:'/tmp/x'},b],[{...r,kind:'url'},b],[r,Buffer.from(b.toString().trim())],[evidenceReference('params',sha256(Buffer.alloc(8193))),Buffer.alloc(8193)],[evidenceReference('origin',sha256(Buffer.from([255]))),Buffer.from([255])]])assert.throws(()=>validateEvidenceBytes(ref,raw));
 assert.throws(()=>evidenceReference('response','AA'.repeat(32)));assert.equal(EVIDENCE_CAPS.response,6291456);
 const record={format:'setl8-devnet-rpc-capture-v1',slot_id:'fixture',job_id:'fixture',operator:'solana_public_devnet',endpoint:'fixture-only',method:'getGenesisHash',params:[],params_sha256:sha256('[]'),response_sha256:sha256(b),received_unix_ns:'1',http_status:200,headers:{},error:null},bytes=Buffer.from(JSON.stringify(record)),ref={...record,capture_id:sha256(bytes),http_status:'200'};
 assert.equal(validateCaptureRecord(ref,bytes).slot_id,'fixture');assert.throws(()=>validateCaptureRecord({...ref,operator:'onfinality_public_devnet'},bytes));
});
test('original origin authentication awaits both DB-owned genesis responses and rejects substituted asynchronous bytes',async()=>{
 const response=Buffer.from(JSON.stringify({result:REFERENCE.genesis_hash})),sources=['solana_public_devnet','onfinality_public_devnet'].map(operator=>({genesis:{operator,capture_id:'aa'.repeat(32),method:'getGenesisHash',params_sha256:sha256('[]'),response_sha256:sha256(response),received_unix_ns:'1',http_status:'200'}})),bytes=Buffer.from(JSON.stringify({format:'setl8-devnet-genuine-origin-evidence-v1',purchase:{sources},account:'fixture',trader:'fixture',challenge_id:'1',size_micro:'2500000000'}));let calls=0;
 const facts=await originFactsFromBytes(bytes,sha256(bytes),async()=>{await Promise.resolve();calls++;return response;});assert.equal(facts.genesis_hash,REFERENCE.genesis_hash);assert.equal(calls,2);
 await assert.rejects(originFactsFromBytes(bytes,sha256(bytes),async()=>Buffer.from('{}')),/ORIGINAL_CAPTURE_HASH/);
});
test('archived DB response over 3MiB remains verbatim within 6MiB; live parser retains 3MiB cap',()=>{
 const b=Buffer.from(JSON.stringify({result:'x'.repeat(3*1024*1024)})),r=evidenceReference('response',sha256(b));assert.equal(validateEvidenceBytes(r,b),b);assert.throws(()=>parseRpcJson(b));assert.equal(parseRpcJson(b,{maxBytes:EVIDENCE_CAPS.response}).result.length,3*1024*1024);
});
test('verification-only reconstruction preserves exact packet with disposable memory key and rejects configured/wrong message identity',()=>{
 const {privateKey,publicKey}=generateKeyPairSync('ed25519'),pub=publicKey.export({type:'spki',format:'der'}).subarray(-32).toString('hex'),message=Buffer.from('disposable recovery primitive only');
 const request={message_base64:message.toString('base64')},signed={public_key:pub,signature:sign(null,message,privateKey).toString('hex'),message_hash:sha256(message)};
 const {packet}=reconstructVerifiedPacket(request,signed,pub);assert(packet.subarray(65).equals(message));assert.equal(packet.subarray(1,65).toString('hex'),signed.signature);
 assert.throws(()=>reconstructVerifiedPacket(request,signed,REFERENCE.evaluator_hex));assert.throws(()=>reconstructVerifiedPacket({...request,message_base64:Buffer.from('wrong').toString('base64')},signed,pub));
});
test('real read-only store recovery after restart returns UNKNOWN without mutating reservations, fences or audit',async()=>{
 const dir=mkdtempSync(fileURLToPath(new URL('./data/recovery-offline-',import.meta.url))),store=new JournalStore(dir,{create:true}),s=sample(),prepared=await fixtureBridge(store,s).prepare(s.input);store.close();
 const before=sha256(readFileSync(join(dir,'signer.sqlite'))),reopened=new JournalStore(dir,{readOnly:true}),audit=JSON.stringify(reopened.verify());
 assert.equal(recoverSignature(reopened,prepared.identity).status,'UNKNOWN');assert.equal(recoverSignature(reopened,'ab'.repeat(32)).message_sha256,null);assert.equal(JSON.stringify(reopened.verify()),audit);reopened.close();assert.equal(sha256(readFileSync(join(dir,'signer.sqlite'))),before);
});
test('lost recovery stdout and fresh recovery service preserve original identity and fixture packet without entering release or providers',async()=>{
 const identity='cd'.repeat(32),retained={version:'p30-devnet-journal-recover-signature-v1',identity,status:'signature_recovered',packet_base64:'OFFLINE DTO TOKEN ONLY',message_sha256:'ef'.repeat(32)},disk=JSON.stringify(retained);let opens=0;
 const options={openSignatureRecoveryService(){opens++;const record=JSON.parse(disk);return{recoverSignature:id=>id===record.identity?record:{status:'UNKNOWN',identity:id},close(){}};},openService(){throw Error('release forbidden');},openRecoveryService(){throw Error('providers forbidden');},writeLine:async()=>{throw Error('lost stdout');}};
 const failed=await runCliCommand('recover-signature',{identity},options);assert.equal(failed.response.automatic_resign,false);
 const result=await runCliCommand('recover-signature',{identity},{...options,writeLine:async()=>{}});assert.deepEqual(result.response,retained);assert.equal(opens,2);
 const wrong=await runCliCommand('recover-signature',{identity:'aa'.repeat(32)},{...options,writeLine:async()=>{}});assert.equal(wrong.response.status,'UNKNOWN');assert(!wrong.response.packet_base64);
 const extra=await runCliCommand('recover-signature',{identity,path:'/tmp/x'},{...options,writeLine:async()=>{}});assert.equal(extra.exit_code,2);
});
test.after(()=>writeFileSync(new URL('./evidence/recovery-evidence-fixtures.json',import.meta.url),JSON.stringify({groups:6,actual_backend_commands:0,actual_provider_calls:0,operational_key_reads:0,configured_evaluator_signatures:0,disposable_memory_signature_primitive:true,positive_cli_packet:'explicit mock DTO; not configured signature',real_store_checks:'read-only UNKNOWN and wrong identity',chain_submission:0},null,2)+'\n'));

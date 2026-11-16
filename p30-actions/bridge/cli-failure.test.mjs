import assert from 'node:assert/strict';
import test from 'node:test';
import {writeFileSync}from'node:fs';
import{runCliCommand}from'./cli-runner.mjs';
import{sample}from'./fixture-adapters.mjs';
import{validateEnvelope}from'./policy.mjs';
const records=new Map(),observed=[];
const releaseRequest=prepare=>({prepare,grant_sha256:'ab'.repeat(32),expires_at_ms:1});
const noGrant=()=>({pending:['CONCRETE_HUMAN_AUTHORITY_APPROVAL_REQUIRED']});
test('both exact readiness commands remain absent by default and preserve the prepared identity',async()=>{
 const {input,work}=sample(),stage=work.stage,lines=[],writeLine=async line=>lines.push(JSON.parse(line));
 const lookup={run_id:work.run_id,account:work.account,trader:work.account_binding.trader,stage,work_id:work.work_id,wallet_intent_sha256:work.wallet_intent_sha256,semantic_sha256:'ab'.repeat(32),run_deadline_ms:work.run_expires_at_ms};
 const before=await runCliCommand('stage-grant-readiness',lookup,{writeLine});
 const after=await runCliCommand('grant-readiness',input,{writeLine});
 assert.equal(before.response.status,'absent');
 assert.equal(after.response.status,'absent');
 assert.equal(after.response.identity,validateEnvelope(input).identity);
 assert.equal(after.response.message_sha256,input.sign_request.message_sha256);
 assert(lines.every(x=>x.grant_sha256===null&&x.expires_at_ms===null));
});
test('known pre-grant denial is not performed and never opens a service or crosses release',async()=>{
 let opened=0;const lines=[],s=sample();
 const result=await runCliCommand('release',releaseRequest(s.input),{getReadiness:noGrant,openService(){opened++;throw Error('must not open');},writeLine:async x=>lines.push(x)});
 assert.equal(opened,0);assert.equal(result.response.submission,'not_performed');assert.equal(result.response.authority_release,'not_started');assert.equal(result.response.signature,null);
 observed.push({case:'pre-grant',result:result.response});
});
test('post-release exception reports unknown with original identity and leaves stored packet authoritative',async()=>{
 const s=sample(),identity=validateEnvelope(s.input).identity,lines=[];let releases=0;
 const result=await runCliCommand('release',releaseRequest(s.input),{getReadiness:()=>({pending:[]}),openService:()=>({release:{async release(){releases++;records.set(identity,{state:'SIGNED_FIXTURE',packet:'EXACT OFFLINE PACKET',message:s.input.sign_request.message_base64});throw Error('injected after durable fixture commit');}},close(){}}),writeLine:async x=>lines.push(x)});
 assert.equal(result.response.status,'reconciliation_required');assert.equal(result.response.identity,identity);assert.equal(result.response.signature_status,'unknown');assert.equal(result.response.submission,'unknown');assert.equal(result.response.automatic_resign,false);assert(!Object.hasOwn(result.response,'signature'));
 assert.equal(records.get(identity).message,s.input.sign_request.message_base64);assert.equal(releases,1);
 observed.push({case:'post-release-exception',result:result.response});
});
test('result writer failure after release falls back to unknown recovery metadata, never claiming no signature',async()=>{
 const s=sample();s.input.sign_request.attempt_id='2';const identity=validateEnvelope(s.input).identity,errors=[];let releases=0;
 const result=await runCliCommand('release',releaseRequest(s.input),{getReadiness:()=>({pending:[]}),openService:()=>({release:{async release(){releases++;records.set(identity,{state:'SIGNED_FIXTURE',packet:'SECOND EXACT OFFLINE PACKET'});return{status:'signature_stored',signature:'DISPOSABLE TEST TOKEN NOT A REAL SIGNATURE',submission:'not_performed'};}},close(){}}),writeLine:async()=>{throw Error('injected EPIPE');},writeError:async x=>errors.push(JSON.parse(x))});
 assert.equal(result.response.identity,identity);assert.equal(result.response.reasons[0],'RESULT_DELIVERY_UNCERTAIN');assert.equal(result.response.submission,'unknown');assert.equal(errors.length,1);assert.equal(errors[0].signature_status,'unknown');assert.equal(records.get(identity).packet,'SECOND EXACT OFFLINE PACKET');assert.equal(releases,1);
 observed.push({case:'post-release-output-error',result:result.response});
});
test('reconciliation/output failure remains unknown and exact receipt recovery never re-signs',async()=>{
 const identity='ab'.repeat(32),lines=[];
 const service={reconcile:{async reconcile(id){records.set(id,{state:'FINALIZED_FIXTURE',packet:'ORIGINAL PACKET PRESERVED'});return{state:'FINALIZED',submission:'unknown'};}},close(){}};
 const failed=await runCliCommand('reconcile',{identity},{openRecoveryService:()=>service,writeLine:async()=>{throw Error('output failed');},writeError:async x=>lines.push(x)});
 assert.equal(failed.response.identity,identity);assert.equal(failed.response.status,'reconciliation_required');assert.equal(failed.response.submission,'unknown');
 const exact=await runCliCommand('reconcile',{identity},{openRecoveryService:()=>service,writeLine:async x=>lines.push(x)});
 assert.equal(exact.response.state,'FINALIZED');assert.equal(records.get(identity).packet,'ORIGINAL PACKET PRESERVED');
 observed.push({case:'reconcile-output-error',result:failed.response});
});
test.after(()=>writeFileSync(new URL('./evidence/cli-failure-fixtures.json',import.meta.url),JSON.stringify({fixture_services_only:true,actual_key_reads:0,actual_signatures:0,actual_rpc:0,submission:0,observed},null,2)+'\n',{mode:0o600}));

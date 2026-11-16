import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, readSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { digestObject, exactFields, fixedHex, parseJson, requireThat, sha256, SignerError } from '../../src/core.mjs';
import { REFERENCE } from '../preflight.mjs';
import { PROFILE_HASH,validateEnvelope } from './policy.mjs';
import { PROFILE } from './policy.mjs';
import { verifySemanticGrant,verifyCloseGrantPredecessor } from './semantic.mjs';

const PINS=JSON.parse(readFileSync(new URL('./reviewed-adapters.json',import.meta.url)));
const AUTHORITY=fileURLToPath(new URL('./authority/',import.meta.url)).replace(/\/$/,'');
const PLANS={Market:'authority-market-plan',Close:'authority-close-plan'};
export function hasStageAuthority(stage){
 return Object.hasOwn(PLANS,stage)&&typeof PINS.human_approval_public_key_hex==='string'&&typeof PINS.custody_config_sha256==='string';
}
const KEY_ALIAS='p30-devnet-throwaway-evaluator';
// Pure primitive used by memory-only cryptographic fixtures. Production invokes
// it only with the fixed configured evaluator after the pinned authority gate.
export function signExactSeed(secret64,message,expectedPublicHex) {
  requireThat(Buffer.isBuffer(secret64)&&secret64.length===64,'KEY_FORMAT');
  fixedHex(expectedPublicHex,32);
  requireThat(secret64.subarray(32).toString('hex')===expectedPublicHex,'KEY_PUBLIC_MISMATCH');
  const der=Buffer.concat([Buffer.from('302e020100300506032b657004220420','hex'),secret64.subarray(0,32)]);
  try {
    const key=createPrivateKey({key:der,type:'pkcs8',format:'der'});
    const publicKey=createPublicKey(key);
    requireThat(publicKey.export({type:'spki',format:'der'}).subarray(-32).toString('hex')===expectedPublicHex,'KEY_PUBLIC_MISMATCH');
    const signature=sign(null,message,key);
    requireThat(signature.length===64&&verify(null,message,publicKey,signature),'LOCAL_SIGNATURE_VERIFICATION');
    return signature.toString('hex');
  } finally {der.fill(0);}
}
function readPinnedKey() {
  const configBytes=readAuthorityFile('custody.json',4096);
  requireThat(sha256(configBytes)===PINS.custody_config_sha256,'CUSTODY_CONFIG_PIN_MISMATCH');
  const config=parseJson(configBytes);exactFields(config,['version','key_file']);
  requireThat(config.version==='p30-fixed-evaluator-custody-v1','CUSTODY_CONFIG_VERSION');
  const path=config.key_file;
  requireThat(typeof path==='string'&&isAbsolute(path)&&resolve(path)===path&&realpathSync(dirname(path))===dirname(path),'REVIEWED_FIXED_KEY_PATH_REQUIRED');
  // Never called until exact authority-plan pin, request, context and current
  // fence checks have passed, and RELEASE_STARTED is durably committed.
  const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW);
  let raw,secret;
  try {
    const info=fstatSync(fd);
    requireThat(info.isFile()&&info.nlink===1&&info.uid===process.getuid()&&(info.mode&0o077)===0&&info.size<=4096,'KEY_FILE_POLICY');
    raw=readFileSync(fd);
    const a=JSON.parse(raw.toString('utf8'));
    requireThat(Array.isArray(a)&&a.length===64&&a.every(n=>Number.isInteger(n)&&n>=0&&n<=255),'KEY_FORMAT');
    secret=Buffer.from(a);a.fill(0);return secret;
  } finally {closeSync(fd);raw?.fill(0);}
}
function readAuthorityFile(name,cap){
  const directory=lstatSync(AUTHORITY);
  requireThat(directory.isDirectory()&&directory.uid===process.getuid()&&(directory.mode&0o077)===0&&realpathSync(AUTHORITY)===AUTHORITY,'AUTHORITY_DIRECTORY_POLICY');
  const fd=openSync(resolve(AUTHORITY,name),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{
   const info=fstatSync(fd);
   requireThat(info.isFile()&&info.nlink===1&&info.uid===process.getuid()&&(info.mode&0o077)===0&&info.size<=cap,'AUTHORITY_FILE_POLICY');
   const bytes=Buffer.alloc(cap+1),size=readSync(fd,bytes,0,bytes.length,0);
   requireThat(size===info.size&&size<=cap,'AUTHORITY_FILE_BOUND');
   return bytes.subarray(0,size);
  }finally{closeSync(fd);}
}
export function verifyHumanApproval(bytes,signatureBytes,publicKeyHex){
  fixedHex(publicKeyHex,32);
  const signature=signatureBytes.toString('latin1');
  requireThat(signature.length===129&&/^[0-9a-f]{128}\n$/.test(signature),'AUTHORITY_APPROVAL_ENCODING');
  const digest=sha256(bytes);
  const message=Buffer.concat([Buffer.from('setl8-p30-stage-grant-approval-v1\0'),Buffer.from(digest,'hex')]);
  const key=createPublicKey({key:Buffer.from('302a300506032b6570032100'+publicKeyHex,'hex'),type:'spki',format:'der'});
  requireThat(verify(null,message,key,Buffer.from(signature.slice(0,128),'hex')),'AUTHORITY_APPROVAL_INVALID');
  return digest;
}
function readPinnedPlan(stage){
  const name=PLANS[stage],bytes=readAuthorityFile(name+'.json',16384);
  const digest=verifyHumanApproval(bytes,readAuthorityFile(name+'.sig',129),PINS.human_approval_public_key_hex);
  const plan=parseJson(bytes);
  requireThat(plan.key_alias===KEY_ALIAS&&plan.evaluator_hex===REFERENCE.evaluator_hex&&plan.candidate_sha256===PINS.candidate_sha256&&plan.reference_sha256===PROFILE.reference_sha256,'AUTHORITY_PLAN_SCOPE');
  fixedHex(plan.approval_evidence_sha256,32);
  return {plan,digest};
}
function checkedPredecessor(stage,plan,store){
  if(stage!=='Close')return;
  const market=readPinnedPlan('Market');
  verifyCloseGrantPredecessor(plan,market.plan,market.digest,store?.finalizedMarketAuthority());
}
export function approvedPlan(prepared,now,store) {
  const stage=prepared.work.stage;
  requireThat(hasStageAuthority(stage),'CONCRETE_HUMAN_AUTHORITY_APPROVAL_REQUIRED');
  const {plan,digest}=readPinnedPlan(stage);
  requireThat(plan.candidate_sha256===prepared.context.binding.candidate_sha256,'AUTHORITY_PLAN_SCOPE');
  verifySemanticGrant(plan,prepared,now,PINS.candidate_sha256);
  checkedPredecessor(stage,plan,store);
  return {digest,expires_at_ms:plan.expires_at_ms};
}
export function precompileGrant(input,now,store){
  requireThat(hasStageAuthority(input.stage),'CONCRETE_HUMAN_AUTHORITY_APPROVAL_REQUIRED');
  const {plan,digest}=readPinnedPlan(input.stage);
  requireThat(Number.isSafeInteger(plan.expires_at_ms)&&plan.expires_at_ms<=plan.run_deadline_ms,'SEMANTIC_GRANT_ACCOUNT_OR_DEADLINE');
  requireThat(now<plan.expires_at_ms,'SEMANTIC_GRANT_EXPIRED');
  requireThat(plan.version==='p30-stage-journal-semantic-grant-v1'&&plan.policy_sha256===PROFILE_HASH&&['run_id','account','trader','run_deadline_ms'].every(key=>plan[key]===input[key])&&['stage','work_id','wallet_intent_sha256','semantic_sha256'].every(key=>plan.job?.[key]===input[key]),'SEMANTIC_GRANT_JOB_MISMATCH');
  checkedPredecessor(input.stage,plan,store);
  return {digest,expires_at_ms:plan.expires_at_ms};
}
export function createReleaseService({bridge,store,clock=Date.now}) {
  return Object.freeze({
    async release(input,grantReference) {
      if(bridge.evidence_mode!=='reviewed-adapters')return {status:'blocked',reasons:['FIXTURE_AUTHORITY_FORBIDDEN'],signature:null,submission:'not_performed'};
      if(!hasStageAuthority(input?.stage))return {status:'blocked',reasons:['CONCRETE_HUMAN_AUTHORITY_APPROVAL_REQUIRED'],signature:null,submission:'not_performed'};
      let enteredRelease=false,retainedIdentity=null,retainedMessage=null;
      try {
        const requested=validateEnvelope(input);retainedIdentity=requested.identity;retainedMessage=requested.messageHash;
        return await bridge.withCurrent(input,prepared=>{
          retainedIdentity=prepared.validated.identity;retainedMessage=prepared.validated.messageHash;
          // This callback is intentionally synchronous. Backend revalidation has
          // just finished; no network await occurs between it and key use.
          const now=clock(),grant=approvedPlan(prepared,now,store);
          requireThat(grant.digest===grantReference?.grant_sha256&&grant.expires_at_ms===grantReference?.expires_at_ms,'AUTHORITY_GRANT_REFERENCE_MISMATCH');
          requireThat(now<prepared.work.lease_expires_at_ms&&now<prepared.work.run_expires_at_ms,'RUN_OR_LEASE_EXPIRED');
          const result=store.reserve(prepared);
          if(result.reservation_state==='SIGNED')return {status:'signature_recovered',signature:store.signature(prepared.validated.identity),submission:'not_performed'};
          requireThat(result.reservation_state==='RESERVED','UNKNOWN_OUTCOME_RECONCILIATION_REQUIRED');
          enteredRelease=true;
          store.startRelease({...prepared,now},grant.digest);
          let secret;
          try {
            const deadline=Math.min(prepared.work.lease_expires_at_ms,prepared.work.context_expires_at_ms,prepared.work.run_expires_at_ms,grant.expires_at_ms);
            requireThat(clock()<deadline,'RUN_OR_LEASE_EXPIRED');
            secret=readPinnedKey();
            requireThat(clock()<deadline,'RUN_OR_LEASE_EXPIRED');
            const signature=signExactSeed(secret,prepared.validated.message,REFERENCE.evaluator_hex);
            const value={public_key:REFERENCE.evaluator_hex,signature,message_hash:prepared.validated.messageHash,context_hash:result.record.decision.context_sha256};
            store.commitSignature(prepared.validated.identity,value);
            return {status:'signature_stored',signature:value,submission:'not_performed'};
          } catch(error) {
            // Any failure after the durable start may have produced a signature.
            // Preserve the slot and budget; never automatically sign again.
            try{store.markUnknown(prepared.validated.identity,digestObject({reason:'release-interrupted',identity:prepared.validated.identity}));}catch{}
            throw error;
          } finally {secret?.fill(0);}
        });
      }catch(error){let prior=null;try{if(retainedIdentity)prior=store.state(retainedIdentity);}catch{if(retainedIdentity)enteredRelease=true;}return enteredRelease||['RELEASE_STARTED','SIGNED','UNKNOWN','FINALIZED'].includes(prior)?{status:'reconciliation_required',identity:retainedIdentity,message_sha256:retainedMessage,reasons:[error instanceof SignerError?error.code:'AUTHORITY_RELEASE_UNCERTAIN'],signature_status:'unknown',authority_release:'unknown',submission:'unknown',automatic_resign:false}:{status:'blocked',reasons:[error instanceof SignerError?error.code:'AUTHORITY_RELEASE_FAILED'],signature:null,authority_release:'not_started',submission:'not_performed'};}
    }
  });
}

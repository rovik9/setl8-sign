import { createPublicKey, verify } from 'node:crypto';
import { canonical, decimal, exactFields, fixedHex, requireThat, sha256 } from '../../src/core.mjs';
import { REFERENCE } from '../preflight.mjs';
import { PROFILE, validateEnvelope } from './policy.mjs';
import { DEV6_SHA,DEV6_SOURCE_SHA,DEV6_DESCRIPTOR_SHA,DEV6_REVIEW_SHA } from './dev6.mjs';

export const BACKEND_WIRE_SHA256='48b64b3918b008475cf30fdd26c422bfb555ac0b204d8e2465203535e6d09304';
export const CHAIN_EVIDENCE_WIRE_SHA256='aa55f119d449306a33c45ef0afc90d0ff99afd1f2973b8c0d732935f038bee6e';
const FIELDS=['format','run_id','stage','run_created_unix_ns','run_expires_unix_ns','backend_instance','account','account_address','trader','work_id','attempt_id','holder','lease_epoch','fence_id','lease_valid_until_unix_ns','context_expires_unix_ns','message_hex','message_sha256','canonical_batch_hex','canonical_batch_sha256','start_seq','start_journal_hash','end_seq','end_journal_hash','work_payload_sha256','work_evidence_id','work_evidence_sha256','runtime_fingerprint','wallet_signing_message_hex','wallet_signature_hex','wallet_intent_sha256','ordered_input_json_utf8_hex','ordered_input_sha256','verifier_evidence_sha256','canonical_state_json_utf8_hex','canonical_state_sha256','account_state_bytes_hex','account_state_sha256','compute_units','provenance','source_proof_refs','genuine_origin_evidence','genuine_origin_ref','configuration_sha256','source_policy_sha256','prepared_compile_context','chain_profile','action','publication_state','origin_sha256','source_profile_sha256','database_marker_sha256'];
export function bytes(value,max=65536) {
  requireThat(typeof value==='string'&&value.length>0&&value.length<=max*2&&/^(?:[0-9a-f]{2})+$/.test(value),'RAW_HEX_BYTES');
  return Buffer.from(value,'hex');
}
export function nsToMs(value) {
  const ns=decimal(value),ms=ns/1000000n;
  requireThat(ms<=BigInt(Number.MAX_SAFE_INTEGER),'TIME_RANGE');
  return Number(ms);
}
export function decodeBase58(value) {
  const alphabet='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  requireThat(typeof value==='string'&&value.length>=32&&value.length<=44,'BASE58_KEY');
  let n=0n;for(const c of value){const i=alphabet.indexOf(c);requireThat(i>=0,'BASE58_KEY');n=n*58n+BigInt(i);}
  let s=n===0n?'':n.toString(16);if(s.length%2)s='0'+s;
  const result=Buffer.concat([Buffer.alloc(value.match(/^1*/)[0].length),Buffer.from(s,'hex')]);
  requireThat(result.length===32,'BASE58_KEY');return result;
}
export function backendReference(input) {
  validateEnvelope(input);const r=input.sign_request;
  return {format:'setl8-devnet-signing-work-ref-v1',run_id:input.run_id,stage:input.stage,account:r.account,work_id:r.work_id,attempt_id:r.attempt_id,holder:r.holder,lease_epoch:r.lease_epoch,message_sha256:r.message_sha256,work_evidence_id:input.trusted_work_id,work_evidence_sha256:input.work_evidence_sha256};
}
export function fenceDigest(ref) {
  const le64=n=>{const b=Buffer.alloc(8);b.writeBigUInt64LE(decimal(n));return b;};
  const holder=Buffer.from(ref.holder,'utf8'),length=Buffer.alloc(4);length.writeUInt32LE(holder.length);
  return sha256(Buffer.concat([Buffer.from('setl8-devnet-fence-v1\0','utf8'),Buffer.from(ref.account,'hex'),le64(ref.work_id),le64(ref.attempt_id),le64(ref.lease_epoch),length,holder,Buffer.from(ref.message_sha256,'hex')]));
}
function rehash(raw,expected) {fixedHex(expected,32);requireThat(sha256(raw)===expected,'BACKEND_RAW_HASH_MISMATCH');}
function jsonUtf8(raw) {try {new TextDecoder('utf8',{fatal:true}).decode(raw);JSON.parse(raw.toString('utf8'));}catch{requireThat(false,'BACKEND_ORIGINAL_UTF8_JSON');}}
export function mapBackendWork(input,out,originArtifact) {
  validateEnvelope(input);
  requireThat(Buffer.byteLength(canonical(out))<=65536,'BACKEND_BODY_BOUND');
  exactFields(out,FIELDS);
  const ref=backendReference(input),request=input.sign_request;
  requireThat(out.format==='setl8-devnet-signing-work-v1'&&out.action==='post_journal'&&out.publication_state==='prepared','BACKEND_WORK_STATE');
  for(const key of ['run_id','stage','account','work_id','attempt_id','holder','lease_epoch','message_sha256','work_evidence_id','work_evidence_sha256'])requireThat(out[key]===ref[key],'BACKEND_REFERENCE_MISMATCH');
  requireThat(out.backend_instance===request.backend_instance&&decodeBase58(out.account_address).toString('hex')===out.account,'BACKEND_ACCOUNT_IDENTITY');
  requireThat(Buffer.isBuffer(originArtifact)&&originArtifact.length>0&&originArtifact.length<=65536,'ORIGINAL_ORIGIN_ARTIFACT_REQUIRED');
  const message=bytes(out.message_hex,1232),batch=bytes(out.canonical_batch_hex,1232),account=bytes(out.account_state_bytes_hex),origin=originArtifact;
  rehash(message,out.message_sha256);rehash(batch,out.canonical_batch_sha256);rehash(account,out.account_state_sha256);rehash(origin,out.origin_sha256);
  requireThat(out.origin_sha256===out.genuine_origin_ref&&out.database_marker_sha256===sha256(Buffer.from('setl8-localhost3000-v1','utf8')),'ORIGIN_OR_DATABASE_MARKER_MISMATCH');
  fixedHex(out.source_profile_sha256,32);
  requireThat(message.toString('base64')===request.message_base64&&out.fence_id===fenceDigest(ref),'BACKEND_MESSAGE_OR_FENCE');
  const wallet=bytes(out.wallet_signing_message_hex,93),signature=bytes(out.wallet_signature_hex,64);
  requireThat(wallet.length===93&&signature.length===64,'WALLET_SIGNING_PACKET');
  rehash(Buffer.concat([wallet,signature]),out.wallet_intent_sha256);
  const publicKey=createPublicKey({key:Buffer.concat([Buffer.from('302a300506032b6570032100','hex'),decodeBase58(out.trader)]),format:'der',type:'spki'});
  requireThat(verify(null,wallet,publicKey,signature),'WALLET_SIGNATURE_INVALID');
  for(const [rawField,hashField]of [['ordered_input_json_utf8_hex','ordered_input_sha256'],['canonical_state_json_utf8_hex','canonical_state_sha256']]){const raw=bytes(out[rawField]);rehash(raw,out[hashField]);jsonUtf8(raw);}
  requireThat(out.runtime_fingerprint===PROFILE.runtime_fingerprint,'RUNTIME_PIN_BYTES_MISMATCH');
  for(const key of ['work_payload_sha256','work_evidence_sha256','verifier_evidence_sha256','genuine_origin_ref','configuration_sha256','source_policy_sha256'])fixedHex(out[key],32);
  exactFields(out.provenance,['source_id','operator','evidence_sha256','observed_unix_ns']);
  requireThat(out.provenance.operator==='backend'&&out.provenance.evidence_sha256===out.work_evidence_sha256,'BACKEND_EVIDENCE_PROVENANCE');
  exactFields(out.chain_profile,['genesis_hash','lev_program','vault_program','configured_evaluator','sdk_profile','sdk_artifact_sha256','approved_npm_artifact_sha256','descriptor_sha256','review_sha256']);
  requireThat(out.chain_profile.genesis_hash===REFERENCE.genesis_hash&&out.chain_profile.lev_program===REFERENCE.lev.id&&out.chain_profile.vault_program===REFERENCE.vault.id&&out.chain_profile.configured_evaluator===REFERENCE.evaluator_public_key,'BACKEND_FIXED_CHAIN_PROFILE');
  requireThat(out.chain_profile.sdk_profile==='p30-devnet-actions-2026-11-02-v1'&&out.chain_profile.sdk_artifact_sha256===DEV6_SOURCE_SHA&&out.chain_profile.approved_npm_artifact_sha256===DEV6_SHA&&out.chain_profile.descriptor_sha256===DEV6_DESCRIPTOR_SHA&&out.chain_profile.review_sha256===DEV6_REVIEW_SHA,'BACKEND_REVIEWED_SDK_COHORT');
  const compute=decimal(out.compute_units,BigInt(PROFILE.max_compute_units),1n);
return {version:'p30-trusted-prepared-work-v1',trusted_work_id:out.work_evidence_id,run_id:out.run_id,run_created_at_ms:nsToMs(out.run_created_unix_ns),run_expires_at_ms:nsToMs(out.run_expires_unix_ns),stage:out.stage,backend_instance:out.backend_instance,account:out.account,origin_sha256:out.origin_sha256,account_state_sha256:out.account_state_sha256,work_id:out.work_id,attempt_id:out.attempt_id,holder:out.holder,lease_epoch:out.lease_epoch,lease_expires_at_ms:nsToMs(out.lease_valid_until_unix_ns),context_expires_at_ms:nsToMs(out.context_expires_unix_ns),source_time_ns:{run_created:out.run_created_unix_ns,run_expires:out.run_expires_unix_ns,lease_expires:out.lease_valid_until_unix_ns,context_expires:out.context_expires_unix_ns,observed:out.provenance.observed_unix_ns},fence_id:out.fence_id,runtime_fingerprint:out.runtime_fingerprint,wallet_intent_sha256:out.wallet_intent_sha256,verifier_evidence_sha256:out.verifier_evidence_sha256,canonical_state_sha256:out.canonical_state_sha256,journal:{raw_batch_hex:out.canonical_batch_hex,start:{sequence:out.start_seq,hash:out.start_journal_hash},end:{sequence:out.end_seq,hash:out.end_journal_hash}},compute_units:Number(compute),provenance:{source_id:out.provenance.source_id,operator:'backend',evidence_sha256:out.provenance.evidence_sha256,observed_at_ms:nsToMs(out.provenance.observed_unix_ns)}};
}
export function stableBackendBody(out) {
  const value=JSON.parse(canonical(out));delete value.lease_valid_until_unix_ns;delete value.provenance.observed_unix_ns;return canonical(value);
}

import{fixedHex,requireThat,sha256}from'../../src/core.mjs';
import{verifySignature}from'../../src/store.mjs';
import{REFERENCE}from'../preflight.mjs';
export function reconstructVerifiedPacket(request,signed,publicKey){
 fixedHex(publicKey,32);requireThat(signed.public_key===publicKey&&verifySignature(request,signed),'RECOVERY_SIGNATURE_INTEGRITY');
 const message=Buffer.from(request.message_base64,'base64');requireThat(sha256(message)===signed.message_hash,'RECOVERY_MESSAGE_INTEGRITY');
 const packet=Buffer.concat([Buffer.from([1]),Buffer.from(signed.signature,'hex'),message]);requireThat(packet.length<=1232,'RECOVERY_PACKET_BOUND');return {message,packet};
}
// Verification only: no clock, source, provider, grant, key or ledger mutation.
export function recoverSignature(store,identity){
 fixedHex(identity,32);store.verify();
 const revision=store.revision(identity),state=store.state(identity);
 const unknown={version:'p30-devnet-journal-recover-signature-v1',status:'UNKNOWN',identity,message_sha256:revision?.value.message_sha256??null,signature_status:'unknown',submission:'unknown',automatic_resign:false,acquisition:'not_performed',authority_release:'not_started',ledger_mutated:false};
 if(!revision)return unknown;
 const record=store.base.get(identity),signed=store.signature(identity,false);
 if(!signed)return unknown;
 requireThat(['SIGNED','FINALIZED'].includes(state)&&signed.public_key===REFERENCE.evaluator_hex&&signed.message_hash===record.decision.message_sha256&&signed.message_hash===revision.value.message_sha256&&verifySignature(record.request,signed),'RECOVERY_SIGNATURE_INTEGRITY');
 const {message,packet}=reconstructVerifiedPacket(record.request,signed,REFERENCE.evaluator_hex);
 return {...unknown,status:'signature_recovered',signature_status:'stored',message_sha256:signed.message_hash,signature:signed,message_base64:message.toString('base64'),packet_base64:packet.toString('base64'),packet_sha256:sha256(packet),reservation_state:state};
}

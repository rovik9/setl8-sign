import{exactFields,fixedHex,requireThat,SignerError}from'../../src/core.mjs';
import{validateEnvelope}from'./policy.mjs';
import{grantReadiness,readiness,openConfiguredBridge,openConfiguredRecovery,openConfiguredSignatureRecovery}from'./configured.mjs';
export async function runCliCommand(command,input,{getReadiness=readiness,openService=openConfiguredBridge,openRecoveryService=openConfiguredRecovery,openSignatureRecoveryService=openConfiguredSignatureRecovery,writeLine,writeError=async()=>{},afterResult=async()=>{}}={}){
 let phase='preflight',identity=null,message_sha256=null,service=null,writing=false,grantReference;
 try{
  if(command==='status'){const result=getReadiness();writing=true;await writeLine(JSON.stringify(result)+'\n');return {exit_code:0,response:result};}
  if(command==='stage-grant-readiness'||command==='grant-readiness'){
   const response=await grantReadiness(input,{prepared:command==='grant-readiness'});
   writing=true;await writeLine(JSON.stringify(response)+'\n');return {exit_code:0,response};
  }
  if(command==='recover-signature'){exactFields(input,['identity']);identity=fixedHex(input.identity,32);phase='recovery_requested';service=openSignatureRecoveryService();const response=await service.recoverSignature(identity);await afterResult(response);writing=true;await writeLine(JSON.stringify(response)+'\n');return {exit_code:0,response};}
  if(command==='reconcile'){exactFields(input,['identity']);identity=fixedHex(input.identity,32);phase='reconciliation_requested';service=openRecoveryService(identity);}
  else{
   if(command==='release'){
    exactFields(input,['prepare','grant_sha256','expires_at_ms']);
    fixedHex(input.grant_sha256,32);
    requireThat(Number.isSafeInteger(input.expires_at_ms)&&input.expires_at_ms>0,'AUTHORITY_GRANT_REFERENCE_DEADLINE');
    grantReference={grant_sha256:input.grant_sha256,expires_at_ms:input.expires_at_ms};
    input=input.prepare;
   }
   const validated=validateEnvelope(input);identity=validated.identity;message_sha256=validated.messageHash;
   if(command==='release'&&getReadiness(input.stage).pending.includes('CONCRETE_HUMAN_AUTHORITY_APPROVAL_REQUIRED'))throw new SignerError('CONCRETE_HUMAN_AUTHORITY_APPROVAL_REQUIRED');
   service=openService(input);
  }
  let result;
  if(command==='prepare')result=await service.bridge.prepare(input);
  else if(command==='release'){phase='release_entered';result=await service.release.release(input,grantReference);}
  else if(command==='reconcile'){phase='reconciliation_entered';result=await service.reconcile.reconcile(identity);}
  else throw new SignerError('FIXED_COMMAND_REQUIRED');
  await afterResult(result);
  const response={version:command==='release'?'p30-devnet-journal-release-v1':command==='reconcile'?'p30-devnet-journal-reconcile-v1':result.version,...result};
  writing=true;await writeLine(JSON.stringify(response)+'\n');return {exit_code:0,response};
 }catch(error){
  const uncertain=phase!=='preflight',response=uncertain
   ?{version:'p30-devnet-bridge-error-v1',status:'reconciliation_required',identity,message_sha256,authority_release:'unknown',signature_status:'unknown',submission:'unknown',automatic_resign:false,reasons:[writing?'RESULT_DELIVERY_UNCERTAIN':error instanceof SignerError?error.code:'RELEASE_OR_RECONCILIATION_UNCERTAIN']}
   :{version:'p30-devnet-bridge-error-v1',status:'blocked',identity,message_sha256,authority_release:'not_started',signature:null,submission:'not_performed',reasons:[error instanceof SignerError?error.code:'FIXED_BRIDGE_UNAVAILABLE']};
  if(writing){try{await writeError(JSON.stringify(response)+'\n');}catch{}}
  else{try{await writeLine(JSON.stringify(response)+'\n');}catch{try{await writeError(JSON.stringify(response)+'\n');}catch{}}}
  return {exit_code:2,response};
 }finally{try{service?.close();}catch{}}
}

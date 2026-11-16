import{existsSync,lstatSync,mkdirSync,readFileSync}from'node:fs';
import{fileURLToPath}from'node:url';
import{exactFields,fixedHex,requireThat,SignerError}from'../../src/core.mjs';
import{REFERENCE}from'../preflight.mjs';
import{JournalStore}from'./store.mjs';
import{createJournalBridge}from'./bridge.mjs';
import{approvedPlan,createReleaseService,hasStageAuthority,precompileGrant}from'./custody.mjs';
import{createReceiptReconciler,recordedFinality}from'./reconcile.mjs';
import{createFixedLocalWorkSource,authenticateOriginalOrigin}from'./backend-source.mjs';
import{createDev6Decoder}from'./dev6-decoder.mjs';
import{createDev6StateReaders}from'./dev6-state.mjs';
import{compileSourceContext}from'./chain-evidence.mjs';
import{approvedReadPlan,createFixedRpcObserver}from'./rpc-observer.mjs';
import{createFixedReceiptObserver}from'./receipt-observer.mjs';
import{validateEnvelope}from'./policy.mjs';
import{recoverSignature}from'./recover-signature.mjs';
const PINS=JSON.parse(readFileSync(new URL('./reviewed-adapters.json',import.meta.url)));
const parent=fileURLToPath(new URL('./data/',import.meta.url));
export const FIXED_STORE=fileURLToPath(new URL('./data/devnet-rehearsal/',import.meta.url)).replace(/\/$/,'');
export function readiness(stage){
 const pending=[];
 if(typeof PINS.backend_profile_sha256!=='string'||typeof PINS.backend_executable_sha256!=='string')pending.push('ORIGIN_BACKEND_SOURCE_REVIEW_REQUIRED');
 if(typeof PINS.solana_rpc_url!=='string'||typeof PINS.onfinality_rpc_url!=='string')pending.push('FIXED_RPC_SOURCE_REVIEW_REQUIRED');
 if(typeof PINS.observation_plan_sha256!=='string')pending.push('READ_ONLY_ACQUISITION_GO_REQUIRED');
 if(!(stage?hasStageAuthority(stage):hasStageAuthority('Market')&&hasStageAuthority('Close')))pending.push('CONCRETE_HUMAN_AUTHORITY_APPROVAL_REQUIRED');
 return {version:'p30-devnet-bridge-readiness-v1',scope:'devnet-rehearsal',candidate_sha256:PINS.candidate_sha256,authority:'none',pending,official_store_exists:existsSync(FIXED_STORE),operational_main_service:'unavailable',submission:'not_implemented'};
}
export async function grantReadiness(input,{prepared=false}={}){
 const stage=input?.stage;
 const response={version:'p30-stage-grant-readiness-v1',status:'mismatch',stage:stage==='Market'||stage==='Close'?stage:null,grant_sha256:null,expires_at_ms:null,reasons:[]};
 let store;
 try{
  if(prepared){
   const request=validateEnvelope(input);
   Object.assign(response,{identity:request.identity,message_sha256:request.messageHash});
  }else{
   exactFields(input,['run_id','account','trader','stage','work_id','wallet_intent_sha256','semantic_sha256','run_deadline_ms']);
   for(const field of ['run_id','account','wallet_intent_sha256','semantic_sha256'])fixedHex(input[field],32);
   requireThat(response.stage&&typeof input.trader==='string'&&input.trader.length<=44&&typeof input.work_id==='string'&&/^[1-9][0-9]{0,19}$/.test(input.work_id)&&Number.isSafeInteger(input.run_deadline_ms),'GRANT_LOOKUP_SCOPE');
  }
  requireThat(hasStageAuthority(stage),'CONCRETE_HUMAN_AUTHORITY_APPROVAL_REQUIRED');
  if(stage==='Close'&&existsSync(FIXED_STORE))store=new JournalStore(FIXED_STORE,{readOnly:true});
  let grant;
  if(prepared){
   const source=createFixedLocalWorkSource();
   grant=await source.withPreparedWork(input,work=>{
    const now=Date.now();
    requireThat(now<work.lease_expires_at_ms&&now<work.context_expires_at_ms&&now<work.run_expires_at_ms,'RUN_OR_LEASE_EXPIRED');
    return approvedPlan({work,context:{binding:{candidate_sha256:PINS.candidate_sha256}}},now,store);
   });
  }else grant=precompileGrant(input,Date.now(),store);
  return {...response,status:'ready',grant_sha256:grant.digest,expires_at_ms:grant.expires_at_ms};
 }catch(error){
  const reason=error instanceof SignerError?error.code:error.code==='ENOENT'?'GRANT_FILE_ABSENT':'GRANT_READINESS_UNAVAILABLE';
  const status=['CONCRETE_HUMAN_AUTHORITY_APPROVAL_REQUIRED','GRANT_FILE_ABSENT'].includes(reason)?'absent':reason==='SEMANTIC_GRANT_EXPIRED'?'expired':'mismatch';
  return {...response,status,reasons:[reason]};
 }finally{store?.close();}
}
function assemble(store){
 const workSource=createFixedLocalWorkSource();
 const readers=createDev6StateReaders({readCompileContext:compileSourceContext,authenticateOriginalOrigin});
 const bindings={candidate_sha256:PINS.candidate_sha256,backend_source_id:PINS.backend_source_id,solana_source_id:PINS.solana_source_id,onfinality_source_id:PINS.onfinality_source_id,evidence_mode:'reviewed-adapters'};
 const observers=['solana','onfinality'].map(operator=>createFixedRpcObserver({operator,store,readers}));
 const bridge=createJournalBridge({store,bindings,decoder:createDev6Decoder(),workSource,observers});
 const receipts=['solana','onfinality'].map(operator=>createFixedReceiptObserver({operator,store,readers}));
 return {store,bridge,release:createReleaseService({bridge,store}),reconcile:createReceiptReconciler({store,observers:receipts,bindings}),close:()=>store.close()};
}
export function openConfiguredBridge(input){
 validateEnvelope(input);createFixedLocalWorkSource();approvedReadPlan(input,Date.now());
 requireThat(input.sign_request.account!==REFERENCE.excluded_owner_claimed_completed_account_hex,'COMPLETED_A1_EXCLUDED');
 // The sole official store and provider ledger are fixed across jobs/processes.
 // No directory argument or environment override can create a fresh policy lane.
 if(!existsSync(parent))mkdirSync(parent,{mode:0o700});
 const info=lstatSync(parent);requireThat(info.isDirectory()&&!info.isSymbolicLink()&&info.uid===process.getuid()&&(info.mode&0o077)===0,'OFFICIAL_STORE_PARENT_POLICY');
 const store=new JournalStore(FIXED_STORE,{create:true});
 try{return assemble(store);}catch(error){store.close();throw error;}
}
export function openConfiguredRecovery(identity){
 const store=new JournalStore(FIXED_STORE);
 try{
  const record=store.base.get(identity),existing=recordedFinality(store,identity);
  if(existing)return {store,reconcile:{async reconcile(id){requireThat(id===identity,'RECOVERY_IDENTITY');return existing;}},close:()=>store.close()};
  approvedReadPlan(record.context.binding.input,Date.now());
  const readers=createDev6StateReaders({readCompileContext:compileSourceContext,authenticateOriginalOrigin}),bindings={solana_source_id:PINS.solana_source_id,onfinality_source_id:PINS.onfinality_source_id};
  const receipts=['solana','onfinality'].map(operator=>createFixedReceiptObserver({operator,store,readers}));
  return {store,reconcile:createReceiptReconciler({store,observers:receipts,bindings}),close:()=>store.close()};
 }catch(error){store.close();throw error;}
}
export function openConfiguredSignatureRecovery(){
 if(!existsSync(FIXED_STORE))return {recoverSignature:identity=>recoverSignature({verify(){},revision(){return null;},state(){return null;}},identity),close(){}};
 const store=new JournalStore(FIXED_STORE,{readOnly:true});
 return {recoverSignature:identity=>recoverSignature(store,identity),close:()=>store.close()};
}

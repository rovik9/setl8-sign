import { canonical,decimal,exactFields,fixedHex,parseJson,requireThat,sha256 } from '../../src/core.mjs';
import { parseMessage } from '../../src/message.mjs';
import { verifySignature } from '../../src/store.mjs';
import { REFERENCE } from '../preflight.mjs';
import { PROFILE,FIRST_RUN } from './policy.mjs';
import { DEV6_SHA,DEV6_SOURCE_SHA,DEV6_REVIEW_SHA,DEV6_DESCRIPTOR_SHA,sdk,web3 } from './dev6.mjs';
import { finalizedClock } from './dev6-state.mjs';
import { parseRpcJson,rpcDecimal } from './rpc-json.mjs';
const PROFILE_ID='p30-devnet-actions-2026-11-02-v1',OPS=['solana_public_devnet','onfinality_public_devnet'];
const base=new sdk.p30Devnet.Context(sdk.p30Devnet.reviewedDescriptor());
export function base58(bytes){const alphabet='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';let n=BigInt('0x'+bytes.toString('hex')),s='';while(n){s=alphabet[Number(n%58n)]+s;n/=58n;}let zero=0;while(bytes[zero]===0)zero++;return '1'.repeat(zero)+s;}
const rawHex=s=>{requireThat(typeof s==='string'&&/^(?:[0-9a-f]{2})+$/.test(s),'EVIDENCE_HEX');return Buffer.from(s,'hex');};
function cohort(c){requireThat(c.sdk_profile===PROFILE_ID&&c.sdk_artifact_sha256===DEV6_SOURCE_SHA&&c.approved_npm_artifact_sha256===DEV6_SHA&&c.descriptor_sha256===DEV6_DESCRIPTOR_SHA&&c.review_sha256===DEV6_REVIEW_SHA,'DEV6_EVIDENCE_COHORT');}
export function validateFirstRunPolicy(p,q){
 exactFields(p,['format','account_size_micro','market_nonce','whole_close_nonce','market_max_units','market_qty_scale','market_qty_step','market_qty_min','whole_close_qty','nonce_allocator','unknown_submission_blocks_next_action']);
 exactFields(q,['scale','max_units','step_units','min_units']);
 requireThat(p.format==='setl8-devnet-fixed-first-run-intents-v1'&&p.account_size_micro==='2500000000'&&p.market_nonce===String(FIRST_RUN.market.nonce)&&p.whole_close_nonce===String(FIRST_RUN.whole_close.nonce)&&p.whole_close_qty==='0'&&p.nonce_allocator===false&&p.unknown_submission_blocks_next_action===true,'BACKEND_FIRST_RUN_NONCE_POLICY');
 requireThat(p.market_qty_scale==='1000000'&&p.market_qty_min===FIRST_RUN.market.qty_min_units&&p.market_qty_step===FIRST_RUN.market.qty_step_units&&decimal(p.market_max_units)>0n&&decimal(p.market_max_units)<=BigInt(FIRST_RUN.market.qty_max_units)&&q.scale===p.market_qty_scale&&q.max_units===p.market_max_units&&q.step_units===p.market_qty_step&&q.min_units===p.market_qty_min,'BACKEND_ARMED_QUANTITY_POLICY');
}
function capture(c,operator,method){
 exactFields(c,['operator','capture_id','method','params_sha256','response_sha256','received_unix_ns','http_status']);
 requireThat(c.operator===operator&&c.method===method&&c.http_status==='200','CAPTURE_SOURCE_METHOD');
 for(const n of ['capture_id','params_sha256','response_sha256'])fixedHex(c[n],32);decimal(c.received_unix_ns);
}
function record(r){
 exactFields(r,['address','owner','executable','data_hex','data_sha256']);requireThat(r.executable===false&&sha256(rawHex(r.data_hex))===r.data_sha256,'RAW_ACCOUNT_EVIDENCE');
 return {address:new web3.PublicKey(r.address),owner:new web3.PublicKey(r.owner),data:rawHex(r.data_hex)};
}
function images(rows){
 requireThat(Array.isArray(rows)&&rows.length===4,'TWO_OPERATOR_IMAGES');const seen=new Set();
 for(const row of rows){
  exactFields(row,['program','program_data','loader','upgrade_slot','upgrade_authority','image_sha256','image_size','program_data_sha256','capture']);
  const pin=[REFERENCE.lev,REFERENCE.vault].find(p=>p.id===row.program);
  requireThat(pin&&row.image_sha256===pin.image_sha256&&row.image_size===String(pin.size_bytes)&&row.loader==='BPFLoaderUpgradeab1e11111111111111111111111','IMAGE_REFERENCE_BINDING');
  requireThat(OPS.includes(row.capture.operator)&&['getAccountInfo','getMultipleAccounts'].includes(row.capture.method),'IMAGE_CAPTURE_METHOD');capture(row.capture,row.capture.operator,row.capture.method);
  const key=row.program+':'+row.capture.operator;requireThat(!seen.has(key),'DUPLICATE_IMAGE_SOURCE');seen.add(key);decimal(row.upgrade_slot);fixedHex(row.program_data_sha256,32);new web3.PublicKey(row.upgrade_authority);
 }
}
export function validateSnapshot(s){
 exactFields(s,['records','market','sources','sdk_observed_slot','sdk_chain_time_unix_s']);
 exactFields(s.records,['trading','wallet','config','ruleset','registry','vault','trader_state']);
 Object.values(s.records).forEach(record);record(s.market);
 requireThat(Array.isArray(s.sources)&&s.sources.length===2,'SNAPSHOT_TWO_SOURCES');
 const slots=[],times=[];
 s.sources.forEach((source,i)=>{
  exactFields(source,['capture','slot','clock','clock_unix_s']);capture(source.capture,OPS[i],'getMultipleAccounts');
  const c=record(source.clock),clock=finalizedClock({address:c.address.toBase58(),owner:c.owner.toBase58(),data:c.data});
  requireThat(String(clock.time)===source.clock_unix_s&&clock.slot<=decimal(source.slot),'RAW_CLOCK_EVIDENCE');
  slots.push(decimal(source.slot));times.push(clock.time);
 });
 requireThat(decimal(s.sdk_observed_slot)===(slots[0]<slots[1]?slots[0]:slots[1])&&decimal(s.sdk_chain_time_unix_s)===(times[0]<times[1]?times[0]:times[1]),'MINIMUM_FINALIZED_CLOCK');
 return s;
}
export function compileSourceContext(c){
 return {blockhash_base58:c.blockhash.base58,blockhash_source_slot:c.blockhash.source_slot,last_valid_block_height:c.blockhash.last_valid_block_height};
}
export function validateCompileContext(out){
 const c=out.prepared_compile_context;
 exactFields(c,['format','action','run_id','sdk_profile','sdk_artifact_sha256','approved_npm_artifact_sha256','descriptor_sha256','review_sha256','genuine_origin_evidence_id','configuration_sha256','first_run_intent_policy','market_quantity_policy','created_unix_ns','expires_unix_ns','snapshot','genesis','program_images','blockhash','validity','fees','message_hex','message_sha256','unsigned_transaction_hex','packet_bytes']);
 cohort(c);validateFirstRunPolicy(c.first_run_intent_policy,c.market_quantity_policy);validateSnapshot(c.snapshot);images(c.program_images);
 requireThat(out.chain_profile.sdk_profile===PROFILE_ID&&out.chain_profile.sdk_artifact_sha256===DEV6_SOURCE_SHA&&out.chain_profile.approved_npm_artifact_sha256===DEV6_SHA&&out.chain_profile.descriptor_sha256===DEV6_DESCRIPTOR_SHA&&out.chain_profile.review_sha256===DEV6_REVIEW_SHA,'BACKEND_SOURCE_ARTIFACT_IDENTITY');
 requireThat(c.format==='setl8-devnet-post-journal-compile-context-v1'&&c.action==='post_journal'&&c.run_id===out.run_id&&c.genuine_origin_evidence_id===out.genuine_origin_ref&&c.configuration_sha256===out.configuration_sha256&&c.expires_unix_ns===out.context_expires_unix_ns,'COMPILE_CONTEXT_BINDING');
 requireThat(decimal(c.created_unix_ns)<decimal(c.expires_unix_ns)&&decimal(c.expires_unix_ns)-decimal(c.created_unix_ns)<=15000000000n,'COMPILE_CONTEXT_FRESHNESS_WINDOW');
 exactFields(c.blockhash,['hex','base58','source_operator','source_slot','last_valid_block_height','acquisition','acquisition_response_utf8_hex','acquisition_response_sha256']);
 requireThat(OPS.includes(c.blockhash.source_operator)&&Buffer.from(new web3.PublicKey(c.blockhash.base58).toBytes()).toString('hex')===c.blockhash.hex,'CHOSEN_BLOCKHASH_ENCODING');
 capture(c.blockhash.acquisition,c.blockhash.source_operator,'getLatestBlockhash');
 const response=rawHex(c.blockhash.acquisition_response_utf8_hex);requireThat(sha256(response)===c.blockhash.acquisition_response_sha256&&sha256(response)===c.blockhash.acquisition.response_sha256,'CHOSEN_BLOCKHASH_RAW_RESPONSE');
 const r=parseRpcJson(response);requireThat(r.result?.value?.blockhash===c.blockhash.base58&&rpcDecimal(r.result.value.lastValidBlockHeight)===c.blockhash.last_valid_block_height&&rpcDecimal(r.result.context.slot)===c.blockhash.source_slot,'CHOSEN_BLOCKHASH_ORIGINAL_VALUE');
 requireThat(c.message_hex===out.message_hex&&c.message_sha256===out.message_sha256&&sha256(rawHex(c.message_hex))===c.message_sha256,'COMPILE_EXACT_MESSAGE');
 const message=rawHex(c.message_hex),packet=rawHex(c.unsigned_transaction_hex);
 requireThat(packet.length<=1232&&String(packet.length)===c.packet_bytes&&packet.length===message.length+65&&packet[0]===1&&packet.subarray(1,65).every(x=>x===0)&&packet.subarray(65).equals(message),'COMPILE_UNSIGNED_PACKET');
 const parsed=parseMessage(message);requireThat(parsed.blockhash===c.blockhash.hex,'COMPILE_MESSAGE_BLOCKHASH');
 requireThat(Array.isArray(c.genesis)&&c.genesis.length===2&&Array.isArray(c.validity)&&c.validity.length===2,'COMPILE_TWO_SOURCES');
 for(let i=0;i<2;i++){
  capture(c.genesis[i],OPS[i],'getGenesisHash');
  const v=c.validity[i];exactFields(v,['capture','chosen_blockhash','valid','current_block_height','height_capture']);
  capture(v.capture,OPS[i],'isBlockhashValid');capture(v.height_capture,OPS[i],'getBlockHeight');
  requireThat(v.chosen_blockhash===c.blockhash.base58&&v.valid===true&&decimal(v.current_block_height)<=decimal(c.blockhash.last_valid_block_height),'COMPILE_VALIDITY');
 }
 exactFields(c.fees,['message_sha256','compute_unit_limit','priority_fee_micro_lamports','rent_lamports','maximum_fee_lamports','maximum_run_fee_lamports','observations']);
 requireThat(c.fees.message_sha256===out.message_sha256&&c.fees.compute_unit_limit===out.compute_units&&c.fees.priority_fee_micro_lamports==='0'&&c.fees.rent_lamports==='0'&&decimal(c.fees.maximum_fee_lamports)<=10000n&&decimal(c.fees.maximum_run_fee_lamports)<=20000n&&c.fees.observations.length===2,'COMPILE_FEE_PROFILE');
 c.fees.observations.forEach((f,i)=>{capture(f.capture,OPS[i],'getFeeForMessage');requireThat(decimal(f.fee_lamports)<=decimal(c.fees.maximum_fee_lamports),'COMPILE_FEE_CAP');});
 requireThat(c.fees.observations[0].fee_lamports===c.fees.observations[1].fee_lamports,'COMPILE_FEE_DISAGREEMENT');
 return c;
}
export async function originFactsFromBytes(bytes,expectedDigest,loadCapture){
 requireThat(Buffer.isBuffer(bytes)&&sha256(bytes)===expectedDigest,'ORIGINAL_ORIGIN_ARTIFACT_HASH');
 const e=parseJson(bytes);requireThat(e.format==='setl8-devnet-genuine-origin-evidence-v1','ORIGINAL_ORIGIN_FORMAT');
 requireThat(typeof loadCapture==='function'&&e.purchase?.sources?.length===2,'ORIGINAL_GENESIS_CAPTURE_REQUIRED');
 const genesis=[];for(const [i,s]of e.purchase.sources.entries()){capture(s.genesis,OPS[i],'getGenesisHash');const raw=await loadCapture(s.genesis,'response');requireThat(sha256(raw)===s.genesis.response_sha256,'ORIGINAL_CAPTURE_HASH');const r=parseRpcJson(raw,{maxBytes:6291456});requireThat(!r.error&&r.result===REFERENCE.genesis_hash,'ORIGINAL_GENESIS_MISMATCH');genesis.push(r.result);}
 requireThat(genesis[0]===genesis[1],'ORIGINAL_GENESIS_DISAGREEMENT');
 return {bytes,account:e.account,trader:e.trader,challenge_id:e.challenge_id,size_s:e.size_micro,genesis_hash:genesis[0]};
}
export async function validateOriginEvidence(out,bytes,loadCapture){
 const origin=out.genuine_origin_evidence,stored=parseJson(bytes),copy={...origin};delete copy.evidence_id;delete copy.evidence_sha256;
 requireThat(sha256(bytes)===out.origin_sha256&&origin.evidence_id===out.origin_sha256&&origin.evidence_sha256===out.origin_sha256&&canonical(copy)===canonical(stored),'ORIGIN_ORIGINAL_BODY_BINDING');
 cohort(origin);validateSnapshot(origin.genesis_snapshot);images(origin.program_images);
 requireThat(origin.run_id===out.run_id&&origin.account===out.account&&origin.account_address===out.account_address&&origin.trader===out.trader&&origin.genesis_seq==='0'&&origin.phase==='1','ORIGIN_GENUINE_ACCOUNT');
 requireThat(sha256(rawHex(origin.account_config_json_utf8_hex))===origin.account_config_sha256&&sha256(rawHex(origin.configuration_json_utf8_hex))===origin.configuration_sha256&&origin.configuration_sha256===out.configuration_sha256,'ORIGIN_CONFIG_BYTES');
 const trading=record(origin.genesis_snapshot.records.trading),a=base.decodeTradingAccount(trading.address,trading.owner,trading.data);
 requireThat(a.trader.toBase58()===origin.trader&&String(a.challengeId)===origin.challenge_id&&String(a.sizeS)===origin.size_micro&&a.seq===0n&&a.phase===1&&Buffer.from(a.journalHash).toString('hex')===origin.genesis_head&&Buffer.from(await sdk.journalGenesisHash(trading.address.toBytes())).toString('hex')===origin.genesis_head,'ORIGIN_SDK_GENESIS');
 const packet=rawHex(origin.purchase.packet_hex);requireThat(packet.length<=1232&&sha256(packet)===origin.purchase.packet_sha256&&packet[0]>=1&&packet[0]<=4,'ORIGIN_PURCHASE_PACKET');
 const count=packet[0],message=packet.subarray(1+64*count),parsed=parseMessage(message);
 requireThat(parsed.requiredSignatures===count&&sha256(message)===origin.purchase.message_sha256,'ORIGIN_PURCHASE_MESSAGE');
 for(let i=0;i<count;i++)requireThat(verifySignature({message_base64:message.toString('base64')},{public_key:parsed.accounts[i].address,signature:packet.subarray(1+64*i,65+64*i).toString('hex')}),'ORIGIN_PURCHASE_SIGNATURE');
 requireThat(Array.isArray(origin.purchase.sources)&&origin.purchase.sources.length===2,'ORIGIN_PURCHASE_TWO_SOURCES');
 requireThat(origin.purchase.signature_hex===packet.subarray(1,65).toString('hex'),'ORIGIN_PURCHASE_SIGNATURE_BINDING');
 requireThat(origin.purchase.signature_base58===base58(packet.subarray(1,65)),'ORIGIN_PURCHASE_BASE58_SIGNATURE');
 const desc=sdk.p30Devnet.reviewedDescriptor(),mint=origin.purchase.mint===desc.usdcMint?'usdc':origin.purchase.mint===desc.usdtMint?'usdt':null;
 requireThat(mint!==null,'ORIGIN_PURCHASE_MINT');
 const expected=base.buildOpenAccount({trader:new web3.PublicKey(origin.trader),nextChallengeId:decimal(origin.challenge_id),tierIndex:Number(decimal(origin.tier_index,9n)),mint});
 const index=Number(decimal(origin.purchase.outer_instruction_index,7n)),actual=parsed.instructions[index];
 requireThat(actual&&parsed.accounts[actual.programIndex].address===Buffer.from(expected.programId.toBytes()).toString('hex')&&actual.data===Buffer.from(expected.data).toString('hex')&&actual.indices.length===expected.keys.length&&actual.indices.every((accountIndex,i)=>parsed.accounts[accountIndex].address===Buffer.from(expected.keys[i].pubkey.toBytes()).toString('hex')),'ORIGIN_TYPED_PURCHASE_INSTRUCTION');
 for(const[i,instruction]of parsed.instructions.entries())if(i!==index)requireThat(parsed.accounts[instruction.programIndex].address===REFERENCE.compute_program_hex&&instruction.indices.length===0&&(/^(02[0-9a-f]{8}|03[0-9a-f]{16})$/).test(instruction.data),'ORIGIN_PURCHASE_EXTRA_INSTRUCTION');
 for(const [i,s]of origin.purchase.sources.entries()){
  capture(s.genesis,OPS[i],'getGenesisHash');capture(s.transaction,OPS[i],'getTransaction');capture(s.status,OPS[i],'getSignatureStatuses');
  const txRaw=await loadCapture(s.transaction,'response'),statusRaw=await loadCapture(s.status,'response');
  requireThat(sha256(txRaw)===s.transaction.response_sha256&&sha256(statusRaw)===s.status.response_sha256,'ORIGINAL_CAPTURE_HASH');
  const tx=parseRpcJson(txRaw,{maxBytes:6291456}).result,status=parseRpcJson(statusRaw,{maxBytes:6291456}).result?.value?.[0];
  requireThat(tx&&tx.meta?.err===null&&rpcDecimal(tx.slot)===origin.purchase.slot&&Array.isArray(tx.transaction)&&tx.transaction[1]==='base64'&&Buffer.from(tx.transaction[0],'base64').equals(packet),'ORIGIN_FINALIZED_PURCHASE_PACKET');
  requireThat(status?.err===null&&status.confirmationStatus==='finalized'&&rpcDecimal(status.slot)===origin.purchase.slot,'ORIGIN_FINALIZED_STATUS');
  for(const[ref,method]of [[s.transaction,'getTransaction'],[s.status,'getSignatureStatuses']]){
   const paramsRaw=await loadCapture(ref,'params');requireThat(sha256(paramsRaw)===ref.params_sha256,'ORIGINAL_PARAMS_HASH');const params=parseJson(paramsRaw);
   requireThat(Array.isArray(params)&&(method==='getTransaction'?params[0]===origin.purchase.signature_base58:Array.isArray(params[0])&&params[0].length===1&&params[0][0]===origin.purchase.signature_base58),'ORIGIN_REQUEST_SIGNATURE_LINK');
  }
 }
 return originFactsFromBytes(bytes,out.origin_sha256,loadCapture);
}

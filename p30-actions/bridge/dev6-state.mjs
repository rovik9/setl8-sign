import { decimal, exactFields, requireThat, sha256 } from '../../src/core.mjs';
import { REFERENCE } from '../preflight.mjs';
import { DEV6_SHA,sdk,web3 } from './dev6.mjs';
import { rpcU64,rpcDecimal } from './rpc-json.mjs';
const {PublicKey,SYSVAR_CLOCK_PUBKEY}=web3;
const loader=new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111');
const base=new sdk.p30Devnet.Context(sdk.p30Devnet.reviewedDescriptor());
const hex=k=>Buffer.from(k.toBytes()).toString('hex');
function record(address,value) {
 requireThat(value&&typeof value.owner==='string'&&typeof value.executable==='boolean'&&Array.isArray(value.data)&&value.data.length===2&&value.data[1]==='base64'&&typeof value.data[0]==='string','RPC_RAW_ACCOUNT');
 const data=Buffer.from(value.data[0],'base64');requireThat(data.toString('base64')===value.data[0],'RPC_ACCOUNT_ENCODING');
 return {address,owner:value.owner,data,executable:value.executable};
}
export function finalizedClock(value) {
 requireThat(value.address===SYSVAR_CLOCK_PUBKEY.toBase58()&&value.owner==='Sysvar1111111111111111111111111111111111111'&&value.data.length===40,'FINALIZED_CLOCK_RECORD');
 const time=value.data.readBigInt64LE(32);requireThat(time>=0n,'FINALIZED_CLOCK_TIME');
 return {time,slot:value.data.readBigUInt64LE(0)};
}
export function verifyProgramImage(program,programData,pin) {
 const expectedData=PublicKey.findProgramAddressSync([new PublicKey(pin.id).toBytes()],loader)[0];
 requireThat(program.address===pin.id&&program.owner===loader.toBase58()&&program.executable===true&&programData.address===expectedData.toBase58()&&programData.owner===loader.toBase58()&&programData.executable===false,'PROGRAM_LOADER_IDENTITY');
 requireThat(program.data.length===36&&program.data.readUInt32LE(0)===2&&program.data.subarray(4).equals(expectedData.toBuffer()),'PROGRAM_DATA_LINK');
 requireThat(programData.data.length>=45+pin.size_bytes&&programData.data.readUInt32LE(0)===3&&programData.data[12]<=1,'PROGRAM_DATA_HEADER');
 const image=programData.data.subarray(45,45+pin.size_bytes),padding=programData.data.subarray(45+pin.size_bytes);
 requireThat(sha256(image)===pin.image_sha256&&padding.every(x=>x===0),'PROGRAM_IMAGE_HASH');
 return sha256(image);
}
export function decodeFinalizedJournalState(result,query,work){
 requireThat(Array.isArray(result?.value)&&result.value.length===query.addresses.length,'FINALITY_ACCOUNT_SET');
 const get=name=>record(query.names[name],result.value[query.addresses.indexOf(query.names[name])]);
 const trading=get('trading'),account=base.decodeTradingAccount(new PublicKey(trading.address),new PublicKey(trading.owner),trading.data);
 requireThat(Buffer.from(new PublicKey(trading.address).toBytes()).toString('hex')===work.account&&account.trader.toBase58()===work.account_binding.trader&&String(account.challengeId)===work.account_binding.challenge_id&&String(account.sizeS)===work.account_binding.size_s,'FINALITY_ACCOUNT_BINDING');
 verifyProgramImage(get('lev'),get('levData'),REFERENCE.lev);verifyProgramImage(get('vaultProgram'),get('vaultData'),REFERENCE.vault);
 return {end:{sequence:String(account.seq),hash:Buffer.from(account.journalHash).toString('hex')},slot:rpcDecimal(result.context.slot)};
}
export function createDev6StateReaders({readCompileContext,authenticateOriginalOrigin}) {
 requireThat(typeof readCompileContext==='function'&&typeof authenticateOriginalOrigin==='function','TRUSTED_COMPILE_AND_ORIGIN_READERS_REQUIRED');
 return Object.freeze({candidate_sha256:DEV6_SHA,queryContext(input,work) {
  requireThat(work.account_binding,'TRUSTED_ACCOUNT_BINDING_REQUIRED');
  const trader=new PublicKey(work.account_binding.trader),id=decimal(work.account_binding.challenge_id);
  requireThat(hex(base.tradingAccount(trader,id)[0])===work.account,'TRADER_PDA_BINDING');
  const names={trading:base.tradingAccount(trader,id)[0],wallet:base.wallet(trader)[0],config:base.config()[0],ruleset:base.ruleset()[0],registry:base.registry()[0],vault:base.vaultState()[0],traderState:base.traderState(trader,id)[0],clock:SYSVAR_CLOCK_PUBKEY,lev:new PublicKey(REFERENCE.lev.id),levData:PublicKey.findProgramAddressSync([new PublicKey(REFERENCE.lev.id).toBytes()],loader)[0],vaultProgram:new PublicKey(REFERENCE.vault.id),vaultData:PublicKey.findProgramAddressSync([new PublicKey(REFERENCE.vault.id).toBytes()],loader)[0],evaluator:new PublicKey(REFERENCE.evaluator_public_key),btc:PublicKey.findProgramAddressSync([Buffer.from('market'),Buffer.alloc(2)],new PublicKey(REFERENCE.lev.id))[0]};
  const chosen=readCompileContext(work.compile_context);
  exactFields(chosen,['blockhash_base58','blockhash_source_slot','last_valid_block_height']);
  return {...chosen,names:Object.fromEntries(Object.entries(names).map(([n,k])=>[n,k.toBase58()])),addresses:Object.values(names).map(k=>k.toBase58()),simulation_addresses:[REFERENCE.evaluator_public_key,names.trading.toBase58()]};
 },async normalizeObservation(bundle,input,work) {
  const values=bundle.accounts.result.value,names=bundle.query.names;
  requireThat(Array.isArray(values)&&values.length===bundle.query.addresses.length,'RPC_ACCOUNT_SET');
  const records={};for(const[name,address]of Object.entries(names)){const index=bundle.query.addresses.indexOf(address);records[name]=record(address,values[index]);}
  const account=base.decodeTradingAccount(new PublicKey(records.trading.address),new PublicKey(records.trading.owner),records.trading.data);
  requireThat(hex(account.trader)===hex(new PublicKey(work.account_binding.trader))&&String(account.challengeId)===work.account_binding.challenge_id&&String(account.sizeS)===work.account_binding.size_s,'FRESH_ACCOUNT_BINDING');
  const original=await authenticateOriginalOrigin(work,account);
  exactFields(original,['bytes','account','trader','challenge_id','size_s','genesis_hash']);
  requireThat(Buffer.isBuffer(original.bytes)&&sha256(original.bytes)===work.origin_sha256&&original.account===work.account&&original.trader===account.trader.toBase58()&&original.challenge_id===String(account.challengeId)&&original.size_s===String(account.sizeS)&&original.genesis_hash===REFERENCE.genesis_hash,'ORIGINAL_ORIGIN_FRESH_FACTS');
  const clock=finalizedClock(records.clock);requireThat(clock.slot<=rpcU64(bundle.accounts.result.context.slot),'CLOCK_SLOT_COHERENCE');
  const sdk_snapshots={observedSlot:rpcDecimal(bundle.accounts.result.context.slot),chainTime:String(clock.time)};
  for(const n of ['trading','wallet','config','ruleset','registry','vault','traderState']){requireThat(records[n].executable===false,'SDK_STATE_EXECUTABLE');sdk_snapshots[n]={address:records[n].address,owner:records[n].owner,data:records[n].data.toString('hex')};}
  const ctx=new sdk.p30Actions.Context(sdk.p30Actions.reviewedDescriptor(),sdk.p30Devnet.reviewedDescriptor(),account.trader,account.challengeId,account.sizeS);
  const market=ctx.decodeBtcMarket({address:new PublicKey(records.btc.address),owner:new PublicKey(records.btc.owner),data:records.btc.data});
  requireThat(market.qtyMin===200n&&market.qtyStep===200n,'ARMED_MARKET_MIN_STEP_CHANGED');
  if(work.stage==='Market')requireThat(work.intent&&BigInt(work.intent.qty)>=market.qtyMin&&BigInt(work.intent.qty)%market.qtyStep===0n&&BigInt(work.intent.qty)<=10000n,'MARKET_QUANTITY_ARMED_CEILING');
  const before=values[bundle.query.addresses.indexOf(names.evaluator)],after=bundle.simulation.result.value.accounts?.[0],fee=bundle.fee.result.value;
  requireThat(before.owner==='11111111111111111111111111111111'&&before.executable===false&&after?.owner===before.owner&&rpcU64(before.lamports)-rpcU64(after.lamports)===rpcU64(fee),'SIMULATED_PAYER_DEBIT_NOT_EXACT_FEE');
  return {commitment:'finalized',slot:rpcDecimal(bundle.accounts.result.context.slot),genesis_hex:REFERENCE.genesis_hex,lev_image_sha256:verifyProgramImage(records.lev,records.levData,REFERENCE.lev),vault_image_sha256:verifyProgramImage(records.vaultProgram,records.vaultData,REFERENCE.vault),config_hex:hex(new PublicKey(records.config.address)),ruleset_hex:hex(new PublicKey(records.ruleset.address)),evaluator_hex:hex(new PublicKey(names.evaluator)),account:work.account,origin_sha256:work.origin_sha256,account_state_sha256:sha256(records.trading.data),head:{sequence:String(account.seq),hash:Buffer.from(account.journalHash).toString('hex')},evaluator_rent_lamports:'0',sdk_snapshots};
 }});
}

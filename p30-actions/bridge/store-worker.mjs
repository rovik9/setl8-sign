import { JournalStore } from './store.mjs';
import { inspect,sample } from './fixture-adapters.mjs';
import { sha256 } from '../../src/core.mjs';
const [directory,mode,account]=process.argv.slice(2);
let store;
try {
  store=new JournalStore(directory);
  if(mode==='rpc-pending'){store.reserveReadCall(sha256('offline process plan'),'solana','getGenesisHash',sha256('offline request'),64,32,1793640400000);process.stdout.write(JSON.stringify({success:true,fixture_inflight:true})+'\n');store.close();process.exit(0);}
  if(mode==='crash'){const original=store.append.bind(store);store.append=(...args)=>{original(...args);process.exit(77);};}
  const result=store.reserve(inspect(sample('Market',account)));
  process.stdout.write(JSON.stringify({success:true,duplicate:result.duplicate})+'\n');store.close();
} catch(error){store?.close();process.stdout.write(JSON.stringify({success:false,code:error.code??error.message})+'\n');process.exitCode=2;}

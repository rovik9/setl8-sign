import{parseJson,SignerError}from'../../src/core.mjs';
import{runCliCommand}from'./cli-runner.mjs';
process.stdout.on('error',()=>{});process.stderr.on('error',()=>{});
const write=(stream,text)=>new Promise((resolve,reject)=>{try{stream.write(text,error=>error?reject(error):resolve());}catch(error){reject(error);}});
let timer;
try{
 const command=process.argv[2];
 if(process.argv.length!==3||!['status','prepare','release','reconcile','recover-signature','stage-grant-readiness','grant-readiness'].includes(command))throw new SignerError('FIXED_COMMAND_REQUIRED');
 let input=null;
 if(command!=='status'){
  let size=0;const chunks=[];timer=setTimeout(()=>{process.stdin.destroy(new Error('INPUT_TIMEOUT'));},2000);
  for await(const chunk of process.stdin){size+=chunk.length;if(size>65536)throw new SignerError('INPUT_TOO_LARGE');chunks.push(chunk);}
  clearTimeout(timer);input=parseJson(Buffer.concat(chunks));
 }
 const result=await runCliCommand(command,input,{writeLine:text=>write(process.stdout,text),writeError:text=>write(process.stderr,text)});process.exitCode=result.exit_code;
}catch(error){
 const result={version:'p30-devnet-bridge-error-v1',status:'blocked',authority_release:'not_started',signature:null,submission:'not_performed',reasons:[error instanceof SignerError?error.code:'FIXED_INPUT_UNAVAILABLE']};
 try{await write(process.stdout,JSON.stringify(result)+'\n');}catch{}process.exitCode=2;
}finally{clearTimeout(timer);}

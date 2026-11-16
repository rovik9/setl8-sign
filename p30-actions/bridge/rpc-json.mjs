import { requireThat } from '../../src/core.mjs';
export class RpcNumber { constructor(lexeme){this.lexeme=lexeme;Object.freeze(this);} }
export function parseRpcJson(bytes,{maxBytes=3*1024*1024,maxTokens=200000,maxDepth=32}={}){
 requireThat(Buffer.isBuffer(bytes)&&bytes.length<=maxBytes,'RPC_JSON_BYTES');let source;
 try{source=new TextDecoder('utf8',{fatal:true}).decode(bytes);}catch{requireThat(false,'RPC_JSON_UTF8');}
 let p=0,tokens=0;const whitespace=()=>{while(p<source.length&&/[\t\n\r ]/.test(source[p]))p++;};
 function string(){
  requireThat(source[p]==='"','RPC_JSON_STRING');const start=p++;
  while(p<source.length){const c=source.charCodeAt(p++);requireThat(c>=32,'RPC_JSON_CONTROL');
   if(c===34){try{return JSON.parse(source.slice(start,p));}catch{requireThat(false,'RPC_JSON_STRING');}}
   if(c===92){requireThat(p<source.length,'RPC_JSON_ESCAPE');const e=source[p++];if(e==='u'){requireThat(/^[0-9a-fA-F]{4}$/.test(source.slice(p,p+4)),'RPC_JSON_ESCAPE');p+=4;}else requireThat('"\\/bfnrt'.includes(e),'RPC_JSON_ESCAPE');}
  }requireThat(false,'RPC_JSON_UNTERMINATED');
 }
 function value(depth){
  requireThat(depth<=maxDepth&&++tokens<=maxTokens,'RPC_JSON_COMPLEXITY');whitespace();const c=source[p];
  if(c==='"')return string();
  if(c==='{'||c==='['){p++;const object=c==='{',result=object?{}:[],close=object?'}':']';whitespace();if(source[p]===close){p++;return result;}
   while(true){whitespace();if(object){const key=string();requireThat(!Object.hasOwn(result,key)&&!['__proto__','prototype','constructor'].includes(key),'RPC_JSON_DUPLICATE_FIELD');whitespace();requireThat(source[p++]===':','RPC_JSON_SEPARATOR');result[key]=value(depth+1);}else result.push(value(depth+1));whitespace();const separator=source[p++];if(separator===close)return result;requireThat(separator===',','RPC_JSON_SEPARATOR');}
  }
  for(const[text,result]of [['true',true],['false',false],['null',null]])if(source.startsWith(text,p)){p+=text.length;return result;}
  const match=/^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/.exec(source.slice(p));requireThat(match,'RPC_JSON_VALUE');p+=match[0].length;const literal=match[0];
  if(literal.length<=16&&/^-?(0|[1-9][0-9]*)$/.test(literal)&&literal!=='-0'){const n=BigInt(literal);if(n>=BigInt(Number.MIN_SAFE_INTEGER)&&n<=BigInt(Number.MAX_SAFE_INTEGER))return Number(n);}
  return new RpcNumber(literal);
 }
 const result=value(0);whitespace();requireThat(p===source.length,'RPC_JSON_TRAILING');return result;
}
export function rpcU64(value){
 let n;if(typeof value==='number'){requireThat(Number.isSafeInteger(value)&&value>=0,'RPC_U64');n=BigInt(value);}
 else{requireThat(value instanceof RpcNumber&&value.lexeme.length<=20&&/^(0|[1-9][0-9]*)$/.test(value.lexeme),'RPC_U64');n=BigInt(value.lexeme);}
 requireThat(n>=0n&&n<1n<<64n,'RPC_U64');return n;
}
export const rpcDecimal=value=>String(rpcU64(value));
export function rpcSafeInteger(value){const n=rpcU64(value);requireThat(n<=BigInt(Number.MAX_SAFE_INTEGER),'RPC_SAFE_INTEGER');return Number(n);}

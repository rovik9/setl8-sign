import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { requireThat, sha256 } from '../../src/core.mjs';
export const DEV6_SHA='ac7067ccd66c3462456c7daaf6e357c81ef086dec9ad761fd6a564d00bec62db';
export const DEV6_REVIEW_SHA='2a505c8c54ff93ffb2710804b0a7c1a770c186de2a7238906804c45a98827ad0';
export const DEV6_SOURCE_SHA='7ac5a6b5f65b45a85c5911e697058cadc362a5cf5ebe6989a988c2522bdde9b2';
export const DEV6_DESCRIPTOR_SHA='00d100163f8d246156d4419cae7ba972ae2b005828069aa359693a543c9a517e';
const root=new URL('./vendor/dev6-'+DEV6_SHA+'/',import.meta.url);
const manifest=JSON.parse(readFileSync(new URL('./dev6-manifest.json',import.meta.url)));
requireThat(manifest.archive_sha256===DEV6_SHA&&manifest.review_sha256===DEV6_REVIEW_SHA&&Object.keys(manifest.files).length===85,'DEV6_MANIFEST_IDENTITY');
for(const [path,digest]of Object.entries(manifest.files)){
 requireThat(path.startsWith('package/')&&!path.includes('..')&&sha256(readFileSync(new URL(path,root)))===digest,'DEV6_FILE_HASH_MISMATCH');
}
const pkg=JSON.parse(readFileSync(new URL('package/package.json',root)));
requireThat(pkg.name==='@setl8/sdk'&&pkg.version==='0.1.0-dev.6','DEV6_PACKAGE_IDENTITY');
const dependency=createRequire(new URL('package/package.json',root));
for(const[name,version]of [['@solana/web3.js','1.98.4'],['buffer','6.0.3']])requireThat(dependency(name+'/package.json').version===version,'DEV6_LOCKED_DEPENDENCY');
export const web3=dependency('@solana/web3.js');
export const sdk=await import(new URL('package/dist/index.js',root));
requireThat(sdk.p30Actions.PROFILE_ID==='p30-devnet-actions-2026-11-02-v1','DEV6_PROFILE_IDENTITY');

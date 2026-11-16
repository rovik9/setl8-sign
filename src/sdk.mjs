import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { digestObject, requireThat, sha256 } from './core.mjs';

export const SDK_ROOT = fileURLToPath(new URL('../../setl8-sdk/', import.meta.url));

export async function loadSdk() {
  const evidence = JSON.parse(readFileSync(new URL('../compatibility/sdk-evidence.json', import.meta.url), 'utf8'));
  const packageInfo = JSON.parse(readFileSync(resolve(SDK_ROOT, 'packages/typescript/package.json'), 'utf8'));
  requireThat(packageInfo.version === '0.1.0-dev.4', 'SDK_VERSION_UNAVAILABLE');
  for (const [path, hash] of Object.entries(evidence.files)) requireThat(sha256(readFileSync(resolve(SDK_ROOT, path))) === hash, 'SDK_DRIFT_UNAVAILABLE');
  const actualModules = readdirSync(resolve(SDK_ROOT, 'packages/typescript/dist')).filter(name => name.endsWith('.js')).sort();
  requireThat(digestObject(actualModules) === evidence.moduleNamesHash, 'SDK_DRIFT_UNAVAILABLE');
  const sdk = await import(pathToFileURL(resolve(SDK_ROOT, 'packages/typescript/dist/index.js')).href);
  requireThat(sdk.protocol.interfaceId === 'setl8-sdk-dev-v1', 'SDK_PROFILE_UNAVAILABLE');
  return { sdk, evidenceHash: digestObject(evidence) };
}

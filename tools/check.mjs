import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadSdk } from '../src/sdk.mjs';
import { requireThat } from '../src/core.mjs';

requireThat(process.versions.node === '22.23.2', 'NODE_VERSION_UNAVAILABLE');
for (const folder of ['src', 'test', 'tools']) {
  const root = fileURLToPath(new URL(`../${folder}/`, import.meta.url));
  for (const file of readdirSync(root).filter(name => name.endsWith('.mjs'))) {
    const result = spawnSync(process.execPath, ['--check', root + file], { encoding: 'utf8', timeout: 10000 });
    requireThat(result.status === 0, 'SYNTAX_CHECK_FAILED');
  }
}
const loaded = await loadSdk();
console.log(JSON.stringify({ syntax: 'ok', sdk_local_evidence: loaded.evidenceHash, reviewed_production_release: false }));

import { Store } from '../src/store.mjs';
import { loadSdk } from '../src/sdk.mjs';
import { buildFixture } from '../src/fixture.mjs';
import { decide } from '../src/service.mjs';
import { validateRequest } from '../src/core.mjs';

const [directory, stage] = process.argv.slice(2);
const loaded = await loadSdk();
const store = new Store(directory, { mode: 'fixture', create: true });
const fixture = await buildFixture(loaded);
process.stdout.write(JSON.stringify({ identity: validateRequest(fixture.request).identity }) + '\n');
const append = store.append.bind(store);
store.append = (...args) => {
  const result = append(...args);
  if ((stage === 'before-decision-commit' && args[0] === 'DECISION') || (stage === 'before-signature-commit' && args[0] === 'FIXTURE_SIGNATURE')) process.kill(process.pid, 'SIGKILL');
  return result;
};
const record = await decide(store, fixture.request, { loaded, fixtureContext: fixture.context });
if (stage === 'after-decision') process.kill(process.pid, 'SIGKILL');
await fixture.signer.signApproved(store, record.identity, fixture.context, loaded, { interrupt: boundary => { if (boundary === stage) process.kill(process.pid, 'SIGKILL'); } });
store.close();

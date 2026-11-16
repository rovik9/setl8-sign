import { existsSync, fstatSync, openSync, closeSync, constants } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LIMITS, POLICY, SignerError, canonical, parseJson, requireThat } from './core.mjs';
import { parseMessage } from './message.mjs';
import { Store } from './store.mjs';
import { decide, operationalResponse } from './service.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));

async function readInput(path) {
  if (path !== '-') {
    const descriptor = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const info = fstatSync(descriptor);
      requireThat(info.isFile() && info.size <= LIMITS.inputBytes, 'INPUT_FILE_POLICY');
      const buffer = Buffer.alloc(LIMITS.inputBytes + 1);
      const { readSync } = await import('node:fs');
      const length = readSync(descriptor, buffer, 0, buffer.length, 0);
      requireThat(length <= LIMITS.inputBytes, 'INPUT_TOO_LARGE');
      return parseJson(buffer.subarray(0, length));
    } finally { closeSync(descriptor); }
  }
  return new Promise((resolveInput, reject) => {
    const chunks = [];
    let length = 0;
    const timer = setTimeout(() => finish(new SignerError('INPUT_TIMEOUT')), LIMITS.inputMs);
    function finish(error) {
      clearTimeout(timer);
      process.stdin.off('data', receive);
      process.stdin.off('end', end);
      process.stdin.off('error', finish);
      process.stdin.pause();
      if (error) reject(error);
      else {
        try { resolveInput(parseJson(Buffer.concat(chunks))); } catch (failure) { reject(failure); }
      }
    }
    function receive(chunk) {
      length += chunk.length;
      if (length > LIMITS.inputBytes) return finish(new SignerError('INPUT_TOO_LARGE'));
      chunks.push(chunk);
    }
    function end() { finish(); }
    process.stdin.on('data', receive);
    process.stdin.on('end', end);
    process.stdin.on('error', finish);
    process.stdin.resume();
  });
}

function options(args) {
  const result = {};
  const positional = [];
  for (let index = 0; index < args.length; index++) {
    const value = args[index];
    if (!value.startsWith('--')) { positional.push(value); continue; }
    requireThat(['--data-dir', '--after', '--limit', '--anchor', '--fixture', '--include-signature'].includes(value) && !Object.hasOwn(result, value), 'CLI_ARGUMENTS');
    if (['--fixture', '--include-signature'].includes(value)) result[value] = true;
    else {
      requireThat(args[index + 1] && !args[index + 1].startsWith('--'), 'CLI_ARGUMENTS');
      result[value] = args[++index];
    }
  }
  return { flags: result, positional };
}

async function main() {
  requireThat(process.versions.node === '22.23.2', 'NODE_VERSION_UNAVAILABLE');
  const [command = 'help', ...args] = process.argv.slice(2);
  const { flags, positional } = options(args);
  if (command === 'help') return { commands: ['init [--fixture]', 'inspect REQUEST.json|-', 'decide REQUEST.json|-', 'get IDENTITY', 'list [--after IDENTITY] [--limit 1..100]', 'audit [--after SEQUENCE] [--limit 1..100]', 'status', 'verify [--anchor SHA256]', 'recover', 'shutdown', 'resume', 'fixture-demo [--include-signature]'], data_directory: 'Each storage command requires --data-dir DIR. init creates a private signer directory; fixture-demo creates or opens a separate fixture directory.', production_signing: 'unavailable', policy: POLICY };
  requireThat(['init', 'inspect', 'decide', 'get', 'list', 'audit', 'status', 'verify', 'recover', 'shutdown', 'resume', 'fixture-demo'].includes(command), 'CLI_COMMAND');
  const allowedFlags = {
    init: ['--data-dir', '--fixture'], inspect: [], decide: ['--data-dir'], get: ['--data-dir', '--fixture'], list: ['--data-dir', '--fixture', '--after', '--limit'], audit: ['--data-dir', '--fixture', '--after', '--limit'], status: ['--data-dir', '--fixture'], verify: ['--data-dir', '--fixture', '--anchor'], recover: ['--data-dir', '--fixture'], shutdown: ['--data-dir', '--fixture'], resume: ['--data-dir', '--fixture'], 'fixture-demo': ['--data-dir', '--include-signature']
  };
  requireThat(Object.keys(flags).every(flag => allowedFlags[command].includes(flag)), 'CLI_ARGUMENTS');
  requireThat(positional.length === (['inspect', 'decide', 'get'].includes(command) ? 1 : 0), 'CLI_ARGUMENTS');
  if (command === 'inspect') {
    const { validateRequest } = await import('./core.mjs');
    const validated = validateRequest(await readInput(positional[0]));
    return { inspection_only: true, authority: 'none', message_sha256: validated.messageHash, claimed_hash_matches: validated.messageHash === validated.request.message_sha256, inspection: parseMessage(validated.message), signing_enabled: false };
  }
  requireThat(flags['--data-dir'], 'EXPLICIT_DATA_DIRECTORY_REQUIRED');
  const directory = resolve(flags['--data-dir']);
  const mode = flags['--fixture'] || command === 'fixture-demo' ? 'fixture' : 'operational';
  requireThat(directory.startsWith(ROOT) && directory !== ROOT.slice(0, -1), 'DATA_DIRECTORY_ISOLATION');
  const readOnly = ['get', 'list', 'audit', 'status', 'verify'].includes(command);
  const store = new Store(directory, { mode, create: command === 'init' || (command === 'fixture-demo' && !existsSync(resolve(directory, 'signer.sqlite'))), readOnly });
  try {
    if (command === 'init' || command === 'status') return { ...store.verify(), signing_enabled: false };
    if (command === 'verify') return store.verify(flags['--anchor']);
    if (command === 'get') return operationalResponse(store.get(positional[0]));
    if (command === 'list') return { decisions: store.list(flags['--after'] ?? '', Number(flags['--limit'] ?? 25)) };
    if (command === 'audit') return { events: store.audit(Number(flags['--after'] ?? 0), Number(flags['--limit'] ?? 25)) };
    if (command === 'recover') return store.recover();
    if (command === 'shutdown' || command === 'resume') return store.setStopped(command === 'shutdown');
    if (command === 'decide') {
      store.recover();
      let loaded = null;
      try { loaded = await (await import('./sdk.mjs')).loadSdk(); } catch {}
      return operationalResponse(await decide(store, await readInput(positional[0]), { loaded }));
    }
    if (command === 'fixture-demo') {
      store.recover();
      const { loadSdk } = await import('./sdk.mjs');
      const { fixtureDemo } = await import('./fixture.mjs');
      return await fixtureDemo(store, await loadSdk(), flags['--include-signature'] ?? false);
    }
  } finally { store.close(); }
}

process.umask(0o077);
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => { process.stderr.write(canonical({ error: 'INTERRUPTED', durable_outcome: 'inspect-store-before-retry' }) + '\n'); process.exit(signal === 'SIGTERM' ? 143 : 130); });
try { process.stdout.write(canonical(await main()) + '\n'); } catch (error) {
  process.stderr.write(canonical({ error: error instanceof SignerError ? error.code : 'STORAGE_OR_DEPENDENCY_UNAVAILABLE', durable_outcome: 'unknown-until-inspected', signing_enabled: false }) + '\n');
  process.exitCode = 1;
}

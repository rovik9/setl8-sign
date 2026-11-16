import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSdk } from '../src/sdk.mjs';
import { sha256 } from '../src/core.mjs';
import { buildFixture } from '../src/fixture.mjs';

export const ROOT = fileURLToPath(new URL('../', import.meta.url));
export const loaded = await loadSdk();
export const clone = value => JSON.parse(JSON.stringify(value));
export function directory(test) {
  const parent = resolve(ROOT, 'test/.tmp');
  mkdirSync(parent, { recursive: true, mode: 0o700 });
  const path = mkdtempSync(resolve(parent, 'signer-'));
  test.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}
export async function fixture(test, options) {
  const result = await buildFixture(loaded, options);
  test.after(() => result.signer.close());
  return result;
}
export function replaceMessage(original, bytes) {
  const request = { ...original.request, message_base64: Buffer.from(bytes).toString('base64'), message_sha256: sha256(bytes) };
  const context = clone(original.context);
  context.fence.message_sha256 = request.message_sha256;
  return { ...original, request, context };
}
export function recompile(original, mutate) {
  const { sdk } = loaded;
  const plan = sdk.buildEvaluatorBatchPlan(original.config, original.accounts, original.input);
  const application = plan.instructions[1];
  const instructions = [application];
  mutate(application, instructions);
  const compiled = sdk.compileUnsignedTransaction(original.config, { ...original.transaction, feePayer: original.accounts.evaluator, instructions, computeUnitLimit: Number(original.input.cuLimit), format: original.context.job.format });
  return replaceMessage(original, compiled.serializedMessage);
}

export function encodeParsed(parsed) {
  const chunks = [];
  const byte = value => chunks.push(Buffer.from([value]));
  const count = value => { do { const next = value & 127; value >>>= 7; byte(next | (value ? 128 : 0)); } while (value); };
  if (parsed.format === 'v0') byte(128);
  const staticAccounts = parsed.accounts.filter(account => account.source === 'static');
  byte(parsed.requiredSignatures);
  byte(staticAccounts.filter(account => account.signer && !account.writable).length);
  byte(staticAccounts.filter(account => !account.signer && !account.writable).length);
  count(staticAccounts.length);
  staticAccounts.forEach(account => chunks.push(Buffer.from(account.address, 'hex')));
  chunks.push(Buffer.from(parsed.blockhash, 'hex'));
  count(parsed.instructions.length);
  for (const instruction of parsed.instructions) {
    byte(instruction.programIndex);
    count(instruction.indices.length);
    chunks.push(Buffer.from(instruction.indices));
    const data = Buffer.from(instruction.data, 'hex');
    count(data.length);
    chunks.push(data);
  }
  if (parsed.format === 'v0') {
    count(parsed.lookups.length);
    for (const table of parsed.lookups) {
      chunks.push(Buffer.from(table.address, 'hex'));
      for (const indices of [table.writable, table.readonly]) { count(indices.length); chunks.push(Buffer.from(indices)); }
    }
  }
  return Buffer.concat(chunks);
}

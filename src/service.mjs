import { canonical, validateRequest } from './core.mjs';
import { evaluate, unavailableContext } from './policy.mjs';

export async function decide(store, input, { loaded = null, fixtureContext = null, now = Date.now() } = {}) {
  const validated = validateRequest(input);
  const fixture = store.mode === 'fixture';
  const context = JSON.parse(canonical(fixture ? fixtureContext : unavailableContext(loaded)));
  const decision = await evaluate(validated, context, loaded, { fixture, now });
  const record = store.record(validated, context, decision);
  const current = record.duplicate ? decision : record.decision;
  return { ...record, current_check: { status: current.status, reasons: current.reasons } };
}

export function operationalResponse(record) {
  return { identity: record.identity, duplicate: record.duplicate ?? false, state: record.state, decision: record.decision, current_check: record.current_check ?? null, signature: null, submission: 'unavailable', finality: 'unavailable' };
}

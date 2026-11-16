import { LIMITS, hex, requireThat } from './core.mjs';

export function parseMessage(input) {
  const bytes = Buffer.from(input);
  requireThat(bytes.length > 0 && bytes.length <= LIMITS.messageBytes, 'MESSAGE_SIZE');
  let position = 0;
  function take(length) {
    requireThat(length >= 0 && position + length <= bytes.length, 'MESSAGE_TRUNCATED');
    const value = bytes.subarray(position, position + length);
    position += length;
    return value;
  }
  const byte = () => take(1)[0];
  function count(maximum) {
    let value = 0;
    let width = 0;
    while (true) {
      const next = byte();
      requireThat(width < 3 && (width < 2 || next <= 3), 'SHORTVEC_OVERFLOW');
      value += (next & 127) * 2 ** (7 * width);
      width++;
      if (!(next & 128)) break;
    }
    requireThat(width === 1 || value >= 2 ** (7 * (width - 1)), 'SHORTVEC_NONCANONICAL');
    requireThat(value <= maximum, 'MESSAGE_COUNT_LIMIT');
    return value;
  }
  let format = 'legacy';
  if (bytes[0] & 128) {
    requireThat(byte() === 128, 'UNSUPPORTED_MESSAGE_VERSION');
    format = 'v0';
  }
  const requiredSignatures = byte();
  const readonlySigned = byte();
  const readonlyUnsigned = byte();
  const staticCount = count(LIMITS.accounts);
  requireThat(requiredSignatures >= 1 && requiredSignatures <= staticCount && readonlySigned < requiredSignatures && readonlyUnsigned <= staticCount - requiredSignatures, 'MESSAGE_HEADER');
  requireThat(1 + 64 * requiredSignatures + bytes.length <= 1232, 'TRANSACTION_PACKET_SIZE');
  const accounts = Array.from({ length: staticCount }, (_, index) => ({ address: hex(take(32)), signer: index < requiredSignatures, writable: index < requiredSignatures ? index < requiredSignatures - readonlySigned : index < staticCount - readonlyUnsigned, source: 'static' }));
  requireThat(new Set(accounts.map(account => account.address)).size === accounts.length, 'DUPLICATE_ACCOUNT');
  const blockhash = hex(take(32));
  const instructionCount = count(LIMITS.instructions);
  requireThat(instructionCount > 0, 'EMPTY_INSTRUCTIONS');
  const instructions = Array.from({ length: instructionCount }, () => {
    const programIndex = byte();
    const indices = [...take(count(LIMITS.accounts))];
    const data = hex(take(count(LIMITS.messageBytes)));
    return { programIndex, indices, data };
  });
  const lookups = [];
  if (format === 'v0') {
    const lookupCount = count(LIMITS.lookups);
    for (let index = 0; index < lookupCount; index++) {
      const address = hex(take(32));
      const writable = [...take(count(LIMITS.accounts))];
      const readonly = [...take(count(LIMITS.accounts))];
      requireThat(writable.length + readonly.length > 0 && new Set([...writable, ...readonly]).size === writable.length + readonly.length, 'INVALID_LOOKUP_INDICES');
      lookups.push({ address, writable, readonly });
    }
    requireThat(new Set(lookups.map(table => table.address)).size === lookups.length, 'DUPLICATE_LOOKUP');
  }
  requireThat(position === bytes.length, 'MESSAGE_TRAILING_BYTES');
  const loadedCount = lookups.reduce((total, table) => total + table.writable.length + table.readonly.length, 0);
  const accountCount = accounts.length + loadedCount;
  requireThat(accountCount <= LIMITS.accounts, 'MESSAGE_COUNT_LIMIT');
  for (const instruction of instructions) {
    requireThat(instruction.programIndex < staticCount && instruction.indices.every(index => index < accountCount), 'ACCOUNT_INDEX');
    const program = accounts[instruction.programIndex];
    requireThat(!program.signer && !program.writable, 'PROGRAM_PRIVILEGES');
  }
  return { format, requiredSignatures, accounts, blockhash, instructions, lookups, loadedCount, complete: loadedCount === 0 };
}

export function resolveAccounts(parsed, tables) {
  requireThat(tables.length === parsed.lookups.length, 'LOOKUP_EVIDENCE_MISMATCH');
  const writable = [];
  const readonly = [];
  for (const lookup of parsed.lookups) {
    const table = tables.find(value => value.address === lookup.address);
    requireThat(table, 'LOOKUP_UNRESOLVED');
    for (const [indices, target, isWritable] of [[lookup.writable, writable, true], [lookup.readonly, readonly, false]]) {
      for (const index of indices) {
        requireThat(index < table.addresses.length, 'LOOKUP_INDEX');
        target.push({ address: table.addresses[index], signer: false, writable: isWritable, source: lookup.address, lookupIndex: index });
      }
    }
  }
  const accounts = [...parsed.accounts, ...writable, ...readonly];
  requireThat(new Set(accounts.map(account => account.address)).size === accounts.length, 'DUPLICATE_ACCOUNT');
  return { ...parsed, accounts, complete: true };
}

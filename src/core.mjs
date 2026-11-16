import { createHash } from 'node:crypto';

export class SignerError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

export function requireThat(condition, code) {
  if (!condition) throw new SignerError(code);
}

export const LIMITS = Object.freeze({ inputBytes: 65536, messageBytes: 1232, accounts: 64, instructions: 8, lookups: 4, decisions: 10000, audit: 50000, pages: 16384, pageSize: 4096, busyMs: 250, inputMs: 2000 });
export const POLICY = Object.freeze({ version: 'setl8-sign-m1-v1', release: 'development-source-only', sdk: '0.1.0-dev.4', profile: 'setl8-sdk-dev-v1', runtime: '2c70883ac805f02844530cab5989a98f769ef73e', operationalSigning: 'unavailable', formats: ['legacy', 'v0'], maxCompute: 1400000, ...LIMITS });

export function canonical(value) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') {
    requireThat(Number.isSafeInteger(value), 'INVALID_INTEGER');
    return String(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  requireThat(value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype, 'INVALID_JSON_VALUE');
  return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
}

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
export const digestObject = value => sha256(canonical(value));
export const POLICY_HASH = digestObject(POLICY);
export const hex = bytes => Buffer.from(bytes).toString('hex');

export function exactFields(value, required, optional = []) {
  requireThat(value && typeof value === 'object' && !Array.isArray(value), 'INVALID_OBJECT');
  requireThat(required.every(key => Object.hasOwn(value, key)) && Object.keys(value).every(key => required.includes(key) || optional.includes(key)), 'INVALID_FIELDS');
}

export function fixedHex(value, length) {
  requireThat(typeof value === 'string' && value.length === length * 2 && /^[0-9a-f]+$/.test(value), 'INVALID_HEX');
  return value;
}

export function decimal(value, maximum = (1n << 64n) - 1n, minimum = 0n) {
  requireThat(typeof value === 'string' && /^(0|[1-9][0-9]{0,19})$/.test(value), 'INVALID_DECIMAL');
  const integer = BigInt(value);
  requireThat(integer >= minimum && integer <= maximum, 'INTEGER_RANGE');
  return integer;
}

export function parseJson(bytes) {
  requireThat(bytes.length <= LIMITS.inputBytes, 'INPUT_TOO_LARGE');
  let source;
  try { source = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { throw new SignerError('INVALID_UTF8'); }
  let position = 0;
  let tokens = 0;
  const whitespace = () => { while (/[\t\n\r ]/.test(source[position] ?? '\u0000')) position++; };
  function readString() {
    const match = /^"(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/.exec(source.slice(position));
    requireThat(match, 'INVALID_JSON');
    position += match[0].length;
    return JSON.parse(match[0]);
  }
  function readValue(depth) {
    requireThat(depth <= 16 && ++tokens <= 4096, 'JSON_COMPLEXITY');
    whitespace();
    const character = source[position];
    if (character === '"') return readString();
    if (character === '{' || character === '[') {
      position++;
      const object = character === '{';
      const result = object ? {} : [];
      const close = object ? '}' : ']';
      whitespace();
      if (source[position] === close) { position++; return result; }
      while (true) {
        whitespace();
        if (object) {
          const key = readString();
          requireThat(!Object.hasOwn(result, key) && !['__proto__', 'constructor', 'prototype'].includes(key), 'DUPLICATE_OR_UNSAFE_FIELD');
          whitespace();
          requireThat(source[position++] === ':', 'INVALID_JSON');
          result[key] = readValue(depth + 1);
        } else result.push(readValue(depth + 1));
        whitespace();
        const separator = source[position++];
        if (separator === close) return result;
        requireThat(separator === ',', 'INVALID_JSON');
      }
    }
    const match = /^(?:true|false|null|-?(?:0|[1-9][0-9]*))/.exec(source.slice(position));
    requireThat(match, 'INVALID_JSON');
    position += match[0].length;
    const value = JSON.parse(match[0]);
    requireThat(typeof value !== 'number' || Number.isSafeInteger(value), 'INVALID_INTEGER');
    return value;
  }
  const value = readValue(0);
  whitespace();
  requireThat(position === source.length, 'TRAILING_JSON');
  return value;
}

export function validateRequest(input) {
  exactFields(input, ['version', 'backend_instance', 'account', 'work_id', 'attempt_id', 'lease_epoch', 'holder', 'message_base64', 'message_sha256', 'last_valid_block_height']);
  requireThat(input.version === 'setl8-sign-request-v1', 'REQUEST_VERSION');
  for (const name of ['backend_instance', 'holder']) requireThat(typeof input[name] === 'string' && /^[A-Za-z0-9._:-]{1,96}$/.test(input[name]), 'INVALID_IDENTITY');
  fixedHex(input.account, 32);
  fixedHex(input.message_sha256, 32);
  for (const name of ['work_id', 'attempt_id', 'lease_epoch']) decimal(input[name], (1n << 63n) - 1n, 1n);
  decimal(input.last_valid_block_height);
  requireThat(typeof input.message_base64 === 'string' && input.message_base64.length <= 1644 && input.message_base64.length > 0, 'MESSAGE_ENCODING');
  const message = Buffer.from(input.message_base64, 'base64');
  requireThat(message.toString('base64') === input.message_base64 && message.length <= LIMITS.messageBytes, 'MESSAGE_ENCODING');
  const request = JSON.parse(canonical(input));
  const identity = digestObject({ domain: 'setl8-sign-identity-v1', backend_instance: request.backend_instance, account: request.account, work_id: request.work_id, attempt_id: request.attempt_id });
  return { request, message, identity, requestHash: digestObject(request), messageHash: sha256(message) };
}

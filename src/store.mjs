import { DatabaseSync } from 'node:sqlite';
import { closeSync, constants, existsSync, fstatSync, lstatSync, mkdirSync, openSync, realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPublicKey, verify } from 'node:crypto';
import { LIMITS, SignerError, canonical, digestObject, fixedHex, requireThat, validateRequest } from './core.mjs';

const ZERO = '0'.repeat(64);
const APPLICATION = 1397504083;
const SCHEMA = `
CREATE TABLE metadata(version INTEGER NOT NULL, mode TEXT NOT NULL CHECK(mode IN ('operational','fixture'))) STRICT;
CREATE TABLE decisions(identity TEXT PRIMARY KEY, request_hash TEXT NOT NULL, context_hash TEXT NOT NULL, policy_hash TEXT NOT NULL, message_hash TEXT NOT NULL, request_json TEXT NOT NULL, context_json TEXT NOT NULL, decision_json TEXT NOT NULL, created_at_ms INTEGER NOT NULL) STRICT;
CREATE TABLE signatures(identity TEXT PRIMARY KEY REFERENCES decisions(identity), public_key TEXT NOT NULL, signature TEXT NOT NULL, message_hash TEXT NOT NULL, context_hash TEXT NOT NULL) STRICT;
CREATE TABLE audit(seq INTEGER PRIMARY KEY, kind TEXT NOT NULL, identity TEXT NOT NULL, payload_json TEXT NOT NULL, previous_hash TEXT NOT NULL, event_hash TEXT NOT NULL UNIQUE) STRICT;
CREATE INDEX audit_identity ON audit(identity,seq);
CREATE UNIQUE INDEX one_lifecycle_event ON audit(identity,kind) WHERE kind IN ('DECISION','SIGNING_STARTED','FIXTURE_SIGNATURE','RECOVERY_REQUIRED');
`;

export class Store {
  constructor(directory, { mode = 'operational', create = false, readOnly = false, limits = {} } = {}) {
    this.readOnly = readOnly;
    this.mode = mode;
    this.limits = { ...LIMITS, ...limits };
    for (const key of Object.keys(limits)) requireThat(['decisions', 'audit', 'pages'].includes(key) && Number.isSafeInteger(limits[key]) && limits[key] >= 1 && limits[key] <= LIMITS[key], 'INVALID_STORAGE_LIMIT');
    const target = resolve(directory);
    const root = realpathSync(fileURLToPath(new URL('../', import.meta.url)));
    requireThat(target.startsWith(root + '/'), 'DATA_DIRECTORY_ISOLATION');
    const parent = realpathSync(dirname(target));
    requireThat(parent === root || parent.startsWith(root + '/'), 'DATA_DIRECTORY_ISOLATION');
    if (!existsSync(target) && create) mkdirSync(target, { mode: 0o700 });
    const directoryInfo = lstatSync(target);
    requireThat(directoryInfo.isDirectory() && !directoryInfo.isSymbolicLink() && directoryInfo.uid === process.getuid() && (directoryInfo.mode & 0o077) === 0, 'DATA_DIRECTORY_PERMISSIONS');
    const realDirectory = realpathSync(target);
    requireThat(realDirectory.startsWith(root + '/'), 'DATA_DIRECTORY_ISOLATION');
    this.path = resolve(realDirectory, 'signer.sqlite');
    const fresh = !existsSync(this.path);
    requireThat(!fresh || (create && !readOnly), 'STORE_NOT_INITIALIZED');
    if (fresh) {
      const descriptor = openSync(this.path, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW, 0o600);
      closeSync(descriptor);
    }
    const descriptor = openSync(this.path, constants.O_RDONLY | constants.O_NOFOLLOW);
    const info = fstatSync(descriptor);
    closeSync(descriptor);
    requireThat(info.isFile() && info.nlink === 1 && info.uid === process.getuid() && (info.mode & 0o077) === 0 && info.size <= LIMITS.pages * LIMITS.pageSize, 'STORE_FILE_POLICY');
    for (const suffix of ['-journal', '-wal', '-shm']) {
      const sidecar = this.path + suffix;
      if (existsSync(sidecar)) {
        const sidecarInfo = lstatSync(sidecar);
        requireThat(sidecarInfo.isFile() && !sidecarInfo.isSymbolicLink() && sidecarInfo.nlink === 1 && sidecarInfo.uid === process.getuid() && (sidecarInfo.mode & 0o077) === 0 && sidecarInfo.size <= LIMITS.pages * LIMITS.pageSize, 'STORE_SIDECAR_POLICY');
      }
    }
    try {
      this.db = new DatabaseSync(this.path, { readOnly, enableForeignKeyConstraints: true, enableDoubleQuotedStringLiterals: false, allowExtension: false });
      this.db.exec(`PRAGMA busy_timeout=${LIMITS.busyMs}; PRAGMA trusted_schema=OFF;`);
      if (fresh) {
        this.db.exec(`PRAGMA page_size=${LIMITS.pageSize}; PRAGMA application_id=${APPLICATION}; PRAGMA user_version=1; PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; PRAGMA fullfsync=ON; BEGIN IMMEDIATE;`);
        this.db.exec(SCHEMA);
        this.db.prepare('INSERT INTO metadata VALUES(1,?)').run(mode);
        for (const table of ['metadata', 'decisions', 'signatures', 'audit']) {
          for (const operation of ['UPDATE', 'DELETE']) this.db.exec(`CREATE TRIGGER immutable_${table}_${operation.toLowerCase()} BEFORE ${operation} ON ${table} BEGIN SELECT RAISE(ABORT,'immutable history'); END;`);
        }
        this.db.exec('COMMIT;');
      }
      requireThat(this.db.prepare('PRAGMA application_id').get().application_id === APPLICATION && this.db.prepare('PRAGMA user_version').get().user_version === 1, 'STORE_SCHEMA');
      const metadata = this.db.prepare('SELECT * FROM metadata').all();
      requireThat(metadata.length === 1 && metadata[0].version === 1 && metadata[0].mode === mode, 'STORE_MODE_MISMATCH');
      if (!readOnly) this.db.exec(`PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; PRAGMA fullfsync=ON; PRAGMA max_page_count=${this.limits.pages};`);
      else this.db.exec('PRAGMA query_only=ON;');
      this.verify();
    } catch (error) {
      this.close();
      throw error;
    }
  }

  close() {
    if (this.db?.isOpen) this.db.close();
  }

  atomic(action) {
    requireThat(!this.readOnly, 'READ_ONLY_STORE');
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      this.verify(undefined, true);
      const result = action();
      requireThat(!(result instanceof Promise), 'ASYNC_STORAGE_TRANSACTION');
      this.db.exec('COMMIT;');
      return result;
    } catch (error) {
      if (this.db.isTransaction) this.db.exec('ROLLBACK;');
      throw error;
    }
  }

  append(kind, identity, data) {
    requireThat(this.db.isTransaction && !this.readOnly, 'TRANSACTION_REQUIRED');
    const previous = this.db.prepare('SELECT seq,event_hash FROM audit ORDER BY seq DESC LIMIT 1').get();
    const seq = (previous?.seq ?? 0) + 1;
    requireThat(seq <= this.limits.audit, 'AUDIT_CAPACITY');
    const payload = { data, recorded_at_ms: Date.now() };
    const previousHash = previous?.event_hash ?? ZERO;
    const eventHash = digestObject({ domain: 'setl8-sign-audit-v1', seq, kind, identity, payload, previous_hash: previousHash });
    const payloadJson = canonical(payload);
    requireThat(Buffer.byteLength(payloadJson) <= LIMITS.inputBytes * 4, 'AUDIT_PAYLOAD_LIMIT');
    this.db.prepare('INSERT INTO audit VALUES(?,?,?,?,?,?)').run(seq, kind, identity, payloadJson, previousHash, eventHash);
    return eventHash;
  }

  state(identity) {
    const row = this.db.prepare("SELECT kind FROM audit WHERE identity=? AND kind IN ('DECISION','SIGNING_STARTED','FIXTURE_SIGNATURE','RECOVERY_REQUIRED') ORDER BY seq DESC LIMIT 1").get(identity);
    return row?.kind ?? null;
  }

  stopped() {
    return this.db.prepare("SELECT kind FROM audit WHERE kind IN ('ADMISSION_STOP','ADMISSION_RESUME') ORDER BY seq DESC LIMIT 1").get()?.kind === 'ADMISSION_STOP';
  }

  setStopped(stopped) {
    return this.atomic(() => {
      if (this.stopped() !== stopped) this.append(stopped ? 'ADMISSION_STOP' : 'ADMISSION_RESUME', '', { scope: 'local-admission-only', signatures_revoked: false });
      return { admission: stopped ? 'stopped' : 'open', signing_enabled: false, ...this.tip() };
    });
  }

  tip() {
    const row = this.db.prepare('SELECT seq,event_hash FROM audit ORDER BY seq DESC LIMIT 1').get();
    return { audit_sequence: row?.seq ?? 0, audit_tip: row?.event_hash ?? ZERO };
  }

  record(validated, context, decision) {
    const contextHash = digestObject(context);
    const outcome = this.atomic(() => {
      requireThat(!this.stopped(), 'ADMISSION_STOPPED');
      const existing = this.db.prepare('SELECT * FROM decisions WHERE identity=?').get(validated.identity);
      if (existing) {
        if (existing.request_hash !== validated.requestHash || existing.context_hash !== contextHash || existing.policy_hash !== decision.policy_sha256) {
          const fingerprint = digestObject({ request: validated.requestHash, context: contextHash, policy: decision.policy_sha256 });
          const prior = this.db.prepare("SELECT payload_json FROM audit WHERE identity=? AND kind='CONFLICT'").all(validated.identity);
          if (prior.length < 16 && !prior.some(row => JSON.parse(row.payload_json).data.fingerprint === fingerprint)) this.append('CONFLICT', validated.identity, { fingerprint });
          return { conflict: true };
        }
        return { duplicate: true };
      }
      requireThat(this.db.prepare('SELECT count(*) AS count FROM decisions').get().count < this.limits.decisions, 'DECISION_CAPACITY');
      if (decision.status === 'fixture_approved') {
        const reserved = this.db.prepare("SELECT identity FROM decisions WHERE json_extract(request_json,'$.account')=? AND json_extract(decision_json,'$.status')='fixture_approved' LIMIT 1").get(validated.request.account);
        if (reserved) decision = { ...decision, status: 'refused', reasons: ['ACCOUNT_RECONCILIATION_REQUIRED'] };
      }
      const row = { identity: validated.identity, request_hash: validated.requestHash, context_hash: contextHash, policy_hash: decision.policy_sha256, message_hash: validated.messageHash, request_json: canonical(validated.request), context_json: canonical(context), decision_json: canonical(decision), created_at_ms: Date.now() };
      requireThat(Buffer.byteLength(row.context_json) <= LIMITS.inputBytes && Buffer.byteLength(row.decision_json) <= LIMITS.inputBytes, 'DECISION_SIZE');
      this.db.prepare('INSERT INTO decisions VALUES(?,?,?,?,?,?,?,?,?)').run(...Object.values(row));
      this.append('DECISION', row.identity, { row_sha256: digestObject(row) });
      return { duplicate: false };
    });
    if (outcome.conflict) throw new SignerError('IDENTITY_CONFLICT');
    return { ...this.get(validated.identity), duplicate: outcome.duplicate };
  }

  get(identity) {
    fixedHex(identity, 32);
    const row = this.db.prepare('SELECT * FROM decisions WHERE identity=?').get(identity);
    requireThat(row, 'DECISION_NOT_FOUND');
    return { identity, request: JSON.parse(row.request_json), context: JSON.parse(row.context_json), decision: JSON.parse(row.decision_json), state: this.state(identity), created_at_ms: row.created_at_ms };
  }

  startSigning(identity) {
    this.atomic(() => {
      requireThat(this.mode === 'fixture' && !this.stopped(), 'FIXTURE_SIGNING_DISABLED');
      const record = this.get(identity);
      requireThat(record.decision.status === 'fixture_approved' && record.state === 'DECISION', 'RECONCILIATION_REQUIRED');
      this.append('SIGNING_STARTED', identity, { message_sha256: record.decision.message_sha256, context_sha256: record.decision.context_sha256 });
    });
  }

  commitSignature(identity, signature, publicKey) {
    return this.atomic(() => {
      requireThat(this.mode === 'fixture' && this.state(identity) === 'SIGNING_STARTED', 'SIGNATURE_STATE');
      const record = this.get(identity);
      const value = { identity, public_key: fixedHex(publicKey, 32), signature: fixedHex(signature, 64), message_hash: record.decision.message_sha256, context_hash: record.decision.context_sha256 };
      requireThat(publicKey === record.context.origin.evaluator && verifySignature(record.request, value), 'SIGNATURE_VERIFICATION');
      this.db.prepare('INSERT INTO signatures VALUES(?,?,?,?,?)').run(...Object.values(value));
      this.append('FIXTURE_SIGNATURE', identity, { row_sha256: digestObject(value) });
      return { stored: true, signature_released: false };
    });
  }

  fixtureSignature(identity) {
    requireThat(this.mode === 'fixture', 'FIXTURE_ONLY');
    const row = this.db.prepare('SELECT * FROM signatures WHERE identity=?').get(identity);
    requireThat(row && this.state(identity) === 'FIXTURE_SIGNATURE', 'SIGNATURE_UNAVAILABLE');
    return { ...row, authority: 'disposable-synthetic-fixture-only' };
  }

  recover() {
    return this.atomic(() => {
      const rows = this.db.prepare("SELECT identity FROM audit WHERE kind='SIGNING_STARTED' AND identity NOT IN (SELECT identity FROM audit WHERE kind IN ('FIXTURE_SIGNATURE','RECOVERY_REQUIRED'))").all();
      for (const row of rows) this.append('RECOVERY_REQUIRED', row.identity, { disposition: 'signature-creation-unknown', automatic_resign: false, submission: 'not-performed-by-this-process' });
      return { pending_marked_unknown: rows.length, ...this.tip() };
    });
  }

  list(after = '', limit = 25) {
    requireThat(after === '' || /^[0-9a-f]{64}$/.test(after), 'INVALID_CURSOR');
    requireThat(Number.isSafeInteger(limit) && limit >= 1 && limit <= 100, 'PAGE_LIMIT');
    return this.db.prepare('SELECT identity,message_hash,decision_json,created_at_ms FROM decisions WHERE identity>? ORDER BY identity LIMIT ?').all(after, limit).map(row => ({ identity: row.identity, message_sha256: row.message_hash, status: JSON.parse(row.decision_json).status, created_at_ms: row.created_at_ms, state: this.state(row.identity) }));
  }

  audit(after = 0, limit = 25) {
    requireThat(Number.isSafeInteger(after) && after >= 0 && Number.isSafeInteger(limit) && limit >= 1 && limit <= 100, 'PAGE_LIMIT');
    return this.db.prepare('SELECT * FROM audit WHERE seq>? ORDER BY seq LIMIT ?').all(after, limit).map(row => ({ ...row, payload: JSON.parse(row.payload_json), payload_json: undefined })).map(({ payload_json, ...row }) => row);
  }

  verify(anchor, insideTransaction = false) {
    if (!insideTransaction) this.db.exec('BEGIN;');
    try {
      requireThat(this.db.prepare('PRAGMA quick_check').all().every(row => row.quick_check === 'ok'), 'SQLITE_INTEGRITY');
      requireThat(this.db.prepare('PRAGMA page_count').get().page_count <= this.limits.pages, 'STORE_CAPACITY');
      const decisions = this.db.prepare('SELECT * FROM decisions').all();
      const signatures = this.db.prepare('SELECT * FROM signatures').all();
      const audit = this.db.prepare('SELECT * FROM audit ORDER BY seq').all();
      requireThat(decisions.length <= this.limits.decisions && audit.length <= this.limits.audit, 'STORE_CAPACITY');
      const decisionMap = new Map(decisions.map(row => [row.identity, row]));
      const signatureMap = new Map(signatures.map(row => [row.identity, row]));
      const states = new Map();
      let previousHash = ZERO;
      for (const [index, row] of audit.entries()) {
        const payload = JSON.parse(row.payload_json);
        requireThat(row.seq === index + 1 && row.previous_hash === previousHash && row.payload_json === canonical(payload) && row.event_hash === digestObject({ domain: 'setl8-sign-audit-v1', seq: row.seq, kind: row.kind, identity: row.identity, payload, previous_hash: previousHash }), 'AUDIT_INTEGRITY');
        const state = states.get(row.identity);
        if (row.kind === 'DECISION') {
          const decision = decisionMap.get(row.identity);
          requireThat(!state && decision && payload.data.row_sha256 === digestObject({ ...decision }), 'DECISION_INTEGRITY');
          const validated = validateRequest(JSON.parse(decision.request_json));
          const result = JSON.parse(decision.decision_json);
          requireThat(validated.identity === decision.identity && validated.requestHash === decision.request_hash && validated.messageHash === decision.message_hash && digestObject(JSON.parse(decision.context_json)) === decision.context_hash && result.context_sha256 === decision.context_hash && result.message_sha256 === decision.message_hash && result.policy_sha256 === decision.policy_hash, 'DECISION_INTEGRITY');
          requireThat(this.mode === 'fixture' || (result.status === 'unavailable' && result.signing_enabled === false), 'OPERATIONAL_AUTHORITY_VIOLATION');
          states.set(row.identity, row.kind);
        } else if (row.kind === 'SIGNING_STARTED') {
          const decision = decisionMap.get(row.identity);
          requireThat(this.mode === 'fixture' && state === 'DECISION' && JSON.parse(decision.decision_json).status === 'fixture_approved' && payload.data.message_sha256 === decision.message_hash && payload.data.context_sha256 === decision.context_hash, 'SIGNING_STATE_INTEGRITY');
          states.set(row.identity, row.kind);
        } else if (row.kind === 'FIXTURE_SIGNATURE') {
          const signature = signatureMap.get(row.identity);
          const decision = decisionMap.get(row.identity);
          requireThat(this.mode === 'fixture' && state === 'SIGNING_STARTED' && signature && payload.data.row_sha256 === digestObject({ ...signature }) && signature.message_hash === decision.message_hash && signature.context_hash === decision.context_hash && signature.public_key === JSON.parse(decision.context_json).origin.evaluator && verifySignature(JSON.parse(decision.request_json), signature), 'SIGNATURE_INTEGRITY');
          states.set(row.identity, row.kind);
        } else if (row.kind === 'RECOVERY_REQUIRED') {
          requireThat(state === 'SIGNING_STARTED', 'RECOVERY_STATE_INTEGRITY');
          states.set(row.identity, row.kind);
        } else if (row.kind === 'CONFLICT') requireThat(Boolean(state), 'CONFLICT_STATE_INTEGRITY');
        else requireThat(['ADMISSION_STOP', 'ADMISSION_RESUME'].includes(row.kind) && row.identity === '', 'AUDIT_EVENT_KIND');
        previousHash = row.event_hash;
      }
      requireThat(decisions.every(row => states.has(row.identity)) && signatures.every(row => states.get(row.identity) === 'FIXTURE_SIGNATURE'), 'AUDIT_COVERAGE');
      if (anchor !== undefined) requireThat(fixedHex(anchor, 32) === previousHash, 'AUDIT_ANCHOR_MISMATCH');
      const result = { integrity: 'ok', mode: this.mode, decisions: decisions.length, fixture_signatures: signatures.length, admission: this.stopped() ? 'stopped' : 'open', ...this.tip() };
      if (!insideTransaction) this.db.exec('COMMIT;');
      return result;
    } catch (error) {
      if (!insideTransaction && this.db.isTransaction) this.db.exec('ROLLBACK;');
      throw error;
    }
  }
}

export function verifySignature(request, value) {
  const publicKey = createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(value.public_key, 'hex')]), format: 'der', type: 'spki' });
  return verify(null, Buffer.from(request.message_base64, 'base64'), publicKey, Buffer.from(value.signature, 'hex'));
}

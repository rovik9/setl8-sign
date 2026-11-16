import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonical, digestObject, requireThat, sha256 } from '../src/core.mjs';
import { loadSdk } from '../src/sdk.mjs';

export const ROOT = fileURLToPath(new URL('../', import.meta.url));
export const M2_ROOT = resolve(ROOT, 'm2');
export const BACKEND = resolve(ROOT, '../setl8-back');
export const RUST_BINARY = resolve(M2_ROOT, 'rust/target/debug/setl8-sign-fixture-bridge');
export const readJson = path => JSON.parse(readFileSync(path, 'utf8'));

export function verifyPreservation() {
  const original = readJson(resolve(M2_ROOT, 'evidence/m1-preservation-before.json'));
  for (const [path, hash] of Object.entries(original.files)) requireThat(sha256(readFileSync(resolve(ROOT, path))) === hash, 'M1_PRESERVATION_FAILED');
  return { files: Object.keys(original.files).length, unchanged: true, original_manifest_sha256: digestObject(original) };
}

export async function verifyDependencies() {
  const loaded = await loadSdk();
  const evidence = readJson(resolve(M2_ROOT, 'dependency-evidence.json'));
  requireThat(evidence.sdk_evidence_hash === loaded.evidenceHash, 'M2_SDK_EVIDENCE_CHANGED');
  for (const [path, hash] of Object.entries(evidence.files)) requireThat(sha256(readFileSync(resolve(BACKEND, path))) === hash, 'M2_COMPILER_DEPENDENCY_CHANGED');
  const imported = '.deps/setl8-sdk-0.1.0-dev.4/';
  const pin = readJson(resolve(BACKEND, 'interfaces/sdk-pin.json'));
  const currentPaths = [];
  function walk(directory) {
    for (const entry of readdirSync(resolve(BACKEND, imported, directory), { withFileTypes: true })) {
      const path = `${directory}/${entry.name}`;
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile() && (path.endsWith('.rs') || path.endsWith('Cargo.toml'))) {
        currentPaths.push(imported + path);
        const hash = sha256(readFileSync(resolve(BACKEND, imported, path)));
        requireThat(pin.files[path] === hash && sha256(readFileSync(resolve(ROOT, '../setl8-sdk', path))) === hash, 'M2_ACCEPTED_SDK_COPIES_DIFFER');
      }
    }
  }
  walk('crates/setl8-sdk/src');
  walk('crates/setl8-sdk/vendor/journal-types/src');
  const expectedPaths = Object.keys(evidence.files).filter(path => path.includes('/src/')).filter(path => path.startsWith(imported));
  requireThat(canonical(currentPaths.sort()) === canonical(expectedPaths.sort()), 'M2_COMPILER_SOURCE_SET_CHANGED');
  const workspace = readFileSync(resolve(BACKEND, 'Cargo.toml'), 'utf8');
  const packageSection = workspace.split('[workspace.package]')[1].split('\n[')[0].trim();
  const inherited = workspace.split('[workspace.dependencies]')[1].split('\n[')[0].split('\n').filter(line => /^(anyhow|serde|serde_json|sha2|hex|setl8-sdk)\s*=/.test(line)).join('\n');
  requireThat(packageSection === evidence.backend_workspace_package && inherited === evidence.backend_selected_inherited_dependencies, 'M2_RELEVANT_WORKSPACE_CONTRACT_CHANGED');
  return { loaded, files: Object.keys(evidence.files).length, evidence_sha256: digestObject(evidence) };
}

export function rustInputs() {
  return Object.fromEntries(['rust/Cargo.toml', 'rust/Cargo.lock', 'rust/rust-toolchain.toml', 'rust/src/main.rs'].map(path => [path, sha256(readFileSync(resolve(M2_ROOT, path)))]));
}

export function verifyBuild(dependencies) {
  const build = readJson(resolve(M2_ROOT, 'evidence/build.json'));
  requireThat(build.dependency_evidence_sha256 === dependencies.evidence_sha256 && canonical(build.rust_inputs) === canonical(rustInputs()) && sha256(readFileSync(RUST_BINARY)) === build.binary_sha256, 'M2_VERIFIED_BUILD_REQUIRED');
  return build;
}

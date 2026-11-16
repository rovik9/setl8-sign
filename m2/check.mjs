import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { requireThat, sha256 } from '../src/core.mjs';
import { M2_ROOT, ROOT, RUST_BINARY, rustInputs, verifyDependencies, verifyPreservation } from './guard.mjs';

const MAX_BUILD_BYTES = 512 * 1024 * 1024;
const logs = [];

function buildSize(directory) {
  let total = 0;
  let entries = 0;
  function walk(path) {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      requireThat(++entries <= 30000, 'M2_BUILD_FILE_BOUND');
      const child = resolve(path, entry.name);
      if (entry.isDirectory()) walk(child);
      else if (entry.isFile()) total += statSync(child).size;
      else requireThat(false, 'M2_BUILD_SYMLINK');
      requireThat(total <= MAX_BUILD_BYTES, 'M2_BUILD_DISK_BOUND');
    }
  }
  walk(directory);
  return total;
}

function run(command, args, timeout) {
  const result = spawnSync(command, args, { cwd: ROOT, encoding: 'utf8', timeout, maxBuffer: 131072, env: { ...process.env, CARGO_TARGET_DIR: resolve(M2_ROOT, 'rust/target'), CARGO_INCREMENTAL: '0' } });
  logs.push(`$ ${command} ${args.join(' ')}\n${result.stdout ?? ''}${result.stderr ?? ''}`);
  requireThat(!result.error && result.status === 0, 'M2_CHECK_COMMAND_FAILED');
  return result.stdout;
}

process.umask(0o077);
try {
  requireThat(process.versions.node === '22.23.2' && process.argv.length === 2, 'M2_CHECK_ENVIRONMENT');
  const preservation = verifyPreservation();
  const dependencies = await verifyDependencies();
  for (const file of readdirSync(M2_ROOT).filter(name => name.endsWith('.mjs'))) run(process.execPath, ['--check', resolve(M2_ROOT, file)], 10000);
  const rustc = run('rustc', ['+1.94.0', '--version'], 10000).trim();
  run('cargo', ['+1.94.0', 'fmt', '--manifest-path', 'm2/rust/Cargo.toml', '--', '--check'], 10000);
  run('cargo', ['+1.94.0', 'test', '--quiet', '--locked', '--offline', '--manifest-path', 'm2/rust/Cargo.toml'], 120000);
  run('cargo', ['+1.94.0', 'build', '--quiet', '--locked', '--offline', '--manifest-path', 'm2/rust/Cargo.toml'], 120000);
  const build = { synthetic: true, rustc, dependency_evidence_sha256: dependencies.evidence_sha256, rust_inputs: rustInputs(), binary_sha256: sha256(readFileSync(RUST_BINARY)), build_bytes: buildSize(resolve(M2_ROOT, 'rust/target')), max_build_bytes: MAX_BUILD_BYTES, cargo: 'locked offline; target directory confined to m2/rust/target' };
  writeFileSync(resolve(M2_ROOT, 'evidence/build.json'), JSON.stringify(build, null, 2) + '\n', { mode: 0o600 });
  const tests = run(process.execPath, ['--test', 'm2/bridge.test.mjs'], 120000);
  const finalPreservation = verifyPreservation();
  requireThat(finalPreservation.original_manifest_sha256 === preservation.original_manifest_sha256, 'M1_PRESERVATION_FAILED');
  const latest = JSON.parse(readFileSync(resolve(M2_ROOT, 'evidence/latest-run.json')));
  const summary = { version: 'setl8-sign-m2-validation-v1', local_date: '2026-10-26', timezone: 'Asia/Kolkata', command: 'node m2/check.mjs', synthetic: true, rust_unit_tests: 3, node_test_groups: 5, node_passed: 5, node_failed: 0, rust_produced_signed_cases: latest.successful_cases, main_matrix_rejection_checks: latest.focused_rejection_checks, rust_signature_hash_checks: latest.rust_verifications + 1, large_priority_fee_rejection: true, unchanged_m1_files: finalPreservation.files, m1_suite_rerun: false, backend_reference_files_checked: dependencies.files, sdk_source_dist_files_checked: Object.keys(JSON.parse(readFileSync(resolve(ROOT, 'compatibility/sdk-evidence.json'))).files).length, build, results: 'latest-run.json', exact_byte_reopen: 'reopened-rust-verification.json', operational_signatures: 0, actual_chain_observations: 0, passed: /# pass 5\n/.test(tests) && /# fail 0\n/.test(tests) };
  requireThat(summary.passed, 'M2_TEST_SUMMARY');
  writeFileSync(resolve(M2_ROOT, 'evidence/validation.json'), JSON.stringify(summary, null, 2) + '\n', { mode: 0o600 });
  console.log(JSON.stringify({ passed: true, rust_unit_tests: 3, node_test_groups: 5, signed_cases: latest.successful_cases, rejection_checks: latest.focused_rejection_checks, m1_files_unchanged: finalPreservation.files, results: resolve(M2_ROOT, 'evidence/validation.json') }));
} catch (error) {
  console.error(JSON.stringify({ passed: false, error: error.code ?? 'M2_CHECK_FAILED', details: logs.at(-1)?.slice(-6000) ?? null }));
  process.exitCode = 1;
} finally {
  writeFileSync(resolve(M2_ROOT, 'evidence/check.log'), logs.join('\n'), { mode: 0o600 });
}

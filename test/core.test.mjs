import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import {
  exitCodes,
  normalizePlatform,
  preflightDependencies,
  createSarifResult,
  createExecutionError
} from '../src/core.mjs';
import { main } from '../src/cli.mjs';

function captureMain(args) {
  const logs = [];
  const errors = [];
  const code = main(args, {
    log: value => logs.push(String(value)),
    error: value => errors.push(String(value))
  });
  return { code, logs, errors };
}

test('normalizes supported platforms', () => {
  assert.equal(normalizePlatform('win32'), 'windows');
  assert.equal(normalizePlatform('linux'), 'linux');
  assert.equal(normalizePlatform('darwin'), 'macos');
});

test('CLI help succeeds', () => {
  const result = captureMain(['--help']);
  assert.equal(result.code, exitCodes.success);
  assert.match(result.logs[0], /OALint/);
});

test('run rejects missing required options', () => {
  const result = captureMain(['run', '--check', 'winccoa.example']);
  assert.equal(result.code, exitCodes.invalidConfig);
  assert.match(result.errors[0], /--check and --project/);
});

test('run reports unknown check as execution error', () => {
  const result = captureMain(['run', '--check', 'winccoa.example', '--project', '.']);
  assert.equal(result.code, exitCodes.executionError);
  assert.match(result.errors[0], /not registered/);
});

test('file dependency is reported before execution', () => {
  const missing = join(tmpdir(), 'oalint-definitely-missing-dependency');
  assert.equal(existsSync(missing), false);
  const report = preflightDependencies([{
    id: 'fixture',
    kind: 'file',
    path: missing,
    remediation: 'Install the fixture tool'
  }], 'linux');
  assert.equal(report.ok, false);
  assert.equal(report.missing[0].remediation, 'Install the fixture tool');
});

test('SARIF result uses schema version 2.1.0', () => {
  const sarif = createSarifResult('winccoa.example', []);
  assert.equal(sarif.version, '2.1.0');
  assert.equal(sarif.runs[0].properties.checkId, 'winccoa.example');
});

test('execution error separates tool failure from source findings', () => {
  const error = createExecutionError('missing-tool', 'Tool not found', 'Install it');
  assert.equal(error.status, 'execution-error');
  assert.equal(error.code, 'missing-tool');
});

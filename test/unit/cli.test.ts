import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main, parseArgs } from '../../src/cli.js';
import { exitCodes } from '../../src/core.js';

function capture(args: string[]) {
  const logs: string[] = [];
  const errors: string[] = [];
  const code = main(args, {
    log: message => logs.push(message),
    error: message => errors.push(message)
  });
  return { code, logs, errors };
}

test('parses options', () => {
  assert.deepEqual(parseArgs(['run', '--check', 'winccoa.example', '--project', '.']), {
    command: 'run',
    options: { check: 'winccoa.example', project: '.' }
  });
});

test('help succeeds', () => {
  const result = capture(['--help']);
  assert.equal(result.code, exitCodes.success);
  assert.match(result.logs[0], /OALint/);
});

test('list returns no checks for empty directory', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-cli-'));
  const result = capture(['list', '--checks-dir', root]);
  assert.equal(result.code, exitCodes.success);
  assert.match(result.logs[0], /No OALint checks/);
});

test('run rejects missing project', () => {
  const result = capture(['run', '--check', 'winccoa.example']);
  assert.equal(result.code, exitCodes.invalidConfig);
  assert.match(result.errors[0], /--check and --project/);
});

test('init creates a manifest', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-init-'));
  const result = capture(['init', '--template', 'npm', '--out', root]);
  assert.equal(result.code, exitCodes.success);
  assert.equal(fs.existsSync(path.join(root, 'manifest.json')), true);
});

test('unknown schema fails configuration validation', () => {
  const result = capture(['schema', '--check', 'unknown']);
  assert.equal(result.code, exitCodes.invalidConfig);
  assert.match(result.errors[0], /Unknown schema/);
});

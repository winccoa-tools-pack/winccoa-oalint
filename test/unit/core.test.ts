import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import {
  createOalintResult,
  createSarifResult,
  discoverCheckManifests,
  normalizePlatform,
  preflightDependencies
} from '../../src/core.js';
import type { CheckManifest } from '../../src/types.js';

const manifest: CheckManifest = {
  id: 'winccoa.example',
  name: 'Example',
  version: '1.0.0',
  runner: 'executable',
  entryPoint: 'example',
  platforms: ['windows', 'linux', 'docker'],
  outputs: ['sarif', 'json']
};

test('normalizes platforms', () => {
  assert.equal(normalizePlatform('win32'), 'windows');
  assert.equal(normalizePlatform('linux'), 'linux');
  assert.equal(normalizePlatform('darwin'), 'macos');
});

test('discovers manifests recursively', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-'));
  fs.mkdirSync(path.join(root, 'nested'));
  fs.writeFileSync(path.join(root, 'nested', 'manifest.json'), JSON.stringify(manifest));

  const discovered = discoverCheckManifests(root);
  assert.equal(discovered.length, 1);
  assert.equal(discovered[0].id, 'winccoa.example');
});

test('ignores missing checks directory', () => {
  assert.deepEqual(discoverCheckManifests(path.join(os.tmpdir(), 'missing-oalint-checks')), []);
});

test('preflight accepts supported platform', () => {
  assert.equal(preflightDependencies(manifest, 'linux').ok, true);
});

test('preflight rejects unsupported platform', () => {
  const result = preflightDependencies({ ...manifest, platforms: ['windows'] }, 'linux');
  assert.equal(result.ok, false);
  assert.match(result.missing[0], /does not support/);
});

test('normalized result separates findings and metrics', () => {
  const result = createOalintResult(manifest, [{
    ruleId: 'example.rule',
    message: 'Example finding',
    severity: 'warning',
    fingerprint: 'abc'
  }], [{ id: 'complexity', name: 'Complexity', value: 12 }]);
  assert.equal(result.status, 'findings');
  assert.equal(result.findings.length, 1);
  assert.equal(result.metrics[0].value, 12);
});

test('SARIF output contains rule and finding', () => {
  const sarif = createSarifResult(manifest, [{
    ruleId: 'example.rule',
    message: 'Example finding',
    severity: 'warning',
    fingerprint: 'abc'
  }]);
  assert.equal(sarif.version, '2.1.0');
  assert.equal(sarif.runs[0].results.length, 1);
});

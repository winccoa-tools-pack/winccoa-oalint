import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import {
  createOalintResult,
  createSarifResult,
  discoverCheckManifests,
  isCheckManifest,
  normalizePlatform,
  preflightDependencies,
  runnerLabel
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
  assert.equal(normalizePlatform('freebsd'), 'linux');
});

test('validates manifest shape', () => {
  assert.equal(isCheckManifest(manifest), true);
  assert.equal(isCheckManifest(null), false);
  assert.equal(isCheckManifest({}), false);
  assert.equal(isCheckManifest({ id: 'x' }), false);
});

test('discovers manifests recursively', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-'));
  fs.mkdirSync(path.join(root, 'nested'));
  fs.writeFileSync(path.join(root, 'nested', 'manifest.json'), JSON.stringify(manifest));

  const discovered = discoverCheckManifests(root);
  assert.equal(discovered.length, 5);
  assert.equal(discovered.find(check => check.id === 'winccoa.example')?.id, 'winccoa.example');
  assert.equal(discovered.find(check => check.id === 'winccoa.markdown')?.id, 'winccoa.markdown');
  assert.equal(discovered.find(check => check.id === 'winccoa.ctrlppcheck')?.id, 'winccoa.ctrlppcheck');
  assert.equal(discovered[0].id, 'winccoa.ctrlppcheck');
});

test('missing checks directory still exposes built-in checks', () => {
  const discovered = discoverCheckManifests(path.join(os.tmpdir(), 'missing-oalint-checks'));
  assert.deepEqual(discovered.map(check => check.id), ['winccoa.ctrlppcheck', 'winccoa.directories', 'winccoa.markdown', 'winccoa.pictures']);
});

test('ignores malformed JSON and invalid manifests', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-invalid-'));
  fs.writeFileSync(path.join(root, 'manifest.json'), '{ invalid');
  fs.mkdirSync(path.join(root, 'nested'));
  fs.writeFileSync(path.join(root, 'nested', 'manifest.json'), JSON.stringify({ id: 'only-id' }));

  assert.deepEqual(discoverCheckManifests(root).map(check => check.id), ['winccoa.ctrlppcheck', 'winccoa.directories', 'winccoa.markdown', 'winccoa.pictures']);
});

test('sorts discovered manifests by id', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-sort-'));
  fs.writeFileSync(path.join(root, 'manifest.json'), JSON.stringify({ ...manifest, id: 'z.last' }));
  fs.mkdirSync(path.join(root, 'nested'));
  fs.writeFileSync(path.join(root, 'nested', 'manifest.json'), JSON.stringify({ ...manifest, id: 'a.first' }));

  assert.deepEqual(discoverCheckManifests(root).map(check => check.id), ['a.first', 'winccoa.ctrlppcheck', 'winccoa.directories', 'winccoa.markdown', 'winccoa.pictures', 'z.last']);
});

test('preflight accepts supported platform', () => {
  assert.equal(preflightDependencies(manifest, 'linux').ok, true);
});

test('preflight rejects unsupported platform', () => {
  const result = preflightDependencies({ ...manifest, platforms: ['windows'] }, 'linux');
  assert.equal(result.ok, false);
  assert.match(result.missing[0], /does not support/);
});

test('preflight reports missing file dependency', () => {
  const missing = path.join(os.tmpdir(), 'oalint-missing-tool');
  const result = preflightDependencies({
    ...manifest,
    dependencies: [{
      id: 'tool',
      kind: 'file',
      minimum: '1',
      path: missing,
      remediation: 'Install tool'
    }]
  }, 'linux');

  assert.equal(result.ok, false);
  assert.match(result.missing[0], /was not found/);
  assert.match(result.missing[0], /Install tool/);
});

test('normalized success result has zero findings', () => {
  const result = createOalintResult(manifest, [], [], Date.now());
  assert.equal(result.status, 'success');
  assert.equal(result.findings.length, 0);
  assert.equal(result.metrics.length, 0);
  assert.equal(result.execution.durationMs >= 0, true);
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

test('SARIF output contains stable tool provenance and run properties', () => {
  const sarif = createSarifResult(manifest, [{
    ruleId: 'example.rule',
    message: 'Example finding',
    severity: 'warning',
    fingerprint: 'abc'
  }], {
    platform: 'linux',
    durationMs: 42,
    runner: 'executable',
    entryPoint: 'example-check'
  });
  assert.equal(sarif.version, '2.1.0');
  assert.equal(sarif.runs[0].tool.driver.informationUri, 'https://github.com/winccoa-tools-pack/winccoa-oalint');
  assert.deepEqual(sarif.runs[0].properties, {
    checkId: manifest.id,
    checkVersion: manifest.version,
    schemaVersion: '1.0',
    platform: 'linux',
    durationMs: 42,
    runner: 'executable',
    entryPoint: 'example-check'
  });
  assert.equal(sarif.runs[0].results.length, 1);
});

test('SARIF output covers severity, locations and fixes', () => {
  const sarif = createSarifResult(manifest, [
    {
      ruleId: 'example.error',
      message: 'Error',
      severity: 'error',
      fingerprint: 'error-id',
      locations: [{ uri: 'Test/a.ctl', startLine: 12, startColumn: 2, endLine: 12, endColumn: 20 }],
      fixes: ['Apply fix']
    },
    {
      ruleId: 'example.note',
      message: 'Note',
      severity: 'note',
      fingerprint: 'note-id'
    }
  ]);

  assert.equal(sarif.runs[0].results[0].level, 'error');
  assert.equal(sarif.runs[0].results[0].locations[0].physicalLocation.region.startLine, 12);
  assert.equal(sarif.runs[0].results[0].fixes[0].description.text, 'Apply fix');
  assert.equal(sarif.runs[0].results[1].level, 'note');
  assert.equal(sarif.runs[0].tool.driver.rules.length, 2);
});

test('runnerLabel returns runner type', () => {
  assert.equal(runnerLabel('python'), 'python');
});

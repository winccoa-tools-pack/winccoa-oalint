import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import {
  ConfigFileError,
  createOalintResult,
  createOalintRunResult,
  createSarifResult,
  createSarifExportResult,
  createSarifRunResult,
  discoverCheckManifests,
  filterExcludedFindings,
  isOalintConfig,
  isCheckManifest,
  loadOalintConfig,
  normalizePlatform,
  preflightDependencies,
  runnerLabel,
} from '../../src/core.js';
import type { CheckManifest } from '../../src/types.js';

const manifest: CheckManifest = {
  id: 'winccoa.example',
  name: 'Example',
  version: '1.0.0',
  runner: 'executable',
  entryPoint: 'example',
  platforms: ['windows', 'linux', 'docker'],
  outputs: ['sarif', 'json'],
};

test('normalizes platforms', () => {
  assert.equal(normalizePlatform('win32'), 'windows');
  assert.equal(normalizePlatform('linux'), 'linux');
  assert.equal(normalizePlatform('darwin'), 'macos');
  assert.equal(normalizePlatform('freebsd'), 'linux');
});

test('validates manifest shape', () => {
  assert.equal(isCheckManifest(manifest), true);
  assert.equal(isCheckManifest({ ...manifest, workingDirectory: 'checks', env: { OALINT_MODE: 'ci' } }), true);
  assert.equal(isCheckManifest({ ...manifest, workingDirectory: '' }), false);
  assert.equal(isCheckManifest({ ...manifest, env: { OALINT_MODE: 1 } }), false);
  assert.equal(isCheckManifest(null), false);
  assert.equal(isCheckManifest({}), false);
  assert.equal(isCheckManifest({ id: 'x' }), false);
});

test('validates and loads public OALint configuration', (t) => {
  const config = {
    $schema: 'https://winccoa-tools-pack.github.io/winccoa-oalint/schemas/v1/config.schema.json',
    version: 1,
    checks: ['winccoa.markdown'],
    exclude: ['Test/fixtures/**'],
    outputs: ['sarif', 'json'],
  };
  assert.equal(isOalintConfig(config), true);
  assert.equal(isOalintConfig({ version: 2, checks: [] }), false);
  assert.equal(isOalintConfig({ version: 1, checks: ['dup', 'dup'] }), false);
  assert.equal(isOalintConfig({ ...config, extra: true }), false);
  assert.equal(isOalintConfig({ ...config, checkOptions: { 'winccoa.markdown': { ignore: ['node_modules'] } } }), true);
  assert.equal(isOalintConfig({ ...config, checkOptions: { 'winccoa.pictures': { maxBytes: 10 } } }), false);
  assert.equal(isOalintConfig({ ...config, checkOptions: { 'winccoa.markdown': null } }), false);

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-config-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'oalint.json');
  fs.writeFileSync(file, JSON.stringify(config));
  assert.deepEqual(loadOalintConfig(file), config);
  assert.throws(() => loadOalintConfig(path.join(root, 'missing.json')), ConfigFileError);
  fs.writeFileSync(file, '{ invalid json');
  assert.throws(() => loadOalintConfig(file), ConfigFileError);
});

test('discovers manifests recursively', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-'));
  fs.mkdirSync(path.join(root, 'nested'));
  fs.writeFileSync(path.join(root, 'nested', 'manifest.json'), JSON.stringify(manifest));

  const discovered = discoverCheckManifests(root);
  assert.equal(discovered.length, 8);
  assert.equal(discovered.find((check) => check.id === 'winccoa.example')?.id, 'winccoa.example');
  assert.equal(discovered.find((check) => check.id === 'winccoa.markdown')?.id, 'winccoa.markdown');
  assert.equal(discovered.find((check) => check.id === 'winccoa.ctrlppcheck')?.id, 'winccoa.ctrlppcheck');
  assert.equal(discovered[0].id, 'winccoa.ctrlppcheck');
});

test('missing checks directory still exposes built-in checks', () => {
  const discovered = discoverCheckManifests(path.join(os.tmpdir(), 'missing-oalint-checks'));
  assert.deepEqual(
    discovered.map((check) => check.id),
    [
      'winccoa.ctrlppcheck',
      'winccoa.directories',
      'winccoa.markdown',
      'winccoa.overloaded-files',
      'winccoa.pictures',
      'winccoa.script-library',
      'winccoa.syntax-check',
    ],
  );
});

test('ignores malformed JSON and invalid manifests', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-invalid-'));
  fs.writeFileSync(path.join(root, 'manifest.json'), '{ invalid');
  fs.mkdirSync(path.join(root, 'nested'));
  fs.writeFileSync(path.join(root, 'nested', 'manifest.json'), JSON.stringify({ id: 'only-id' }));

  assert.deepEqual(
    discoverCheckManifests(root).map((check) => check.id),
    [
      'winccoa.ctrlppcheck',
      'winccoa.directories',
      'winccoa.markdown',
      'winccoa.overloaded-files',
      'winccoa.pictures',
      'winccoa.script-library',
      'winccoa.syntax-check',
    ],
  );
});

test('sorts discovered manifests by id', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-sort-'));
  fs.writeFileSync(path.join(root, 'manifest.json'), JSON.stringify({ ...manifest, id: 'z.last' }));
  fs.mkdirSync(path.join(root, 'nested'));
  fs.writeFileSync(path.join(root, 'nested', 'manifest.json'), JSON.stringify({ ...manifest, id: 'a.first' }));

  assert.deepEqual(
    discoverCheckManifests(root).map((check) => check.id),
    [
      'a.first',
      'winccoa.ctrlppcheck',
      'winccoa.directories',
      'winccoa.markdown',
      'winccoa.overloaded-files',
      'winccoa.pictures',
      'winccoa.script-library',
      'winccoa.syntax-check',
      'z.last',
    ],
  );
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
  const result = preflightDependencies(
    {
      ...manifest,
      dependencies: [
        {
          id: 'tool',
          kind: 'file',
          minimum: '1',
          path: missing,
          remediation: 'Install tool',
        },
      ],
    },
    'linux',
  );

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
  const result = createOalintResult(
    manifest,
    [
      {
        ruleId: 'example.rule',
        message: 'Example finding',
        severity: 'warning',
        fingerprint: 'abc',
      },
    ],
    [{ id: 'complexity', name: 'Complexity', value: 12 }],
  );
  assert.equal(result.status, 'findings');
  assert.equal(result.findings.length, 1);
  assert.equal(result.metrics[0].value, 12);
});

test('configured runs aggregate results and SARIF runs', () => {
  const first = createOalintResult(manifest, [
    {
      ruleId: 'example.rule',
      message: 'Example finding',
      severity: 'warning',
      fingerprint: 'example-fingerprint',
    },
  ]);
  const secondManifest = { ...manifest, id: 'winccoa.second' };
  const second = createOalintResult(secondManifest);
  const report = createOalintRunResult([first, second]);
  assert.equal(report.status, 'findings');
  assert.deepEqual(report.summary, { checkCount: 2, findingCount: 1, errorCount: 0 });

  const sarif = createSarifRunResult([
    { manifest, result: first },
    { manifest: secondManifest, result: second },
  ]);
  assert.equal(sarif.runs.length, 2);
  assert.equal(sarif.runs[0].properties.checkId, manifest.id);
  assert.equal(sarif.runs[1].properties.checkId, secondManifest.id);
});

test('exports normalized single and batch JSON as SARIF', () => {
  const first = createOalintResult(manifest, [], [], Date.now());
  const secondManifest = { ...manifest, id: 'winccoa.second' };
  const second = createOalintResult(secondManifest, [], [], Date.now());
  const batch = createOalintRunResult([first, second]);

  const sarif = createSarifExportResult(batch);
  assert.equal((sarif as { runs: Array<{ properties: { checkId: string } }> }).runs.length, 2);

  const single = createSarifExportResult(first);
  assert.equal(
    (single as { runs: Array<{ properties: { checkId: string } }> }).runs[0].properties.checkId,
    manifest.id,
  );
});

test('configured excludes filter matching located findings and retain unlocated findings', () => {
  const findings = [
    {
      ruleId: 'excluded.rule',
      message: 'Excluded file',
      severity: 'warning' as const,
      fingerprint: 'excluded',
      locations: [{ uri: 'Test/fixtures/a.ctl', startLine: 1 }],
    },
    {
      ruleId: 'encoded.rule',
      message: 'URI-escaped source path',
      severity: 'warning' as const,
      fingerprint: 'encoded',
      locations: [{ uri: 'Test/with%20space/a.ctl', startLine: 1 }],
    },
    {
      ruleId: 'included.rule',
      message: 'Included file',
      severity: 'warning' as const,
      fingerprint: 'included',
      locations: [{ uri: 'src/a.ctl', startLine: 1 }],
    },
    { ruleId: 'global.rule', message: 'No source path', severity: 'warning' as const, fingerprint: 'global' },
  ];
  assert.deepEqual(
    filterExcludedFindings(findings, ['Test/fixtures/**', 'Test/with space/**']).map(({ ruleId }) => ruleId),
    ['included.rule', 'global.rule'],
  );
});

test('SARIF output contains stable tool provenance and run properties', () => {
  const sarif = createSarifResult(
    manifest,
    [
      {
        ruleId: 'example.rule',
        message: 'Example finding',
        severity: 'warning',
        fingerprint: 'abc',
      },
    ],
    {
      platform: 'linux',
      durationMs: 42,
      runner: 'executable',
      entryPoint: 'example-check',
    },
  );
  assert.equal(sarif.version, '2.1.0');
  assert.equal(sarif.runs[0].tool.driver.informationUri, 'https://github.com/winccoa-tools-pack/winccoa-oalint');
  assert.deepEqual(sarif.runs[0].properties, {
    checkId: manifest.id,
    checkVersion: manifest.version,
    schemaVersion: '1.0',
    platform: 'linux',
    durationMs: 42,
    runner: 'executable',
    entryPoint: 'example-check',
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
      helpUri: 'https://example.com/rules/error',
      locations: [{ uri: 'Test/a.ctl', startLine: 12, startColumn: 2, endLine: 12, endColumn: 20 }],
      fixes: ['Apply fix'],
    },
    {
      ruleId: 'example.note',
      message: 'Note',
      severity: 'note',
      fingerprint: 'note-id',
    },
  ]);

  assert.equal(sarif.runs[0].results[0].level, 'error');
  assert.equal(sarif.runs[0].results[0].locations[0].physicalLocation.region.startLine, 12);
  assert.deepEqual(sarif.runs[0].results[0].properties?.suggestedFixes, ['Apply fix']);
  assert.equal('fixes' in sarif.runs[0].results[0], false);
  assert.equal(sarif.runs[0].results[1].level, 'note');
  assert.equal(sarif.runs[0].tool.driver.rules.length, 2);
  assert.equal(sarif.runs[0].tool.driver.rules[0].helpUri, 'https://example.com/rules/error');
  assert.equal('helpUri' in sarif.runs[0].tool.driver.rules[1], false);
});

test('runnerLabel returns runner type', () => {
  assert.equal(runnerLabel('python'), 'python');
});

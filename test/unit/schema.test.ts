import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';

const schemasDir = path.resolve(process.cwd(), 'schemas');

function loadSchema(name: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(path.join(schemasDir, name), 'utf8')) as Record<string, unknown>;
}

const ajv = new Ajv2020({ strict: false, allErrors: true });
for (const name of fs.readdirSync(schemasDir).filter(file => file.endsWith('.schema.json'))) {
  ajv.addSchema(loadSchema(name));
}

function validateSchema(name: string, value: unknown): boolean {
  const schema = loadSchema(name);
  const $id = schema.$id;
  if (typeof $id !== 'string') return false;
  const validate = ajv.getSchema($id);
  if (!validate) throw new Error(`Schema not registered: ${$id}`);
  return validate(value) as boolean;
}

test('check manifest schema accepts a valid manifest', () => {
  assert.equal(validateSchema('check-manifest.schema.json', {
    id: 'winccoa.example',
    name: 'Example',
    version: '1.0.0',
    runner: 'executable',
    entryPoint: 'example-check',
    platforms: ['windows', 'linux', 'docker'],
    outputs: ['sarif', 'json'],
  }), true);

  assert.equal(validateSchema('check-manifest.schema.json', { id: 'missing-fields' }), false);
});

test('runner manifest schema accepts valid runners', () => {
  assert.equal(validateSchema('runner-manifest.schema.json', {
    id: 'winccoa.shell.windows',
    type: 'shell',
    platforms: ['windows'],
    timeoutMs: 120000,
    workingDirectory: 'project',
    environment: { OALINT_MODE: 'ci' },
    commands: { windows: 'example.ps1', linux: 'example.sh' },
  }), true);

  assert.equal(validateSchema('runner-manifest.schema.json', { id: 'invalid', type: 'unknown', platforms: [], timeoutMs: 0, commands: {} }), false);
});

test('finding, metric and execution-error schemas separate states', () => {
  assert.equal(validateSchema('finding.schema.json', {
    ruleId: 'example.rule',
    message: 'Example finding',
    severity: 'warning',
    fingerprint: 'example-rule-fingerprint',
  }), true);

  assert.equal(validateSchema('metric.schema.json', { id: 'complexity', name: 'Complexity', value: 12, unit: 'ccn' }), true);
  assert.equal(validateSchema('metric.schema.json', { id: 'invalid', name: 'Invalid' }), false);

  assert.equal(validateSchema('execution-error.schema.json', {
    code: 'execution-error',
    message: 'Native tool failed',
    remediation: 'Review the tool logs',
  }), true);
  assert.equal(validateSchema('execution-error.schema.json', { code: 'unknown', message: '' }), false);
});

test('configuration schema accepts and rejects public config', () => {
  assert.equal(validateSchema('config.schema.json', {
    version: 1,
    checks: ['winccoa.ctrlppcheck', 'winccoa.markdown'],
    exclude: ['Test/fixtures/**'],
    outputs: ['sarif', 'json'],
  }), true);

  assert.equal(validateSchema('config.schema.json', { version: 2, checks: [] }), false);
});

test('golden result validates against public result schema', () => {
  const result = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'examples/golden-result.json'), 'utf8'));

  assert.equal(validateSchema('result.schema.json', result), true);
});

test('golden SARIF is structurally stable', () => {
  const report = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'examples/golden-result.sarif'), 'utf8'));

  assert.equal(report.version, '2.1.0');
  assert.equal(report.runs[0].tool.driver.name, 'OALint');
  assert.equal(report.runs[0].results[0].ruleId, 'winccoa.example.invalid-value');
  assert.equal(report.runs[0].results[0].fingerprints.oalintV1.length > 0, true);
});

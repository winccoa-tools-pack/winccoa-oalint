import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';

const schemasDir = path.resolve(process.cwd(), 'schemas');
const schemaBaseUrl = 'https://winccoa-tools-pack.github.io/winccoa-oalint/schemas/v1';

function loadSchema(name: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(path.join(schemasDir, name), 'utf8')) as Record<string, unknown>;
}

const ajv = new Ajv2020({ strict: false, allErrors: true });
const schemaNames = fs.readdirSync(schemasDir).filter((file) => file.endsWith('.schema.json'));
for (const name of schemaNames) {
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

test('public schema IDs use the versioned URL and publish workflow', () => {
  for (const name of schemaNames) {
    const schema = loadSchema(name);
    assert.equal(schema.$schema, 'https://json-schema.org/draft/2020-12/schema');
    assert.equal(schema.$id, `${schemaBaseUrl}/${name}`);
  }

  const workflow = fs.readFileSync(path.resolve(process.cwd(), '.github/workflows/publish-schemas.yml'), 'utf8');
  assert.match(workflow, /_site\/schemas\/v1/);
  assert.match(workflow, /actions\/deploy-pages@v\d+/);
});

test('check manifest schema accepts a valid manifest', () => {
  assert.equal(
    validateSchema('check-manifest.schema.json', {
      $schema: `${schemaBaseUrl}/check-manifest.schema.json`,
      id: 'winccoa.example',
      name: 'Example',
      version: '1.0.0',
      runner: 'executable',
      entryPoint: 'example-check',
      workingDirectory: 'checks',
      env: { OALINT_MODE: 'ci' },
      platforms: ['windows', 'linux', 'docker'],
      outputs: ['sarif', 'json'],
    }),
    true,
  );

  assert.equal(
    validateSchema('check-manifest.schema.json', {
      id: 'winccoa.docker-example',
      name: 'Docker Example',
      version: '1.0.0',
      runner: 'docker',
      entryPoint: 'node /workspace/check.js',
      docker: { image: 'node:26-alpine', workspace: '/workspace', args: ['--network', 'none'] },
      platforms: ['linux', 'docker'],
      outputs: ['sarif', 'json'],
    }),
    true,
  );
  assert.equal(validateSchema('check-manifest.schema.json', { id: 'missing-fields' }), false);
  assert.equal(
    validateSchema('check-manifest.schema.json', {
      id: 'winccoa.bad-env',
      name: 'Bad env',
      version: '1.0.0',
      runner: 'executable',
      entryPoint: 'example-check',
      env: { OALINT_MODE: 1 },
      platforms: ['windows'],
      outputs: ['json'],
    }),
    false,
  );
  assert.equal(validateSchema('platform.schema.json', 'windows'), true);
  assert.equal(validateSchema('platform.schema.json', 'solaris'), false);
});

test('all check templates validate against the public manifest schema', () => {
  const validate = ajv.getSchema(`${schemaBaseUrl}/check-manifest.schema.json`);
  assert.ok(validate);

  for (const template of ['check-npm', 'check-python', 'check-executable', 'check-ctrl']) {
    const manifest = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), `templates/${template}/manifest.json`), 'utf8'),
    );
    assert.equal(validate(manifest), true, `${template}: ${ajv.errorsText(validate.errors)}`);
  }
});

test('runner manifest schema accepts valid runners', () => {
  assert.equal(
    validateSchema('runner-manifest.schema.json', {
      id: 'winccoa.shell.windows',
      type: 'shell',
      platforms: ['windows'],
      timeoutMs: 120000,
      workingDirectory: 'project',
      environment: { OALINT_MODE: 'ci' },
      commands: { windows: 'example.ps1', linux: 'example.sh' },
    }),
    true,
  );

  assert.equal(
    validateSchema('runner-manifest.schema.json', {
      id: 'invalid',
      type: 'unknown',
      platforms: [],
      timeoutMs: 0,
      commands: {},
    }),
    false,
  );
});

test('finding, metric and execution-error schemas separate states', () => {
  assert.equal(
    validateSchema('finding.schema.json', {
      ruleId: 'example.rule',
      message: 'Example finding',
      severity: 'warning',
      fingerprint: 'example-rule-fingerprint',
    }),
    true,
  );

  assert.equal(
    validateSchema('metric.schema.json', { id: 'complexity', name: 'Complexity', value: 12, unit: 'ccn' }),
    true,
  );
  assert.equal(validateSchema('metric.schema.json', { id: 'invalid', name: 'Invalid' }), false);

  assert.equal(
    validateSchema('execution-error.schema.json', {
      code: 'execution-error',
      message: 'Native tool failed',
      remediation: 'Review the tool logs',
    }),
    true,
  );
  assert.equal(validateSchema('execution-error.schema.json', { code: 'unknown', message: '' }), false);
});

test('configuration schema accepts and rejects public config', () => {
  assert.equal(
    validateSchema('config.schema.json', {
      $schema: `${schemaBaseUrl}/config.schema.json`,
      version: 1,
      checks: ['winccoa.ctrlppcheck', 'winccoa.markdown'],
      exclude: ['Test/fixtures/**'],
      outputs: ['sarif', 'json'],
    }),
    true,
  );

  assert.equal(validateSchema('config.schema.json', { version: 2, checks: [] }), false);
  assert.equal(validateSchema('config.schema.json', {
    version: 1,
    checks: ['winccoa.pictures'],
    checkOptions: { 'winccoa.pictures': { maxBytes: 2097152, extensions: ['png'] } },
  }), true);
  assert.equal(validateSchema('config.schema.json', {
    version: 1,
    checks: ['winccoa.pictures'],
    checkOptions: { 'winccoa.pictures': null },
  }), false);

  const example = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'examples/oalint.json'), 'utf8'));
  assert.equal(validateSchema('config.schema.json', example), true);
});

test('golden result validates against public result schema', () => {
  const result = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'examples/golden-result.json'), 'utf8'));

  assert.equal(validateSchema('result.schema.json', result), true);
  assert.equal(result.$schema, `${schemaBaseUrl}/result.schema.json`);
});

test('configured run result schema validates batches of normalized results', () => {
  const result = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'examples/golden-result.json'), 'utf8'));
  assert.equal(
    validateSchema('run-result.schema.json', {
      $schema: `${schemaBaseUrl}/run-result.schema.json`,
      schemaVersion: '1.0',
      status: 'findings',
      results: [result],
      summary: { checkCount: 1, findingCount: 1, errorCount: 0 },
    }),
    true,
  );
  assert.equal(
    validateSchema('run-result.schema.json', {
      $schema: `${schemaBaseUrl}/run-result.schema.json`,
      schemaVersion: '1.0',
      status: 'findings',
      results: [result],
      summary: { checkCount: -1, findingCount: 1, errorCount: 0 },
    }),
    false,
  );
});

test('golden SARIF is structurally stable', () => {
  const report = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'examples/golden-result.sarif'), 'utf8'));

  assert.equal(report.version, '2.1.0');
  assert.equal(report.runs[0].tool.driver.name, 'OALint');
  assert.equal(report.runs[0].tool.driver.informationUri, 'https://github.com/winccoa-tools-pack/winccoa-oalint');
  assert.deepEqual(report.runs[0].properties, {
    checkId: 'winccoa.example',
    checkVersion: '1.0.0',
    schemaVersion: '1.0',
    platform: 'linux',
    durationMs: 42,
    runner: 'executable',
    entryPoint: 'example-check',
  });
  assert.equal(report.runs[0].results[0].ruleId, 'winccoa.example.invalid-value');
  assert.equal(report.runs[0].results[0].fingerprints.oalintV1.length > 0, true);
});

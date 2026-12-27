import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const templates = ['check-npm', 'check-python', 'check-executable', 'check-ctrl'];

test('check templates contain complete manifest files', () => {
  for (const template of templates) {
    const file = path.resolve(process.cwd(), 'templates', template, 'manifest.json');
    assert.equal(fs.existsSync(file), true);

    const manifest = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
    assert.equal(
      manifest.$schema,
      'https://winccoa-tools-pack.github.io/winccoa-oalint/schemas/v1/check-manifest.schema.json'
    );
    assert.equal(typeof manifest.id, 'string');
    assert.equal(typeof manifest.name, 'string');
    assert.equal(typeof manifest.runner, 'string');
    assert.equal(typeof manifest.entryPoint, 'string');
    assert.equal(Array.isArray(manifest.platforms), true);
    assert.equal(Array.isArray(manifest.outputs), true);
  }
});

test('creating-a-check documentation is available', () => {
  const file = path.resolve(process.cwd(), 'docs/creating-a-check.md');
  assert.equal(fs.existsSync(file), true);
  assert.match(fs.readFileSync(file, 'utf8'), /Public check rules/);
});

test('runtime template baselines use Node 26 and Python 3.14', () => {
  const packageJson = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8'));
  const npmTemplate = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'templates/check-npm/manifest.json'), 'utf8'));
  const pythonTemplate = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'templates/check-python/manifest.json'), 'utf8'));
  const workflow = fs.readFileSync(path.resolve(process.cwd(), '.github/workflows/ci.yml'), 'utf8');

  assert.equal(packageJson.engines.node, '>=26');
  assert.equal(npmTemplate.dependencies[0].minimum, '26');
  assert.equal(pythonTemplate.dependencies[0].minimum, '3.14');
  assert.match(workflow, /node-version: 26/);
  assert.match(workflow, /python-version: '3\.14'/);
});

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

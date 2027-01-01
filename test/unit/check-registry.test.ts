import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getBuiltInCheckManifests, getBuiltInCheckModules } from '../../src/checks.js';

test('built-in check modules own their manifests and are discoverable from one registry', () => {
  const modules = getBuiltInCheckModules();
  const manifests = getBuiltInCheckManifests();

  assert.deepEqual(
    modules.map(({ manifest }) => manifest.id),
    [
      'winccoa.markdown',
      'winccoa.ctrlppcheck',
      'winccoa.pictures',
      'winccoa.directories',
      'winccoa.overloaded-files',
      'winccoa.script-library',
      'winccoa.syntax-check',
    ],
  );
  assert.deepEqual(
    manifests.map(({ id }) => id),
    modules.map(({ manifest }) => manifest.id),
  );
  assert.ok(modules.every(({ manifest, run }) => manifest.entryPoint.startsWith('built-in:') === Boolean(run)));

  for (const { manifest } of modules) {
    const checkName = manifest.id.split('.').at(-1);
    assert.ok(checkName);
    assert.equal(fs.existsSync(path.resolve(`src/checks/${checkName}/README.md`)), true);
    assert.equal(fs.existsSync(path.resolve(`test/checks/${checkName}`)), true);
  }
});

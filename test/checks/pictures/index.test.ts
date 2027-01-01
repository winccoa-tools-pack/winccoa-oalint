import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pictureCheck } from '../../../src/checks/pictures/index.js';
import { CheckConfigurationError } from '../../../src/checks/types.js';
import { createDefaultRunnerRegistry } from '../../../src/runner.js';
import { manifest } from '../../../src/checks/pictures/index.js';

test('checks recursive pictures, size boundary and case-insensitive extensions', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-pictures-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const pictures = path.join(root, 'pictures');
  fs.mkdirSync(path.join(pictures, 'nested'), { recursive: true });
  fs.writeFileSync(path.join(pictures, 'allowed.PNG'), '');
  fs.truncateSync(path.join(pictures, 'allowed.PNG'), 1024 * 1024);
  fs.writeFileSync(path.join(pictures, 'nested', 'big #1.xyz'), '');
  fs.truncateSync(path.join(pictures, 'nested', 'big #1.xyz'), 1024 * 1024 + 1);
  fs.writeFileSync(path.join(root, 'ignored.txt'), 'ignored');

  const result = pictureCheck(root);
  assert.equal(result.metrics[0].value, 2);
  assert.deepEqual(result.findings.map((finding) => finding.ruleId), ['pictures.max-size', 'pictures.extension']);
  assert.equal(result.findings[0].locations?.[0].uri, 'pictures/nested/big%20%231.xyz');
  assert.match(result.findings[0].message, /1048577.*1048576/);
  assert.equal(result.findings[0].severity, 'warning');
});

test('supports configured limits and extensions and rejects invalid settings', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-pictures-config-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'pictures'));
  fs.writeFileSync(path.join(root, 'pictures', 'file.CUSTOM'), '12');
  fs.writeFileSync(path.join(root, 'pictures', 'noextension'), '');

  const result = pictureCheck(root, { maxBytes: 1, extensions: ['custom'] });
  assert.deepEqual(result.findings.map((finding) => finding.ruleId), ['pictures.max-size', 'pictures.extension']);
  assert.throws(() => pictureCheck(root, { maxBytes: -1 }), CheckConfigurationError);
  assert.throws(() => pictureCheck(root, { maxBytes: Number.MAX_SAFE_INTEGER + 1 }), CheckConfigurationError);
  assert.throws(() => pictureCheck(root, { extensions: ['png', ''] }), CheckConfigurationError);
  assert.throws(() => pictureCheck(root, { extensions: null }), CheckConfigurationError);
  assert.throws(() => pictureCheck(root, { maxBytes: '1' }), CheckConfigurationError);
  assert.throws(() => pictureCheck(root, { typo: true }), CheckConfigurationError);

  const runner = createDefaultRunnerRegistry();
  const configured = await runner.run(manifest, { cwd: root, checkOptions: { maxBytes: 2, extensions: ['custom'] } });
  assert.equal(configured?.findings.length, 1);
  const invalid = await runner.run(manifest, { cwd: root, checkOptions: { maxBytes: -1 } });
  assert.equal(invalid?.status, 'invalid-config');
});

test('empty scans are distinct from invalid project and pictures paths', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-pictures-empty-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  assert.equal(pictureCheck(root).metrics[0].value, 0);
  assert.throws(() => pictureCheck(path.join(root, 'missing')));
  fs.writeFileSync(path.join(root, 'pictures'), '');
  assert.throws(() => pictureCheck(root), /Pictures path is not a directory/);
});

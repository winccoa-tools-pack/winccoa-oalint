import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { directoryCheck, manifest } from '../../../src/checks/directories/index.js';
import { CheckConfigurationError } from '../../../src/checks/types.js';
import { createDefaultRunnerRegistry } from '../../../src/runner.js';

test('checks recursive directories and exact default count limits', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-directories-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (let index = 0; index < 10; index++) fs.writeFileSync(path.join(root, `file${index}`), '');
  for (let index = 0; index < 5; index++) fs.mkdirSync(path.join(root, `dir${index}`));
  fs.mkdirSync(path.join(root, 'dir0', 'nested #1'));

  const boundary = directoryCheck(root);
  assert.equal(boundary.findings.some((finding) => finding.locations?.[0].uri === '.'), false);
  assert.equal(boundary.metrics[0].value, 7);
  assert.ok(boundary.findings.some((finding) =>
    finding.ruleId === 'directories.empty' && finding.locations?.[0].uri === 'dir0/nested%20%231'));

  fs.writeFileSync(path.join(root, 'file10'), '');
  fs.mkdirSync(path.join(root, 'dir5'));
  const rootFindings = directoryCheck(root).findings.filter((finding) => finding.locations?.[0].uri === '.');
  assert.deepEqual(rootFindings.map((finding) => finding.ruleId),
    ['directories.max-files', 'directories.max-subdirectories']);
  assert.match(rootFindings[0].message, /11.*10/);
  assert.match(rootFindings[1].message, /6.*5/);
  assert.equal(rootFindings[0].fingerprint, 'directories.max-files|.');
  assert.equal(rootFindings[0].severity, 'warning');
});

test('configures limits, directories and excluded subtrees via the generic runner', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-directories-options-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'scripts', 'nested'), { recursive: true });
  fs.mkdirSync(path.join(root, 'scripts', 'ignored', 'nested'), { recursive: true });
  fs.mkdirSync(path.join(root, 'outside'));
  fs.writeFileSync(path.join(root, 'scripts', 'source.ctl'), '');
  fs.writeFileSync(path.join(root, 'scripts', 'nested', 'a.ctl'), '');

  const execution = createDefaultRunnerRegistry().run(manifest, {
    cwd: root,
    checkOptions: {
      directories: ['scripts', 'scripts/nested', 'scripts/ignored/nested'],
      exclude: ['scripts/ignored'],
      maxFiles: 0,
      maxSubdirectories: 0,
      checkEmpty: false,
    },
  });
  assert.equal(execution?.status, 'findings');
  assert.equal(execution?.metrics[0].value, 2);
  assert.deepEqual(execution?.findings.map((finding) => finding.ruleId),
    ['directories.max-files', 'directories.max-subdirectories', 'directories.max-files']);
  assert.equal(execution?.findings.some((finding) => finding.locations?.[0].uri.startsWith('outside')), false);

  const excludedFile = directoryCheck(root, {
    directories: ['scripts'],
    exclude: ['scripts/source.ctl', 'scripts/ignored'],
    maxFiles: 0,
  });
  assert.equal(excludedFile.findings.some((finding) => finding.ruleId === 'directories.max-files' &&
    finding.locations?.[0].uri === 'scripts'), false);
});

test('rejects invalid options and reports unavailable paths as execution errors', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-directories-invalid-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const options of [
    { maxFiles: -1 }, { maxSubdirectories: '5' }, { checkEmpty: null },
    { directories: [] }, { directories: ['../outside'] }, { directories: [root] },
    { exclude: ['.'] }, { unexpected: true },
  ]) {
    assert.throws(() => directoryCheck(root, options), CheckConfigurationError);
  }
  const runner = createDefaultRunnerRegistry();
  assert.equal(runner.run(manifest, { cwd: root, checkOptions: { maxFiles: -1 } })?.status, 'invalid-config');
  assert.equal(runner.run(manifest, { cwd: root, checkOptions: { directories: ['missing'] } })?.status, 'execution-error');
  assert.equal(runner.run(manifest, { cwd: path.join(root, 'missing') })?.status, 'execution-error');
  fs.writeFileSync(path.join(root, 'not-a-directory'), '');
  assert.throws(() => directoryCheck(root, { directories: ['not-a-directory'] }), /not a directory/);
});

test('does not follow symbolic links to directories', { skip: process.platform === 'win32' }, (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-directories-links-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'actual'));
  fs.symlinkSync(root, path.join(root, 'actual', 'loop'), 'dir');
  const result = directoryCheck(root);
  assert.equal(result.metrics[0].value, 2);
  assert.ok(result.findings.some((finding) => finding.ruleId === 'directories.empty' &&
    finding.locations?.[0].uri === 'actual'));
  assert.throws(() => directoryCheck(root, { directories: ['actual/loop'] }), /symbolic link/);
});

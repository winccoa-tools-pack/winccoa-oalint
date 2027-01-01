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
  const scripts = path.join(root, 'scripts');
  fs.mkdirSync(scripts);
  for (let index = 0; index < 10; index++) fs.writeFileSync(path.join(scripts, `file${index}`), '');
  for (let index = 0; index < 5; index++) fs.mkdirSync(path.join(scripts, `dir${index}`));
  fs.mkdirSync(path.join(scripts, 'dir0', 'nested #1'));

  const boundary = directoryCheck(root);
  assert.equal(boundary.findings.some((finding) => finding.locations?.[0].uri === 'scripts'), false);
  assert.equal(boundary.metrics[0].value, 8);
  assert.ok(boundary.findings.some((finding) =>
    finding.ruleId === 'directories.empty' && finding.locations?.[0].uri === 'scripts/dir0/nested%20%231'));

  fs.writeFileSync(path.join(scripts, 'file10'), '');
  fs.mkdirSync(path.join(scripts, 'dir5'));
  const scriptFindings = directoryCheck(root).findings.filter((finding) => finding.locations?.[0].uri === 'scripts');
  assert.deepEqual(scriptFindings.map((finding) => finding.ruleId),
    ['directories.max-files', 'directories.max-subdirectories']);
  assert.match(scriptFindings[0].message, /11.*10/);
  assert.match(scriptFindings[1].message, /6.*5/);
  assert.equal(scriptFindings[0].fingerprint, 'directories.max-files|scripts');
  assert.equal(scriptFindings[0].severity, 'warning');
});

test('validates a representative canonical layout and optional root directories', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-directories-layout-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  assert.deepEqual(directoryCheck(root).findings, []);
  fs.mkdirSync(path.join(root, 'nonstandard'));
  assert.deepEqual(directoryCheck(root).findings.map((finding) => finding.locations?.[0].uri), ['nonstandard']);
  fs.rmdirSync(path.join(root, 'nonstandard'));
  const fixture = path.resolve(process.cwd(), 'test/fixtures/directories/canonical-layout.json');
  const files: string[] = JSON.parse(fs.readFileSync(fixture, 'utf8'));
  for (const file of files) {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, '');
  }
  for (let index = 0; index < 11; index++) fs.writeFileSync(path.join(root, `root${index}`), '');
  const result = directoryCheck(root);
  assert.deepEqual(result.findings, []);
  assert.equal(result.metrics[0].value, 19);
  assert.deepEqual(directoryCheck(root, { directories: ['.'] }).findings, []);

  fs.mkdirSync(path.join(root, '.git'));
  fs.mkdirSync(path.join(root, 'invented #1'));
  const unknown = directoryCheck(root).findings;
  assert.deepEqual(unknown.map((finding) => finding.ruleId), ['directories.unknown-root', 'directories.unknown-root']);
  assert.deepEqual(unknown.map((finding) => finding.locations?.[0].uri), ['.git', 'invented%20%231']);
  assert.equal(unknown[1].fingerprint, 'directories.unknown-root|invented%20%231');
  assert.deepEqual(directoryCheck(root, { directories: ['scripts'], exclude: ['.git'] }).findings
    .map((finding) => finding.locations?.[0].uri), ['invented%20%231']);
});

test('skips the database subtree, including when scanning the project root', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-directories-database-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const database = path.join(root, 'db', 'wincc_oa');
  for (let index = 0; index < 11; index++) {
    fs.mkdirSync(path.join(database, `folder${index}`), { recursive: true });
    fs.writeFileSync(path.join(database, `file${index}`), '');
  }
  assert.deepEqual(directoryCheck(root).findings, []);
  const wholeProject = directoryCheck(root, { directories: ['.'] });
  assert.deepEqual(wholeProject.findings, []);
  assert.equal(wholeProject.metrics[0].value, 2);
  assert.throws(() => directoryCheck(root, { directories: ['db/wincc_oa'] }), CheckConfigurationError);
  assert.throws(() => directoryCheck(root, { directories: ['db/wincc_oa/folder0'] }), CheckConfigurationError);
});

test('exempts the log tree from file limits while applying other rules', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-directories-logs-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const logs = path.join(root, 'log');
  const nested = path.join(logs, 'nested');
  const scripts = path.join(root, 'scripts');
  fs.mkdirSync(nested, { recursive: true });
  fs.mkdirSync(scripts);
  for (let index = 0; index < 11; index++) {
    fs.writeFileSync(path.join(logs, `file${index}`), '');
    fs.writeFileSync(path.join(nested, `file${index}`), '');
    fs.writeFileSync(path.join(scripts, `file${index}`), '');
    if (index < 5) fs.mkdirSync(path.join(logs, `folder${index}`));
  }
  const findings = directoryCheck(root).findings;
  assert.deepEqual(findings.filter((finding) => finding.ruleId === 'directories.max-files')
    .map((finding) => finding.locations?.[0].uri), ['scripts']);
  assert.ok(findings.some((finding) => finding.ruleId === 'directories.max-subdirectories' &&
    finding.locations?.[0].uri === 'log'));
  assert.ok(findings.some((finding) => finding.ruleId === 'directories.empty' &&
    finding.locations?.[0].uri === 'log/folder0'));
  assert.equal(directoryCheck(root, { directories: ['log/nested'], maxFiles: 0 }).findings.length, 0);
});

test('continues to apply generic directory rules to message language directories', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-directories-msg-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (let index = 0; index < 6; index++) {
    const language = path.join(root, 'msg', `language${index}`);
    fs.mkdirSync(language, { recursive: true });
    fs.writeFileSync(path.join(language, 'messages.cat'), '');
  }
  assert.deepEqual(directoryCheck(root).findings.map((finding) => [finding.ruleId, finding.locations?.[0].uri]),
    [['directories.max-subdirectories', 'msg']]);
});

test('checks scripts and libraries as separate logical areas', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-directories-libs-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const scripts = path.join(root, 'scripts');
  const libraries = path.join(scripts, 'libs');
  fs.mkdirSync(libraries, { recursive: true });
  for (let index = 0; index < 6; index++) {
    fs.mkdirSync(path.join(libraries, `lib${index}`));
    if (index < 5) fs.mkdirSync(path.join(scripts, `group${index}`));
  }
  const options = { checkEmpty: false };
  const findings = directoryCheck(root, options).findings;
  assert.deepEqual(findings.map((finding) => [finding.ruleId, finding.locations?.[0].uri]),
    [['directories.max-subdirectories', 'scripts/libs']]);
  assert.deepEqual(directoryCheck(root, { ...options, directories: ['scripts'] }).findings, []);
  assert.deepEqual(directoryCheck(root, { ...options, directories: ['scripts/libs'], maxSubdirectories: 6 }).findings, []);
  assert.deepEqual(directoryCheck(root, { ...options, directories: ['.'] }).findings, findings);
});

test('configures limits, directories and excluded subtrees via the generic runner', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-directories-options-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'scripts', 'nested'), { recursive: true });
  fs.mkdirSync(path.join(root, 'scripts', 'ignored', 'nested'), { recursive: true });
  fs.mkdirSync(path.join(root, 'data'));
  fs.writeFileSync(path.join(root, 'scripts', 'source.ctl'), '');
  fs.writeFileSync(path.join(root, 'scripts', 'nested', 'a.ctl'), '');

  const execution = await createDefaultRunnerRegistry().run(manifest, {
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
  assert.equal(execution?.metrics[0].value, 3);
  assert.deepEqual(execution?.findings.map((finding) => finding.ruleId),
    ['directories.max-files', 'directories.max-subdirectories', 'directories.max-files']);
  assert.equal(execution?.findings.some((finding) => finding.locations?.[0].uri.startsWith('data')), false);

  const excludedFile = directoryCheck(root, {
    directories: ['scripts'],
    exclude: ['scripts/source.ctl', 'scripts/ignored'],
    maxFiles: 0,
  });
  assert.equal(excludedFile.findings.some((finding) => finding.ruleId === 'directories.max-files' &&
    finding.locations?.[0].uri === 'scripts'), false);
});

test('rejects invalid options and reports unavailable paths as execution errors', async (t) => {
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
  assert.equal((await runner.run(manifest, { cwd: root, checkOptions: { maxFiles: -1 } }))?.status, 'invalid-config');
  assert.equal(
    (await runner.run(manifest, { cwd: root, checkOptions: { directories: ['missing'] } }))?.status,
    'execution-error',
  );
  assert.equal((await runner.run(manifest, { cwd: path.join(root, 'missing') }))?.status, 'execution-error');
  fs.writeFileSync(path.join(root, 'not-a-directory'), '');
  assert.throws(() => directoryCheck(root, { directories: ['not-a-directory'] }), /not a directory/);
});

test('does not follow symbolic links to directories', { skip: process.platform === 'win32' }, (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-directories-links-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'scripts'));
  fs.symlinkSync(root, path.join(root, 'scripts', 'loop'), 'dir');
  const result = directoryCheck(root);
  assert.equal(result.metrics[0].value, 2);
  assert.ok(result.findings.some((finding) => finding.ruleId === 'directories.empty' &&
    finding.locations?.[0].uri === 'scripts'));
  assert.throws(() => directoryCheck(root, { directories: ['scripts/loop'] }), /symbolic link/);

  fs.symlinkSync(path.join(root, 'scripts'), path.join(root, 'panels'), 'dir');
  assert.equal(directoryCheck(root).findings.some((finding) => finding.locations?.[0].uri === 'panels'), false);
  assert.throws(() => directoryCheck(root, { directories: ['panels'] }), /symbolic link/);
});

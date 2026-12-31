import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ProjEnvProjectConfig } from '@winccoa-tools-pack/npm-winccoa-core/types/project/ProjEnvProjectConfig';
import { compareProjectFiles, manifest, run } from '../../../src/checks/overloaded-files/index.js';
import { CheckConfigurationError, CheckDependencyError } from '../../../src/checks/types.js';
import { createDefaultRunnerRegistry } from '../../../src/runner.js';

function put(root: string, relative: string): void {
  const file = path.join(root, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '');
}

test('compares project files with subprojects and OA, applying fixed exceptions', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-overloads-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const project = path.join(root, 'project');
  const subProject = path.join(root, 'subproject');
  const oa = path.join(root, 'oa');
  for (const dir of [project, subProject, oa]) fs.mkdirSync(dir);

  for (const file of [
    'scripts/first.ctl', 'scripts/second.ctl', 'scripts/userDrivers.ctl',
    'data/Reporting/Reporting.wsdl', 'config/config', 'log/file.log',
    'db/wincc_oa/file.db', 'data/AddonInformation.json',
  ]) {
    put(project, file);
    put(oa, file);
  }
  put(subProject, 'scripts/first.ctl');
  put(subProject, 'scripts/subproject-only.ctl');
  put(oa, 'scripts/subproject-only.ctl');
  put(project, 'scripts/project-only.ctl');
  put(project, 'db/other/compared.dat');
  put(oa, 'db/other/compared.dat');

  const result = compareProjectFiles(project, oa, [subProject]);
  assert.deepEqual(result.findings.map((item) => item.locations?.[0].uri),
    ['db/other/compared.dat', 'scripts/first.ctl', 'scripts/second.ctl']);
  assert.match(result.findings[1].message, /subproject/);
  assert.match(result.findings[2].message, /WinCC OA/);
  assert.equal(result.findings[1].fingerprint, 'overloaded-files.overridden|scripts/first.ctl');
  assert.equal(result.metrics[0].value, 4);
  assert.throws(() => compareProjectFiles(project, oa, [project]), CheckConfigurationError);
  assert.throws(() => compareProjectFiles(project, oa, [path.join(root, 'missing')]));
});

test('skips nested subproject roots and does not follow project symlinks', { skip: process.platform === 'win32' }, (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-overloads-links-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const project = path.join(root, 'project');
  const subProject = path.join(project, 'subproject');
  const oa = path.join(root, 'oa');
  fs.mkdirSync(subProject, { recursive: true });
  fs.mkdirSync(oa);
  put(subProject, 'scripts/file.ctl');
  put(oa, 'subproject/scripts/file.ctl');
  fs.symlinkSync(subProject, path.join(project, 'linked'), 'dir');
  assert.deepEqual(compareProjectFiles(project, oa, [subProject]).findings, []);
});

test('does not scan an installation nested inside the project', (t) => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-overloads-install-'));
  t.after(() => fs.rmSync(project, { recursive: true, force: true }));
  const installation = path.join(project, 'oa');
  put(installation, 'oa/file.ctl');
  const result = compareProjectFiles(project, installation, []);
  assert.deepEqual(result.findings, []);
  assert.equal(result.metrics[0].value, 0);
});

test('requires a valid project version and an installed WinCC OA version', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-overloads-version-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  assert.throws(() => run({ projectRoot: root }), /--winccoa-version/);
  assert.throws(() => run({ projectRoot: root, winccoaVersion: 'invalid' }), CheckConfigurationError);
  assert.throws(() => run({ projectRoot: root, winccoaVersion: '98.76.543' }), CheckDependencyError);
  const config = path.join(root, 'config', 'config');
  put(root, 'config/config');
  fs.writeFileSync(config, '[general]\n');
  assert.throws(() => run({ projectRoot: root }), CheckConfigurationError);
  fs.writeFileSync(config, '[general]\nproj_version = "98.76.543"\n');
  assert.throws(() => run({ projectRoot: root }), CheckDependencyError);
  assert.throws(() => run({ projectRoot: root, options: { subProjectPaths: 'invalid' } }), CheckConfigurationError);
  assert.throws(() => run({ projectRoot: root, options: { allowedOverrides: [] } }), CheckConfigurationError);
  const execution = await createDefaultRunnerRegistry().run(manifest, { cwd: root });
  assert.equal(execution?.status, 'execution-error');
  assert.equal(execution?.errorCode, 'missing-dependency');
});

test('core config API reads multiple explicit project paths', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-overloads-config-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  put(root, 'config/config');
  const configFile = path.join(root, 'config', 'config');
  fs.writeFileSync(configFile, '[general]\nproj_path = "first"\nproj_path = "second"\n');
  const config = new ProjEnvProjectConfig(configFile);
  assert.deepEqual(config.getEntryValueList('proj_path'), ['first', 'second']);
});

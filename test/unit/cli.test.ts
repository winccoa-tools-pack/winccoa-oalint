import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main, parseArgs } from '../../src/cli.js';
import { exitCodes } from '../../src/core.js';
import {
  getAvailableWinCCOAVersions,
  getWinCCOAInstallationPathByVersion,
} from '@winccoa-tools-pack/npm-winccoa-core/utils/winccoa-paths';

function capture(args: string[]) {
  const logs: string[] = [];
  const errors: string[] = [];
  const code = main(args, {
    log: (message) => logs.push(message),
    error: (message) => errors.push(message),
  });
  return { code, logs, errors };
}

test('parses options', () => {
  assert.deepEqual(parseArgs(['run', '--check', 'winccoa.example', '--project', '.']), {
    command: 'run',
    options: { check: 'winccoa.example', project: '.' },
  });
  assert.deepEqual(
    parseArgs(['run', '--sub-project-path', 'one', '--sub-project-path', 'two']).options['sub-project-path'],
    ['one', 'two'],
  );
});

test('parses flags, defaults command and ignores positional arguments', () => {
  assert.deepEqual(parseArgs([]), { command: 'help', options: {} });
  assert.deepEqual(parseArgs(['run', 'positional', '--format']), {
    command: 'run',
    options: { format: true },
  });
});

test('help succeeds', () => {
  const result = capture(['--help']);
  assert.equal(result.code, exitCodes.success);
  assert.match(result.logs[0], /OALint/);
});

test('list always includes built-in checks for an empty directory', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-cli-'));
  const result = capture(['list', '--checks-dir', root]);
  assert.equal(result.code, exitCodes.success);
  assert.match(result.logs[0], /winccoa\.markdown\tMarkdownlint check\t1\.0\.0/);
  assert.match(result.logs[0], /winccoa\.pictures\tPicture file check\t1\.0\.0/);
  assert.match(result.logs[0], /winccoa\.overloaded-files\tOverloaded files check\t1\.0\.0/);
  assert.match(result.logs[0], /winccoa\.directories\tDirectory check\t1\.0\.0/);
});

test('overloaded file check requires an installed OA version', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-overload-cli-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'config'));
  fs.writeFileSync(path.join(root, 'config', 'config'), '[general]\nproj_version = "98.76.543"\n');
  const args = ['run', '--check', 'winccoa.overloaded-files', '--project', root];
  const missing = capture(args);
  assert.equal(missing.code, exitCodes.missingDependency);
  assert.match(missing.errors[0], /WinCC OA 98\.76\.543 must be installed/);
  const invalid = capture([...args, '--sub-project-path']);
  assert.equal(invalid.code, exitCodes.invalidConfig);
  assert.equal(capture([...args, '--sub-project-path', ' ']).code, exitCodes.invalidConfig);
  const named = capture([...args, '--sub-project', 'Example']);
  assert.equal(named.code, exitCodes.invalidConfig);
  assert.match(named.errors[0], /--sub-project-path/);
  assert.equal(capture([...args, '--dependency', root]).code, exitCodes.invalidConfig);
  assert.equal(capture([...args, '--winccoa-version']).code, exitCodes.invalidConfig);
  assert.equal(capture([...args, '--winccoa-version', 'invalid']).code, exitCodes.invalidConfig);
  fs.unlinkSync(path.join(root, 'config', 'config'));
  const noConfig = capture([...args, '--winccoa-version', '98.76.543']);
  assert.equal(noConfig.code, exitCodes.missingDependency);
  assert.match(noConfig.errors[0], /WinCC OA 98\.76\.543 must be installed/);
  const noVersion = capture(args);
  assert.equal(noVersion.code, exitCodes.invalidConfig);
  assert.match(noVersion.errors[0], /--winccoa-version/);
});

test('overloaded file CLI passes optional subproject paths', (t) => {
  const version = getAvailableWinCCOAVersions().find((item) => getWinCCOAInstallationPathByVersion(item));
  if (!version) return t.skip('WinCC OA is not installed');
  const installation = getWinCCOAInstallationPathByVersion(version)!;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-overload-cli-installed-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const project = path.join(root, 'project');
  const subProject = path.join(root, 'subproject');
  const second = path.join(root, 'second');
  fs.mkdirSync(path.join(project, 'config'), { recursive: true });
  fs.mkdirSync(path.join(project, 'scripts'));
  fs.mkdirSync(path.join(subProject, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(second, 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(project, 'config', 'config'), `[general]\nproj_version = "${version}"\n`);
  const file = `oalint-fixture-${path.basename(root)}.ctl`;
  fs.writeFileSync(path.join(project, 'scripts', file), '');
  fs.writeFileSync(path.join(subProject, 'scripts', file), '');
  fs.writeFileSync(path.join(second, 'scripts', file), '');
  const args = ['run', '--check', 'winccoa.overloaded-files', '--project', project];
  assert.equal(capture(args).code, exitCodes.success);
  const result = capture([...args, '--sub-project-path', subProject, '--sub-project-path', second]);
  assert.equal(result.code, exitCodes.findings);
  const finding = JSON.parse(result.logs[0]).findings[0];
  assert.equal(finding.locations[0].uri, `scripts/${file}`);
  assert.ok(finding.message.includes(subProject));
  assert.equal(capture([...args, '--sub-project-path', path.relative(project, subProject)]).code, exitCodes.findings);

  const config = path.join(root, 'oalint.json');
  fs.writeFileSync(
    config,
    JSON.stringify({
      version: 1,
      checks: ['winccoa.overloaded-files'],
      checkOptions: { 'winccoa.overloaded-files': { subProjectPaths: [subProject] } },
    }),
  );
  const configured = capture(['run', '--config', config, '--project', project]);
  assert.equal(configured.code, exitCodes.findings);
  assert.equal(JSON.parse(configured.logs[0]).results[0].findings[0].locations[0].uri, `scripts/${file}`);

  if (fs.existsSync(path.join(installation, 'scripts', 'about.ctl'))) {
    fs.writeFileSync(path.join(project, 'scripts', 'about.ctl'), '');
    const oaResult = capture(args);
    assert.equal(oaResult.code, exitCodes.findings);
    assert.match(JSON.parse(oaResult.logs[0]).findings[0].message, /WinCC OA/);
  }

  const projectConfig = path.join(project, 'config', 'config');
  fs.unlinkSync(projectConfig);
  const versionArgs = [...args, '--winccoa-version', version, '--sub-project-path', subProject];
  assert.equal(capture(versionArgs).code, exitCodes.findings);
  const configuredVersion = capture(['run', '--config', config, '--project', project, '--winccoa-version', version]);
  assert.equal(configuredVersion.code, exitCodes.findings);
  fs.writeFileSync(projectConfig, '[general]\nproj_version = "98.76.543"\n');
  assert.equal(capture(versionArgs).code, exitCodes.findings);
});

test('directory check runs through the CLI and writes SARIF findings', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-directory-cli-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'scripts'));
  const reportPath = path.join(root, 'report.sarif');
  const result = capture([
    'run',
    '--check',
    'winccoa.directories',
    '--project',
    root,
    '--format',
    'sarif',
    '--out',
    reportPath,
  ]);
  assert.equal(result.code, exitCodes.findings);
  const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
  assert.equal(report.runs[0].results[0].ruleId, 'directories.empty');
  assert.equal(report.runs[0].results[0].locations[0].physicalLocation.artifactLocation.uri, 'scripts');
  fs.mkdirSync(path.join(root, '.git'));
  const unknownRoot = capture(['run', '--check', 'winccoa.directories', '--project', root]);
  const finding = JSON.parse(unknownRoot.logs[0]).findings.find(
    (item: { ruleId: string }) => item.ruleId === 'directories.unknown-root',
  );
  assert.equal(unknownRoot.code, exitCodes.findings);
  assert.equal(finding.locations[0].uri, '.git');

  fs.mkdirSync(path.join(root, 'UiFiles'));
  fs.writeFileSync(path.join(root, 'UiFiles', 'selected.ctl'), '');
  const selected = capture([
    'run',
    '--check',
    'winccoa.directories',
    '--project',
    root,
    '--sub-project-path',
    path.join(root, 'UiFiles'),
    '--format',
    'json',
  ]);
  const selectedJson = JSON.parse(selected.logs[0]);
  const rootUnknownRoots = selectedJson.findings.filter(
    (item: { ruleId: string }) => item.ruleId === 'directories.unknown-root',
  );
  assert.deepEqual(rootUnknownRoots, []);
});

test('directory check accepts canonical project layout through the CLI', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-directory-layout-cli-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const fixture = path.resolve(process.cwd(), 'test/fixtures/directories/canonical-layout.json');
  const files: string[] = JSON.parse(fs.readFileSync(fixture, 'utf8'));
  for (const file of files) {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, '');
  }
  for (let index = 0; index < 11; index++) {
    fs.writeFileSync(path.join(root, 'log', `file${index}`), '');
    fs.writeFileSync(path.join(root, 'db', 'wincc_oa', `file${index}`), '');
    if (index < 6) fs.mkdirSync(path.join(root, 'db', 'wincc_oa', `folder${index}`));
  }
  const clean = capture(['run', '--check', 'winccoa.directories', '--project', root]);
  assert.equal(clean.code, exitCodes.success);
  assert.deepEqual(JSON.parse(clean.logs[0]).findings, []);
});

test('picture check produces SARIF findings', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-picture-cli-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'pictures'));
  fs.writeFileSync(path.join(root, 'pictures', 'a.xyz'), '123');
  const reportPath = path.join(root, 'report.sarif');
  const finding = capture([
    'run',
    '--check',
    'winccoa.pictures',
    '--project',
    root,
    '--format',
    'sarif',
    '--out',
    reportPath,
  ]);
  assert.equal(finding.code, exitCodes.findings);
  const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
  assert.deepEqual(
    report.runs[0].results.map((result: { ruleId: string }) => result.ruleId),
    ['pictures.extension'],
  );
  assert.equal(report.runs[0].results[0].locations[0].physicalLocation.artifactLocation.uri, 'pictures/a.xyz');

  fs.renameSync(path.join(root, 'pictures', 'a.xyz'), path.join(root, 'pictures', 'a.png'));
  const clean = capture(['run', '--check', 'winccoa.pictures', '--project', root]);
  assert.equal(clean.code, exitCodes.success);
  assert.equal(JSON.parse(clean.logs[0]).metrics[0].value, 1);
});

test('execution errors are written as JSON and unsuccessful SARIF invocations', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-picture-errors-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const reportPath = path.join(root, 'report.json');
  const missing = capture([
    'run',
    '--check',
    'winccoa.pictures',
    '--project',
    path.join(root, 'missing'),
    '--out',
    reportPath,
  ]);
  assert.equal(missing.code, exitCodes.executionError);
  const result = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
  assert.equal(result.status, 'execution-error');
  assert.ok(result.executionError.message);
  const sarifPath = path.join(root, 'report.sarif');
  const sarifFailure = capture([
    'run',
    '--check',
    'winccoa.pictures',
    '--project',
    path.join(root, 'missing'),
    '--format',
    'sarif',
    '--out',
    sarifPath,
  ]);
  assert.equal(sarifFailure.code, exitCodes.executionError);
  const invocation = JSON.parse(fs.readFileSync(sarifPath, 'utf8')).runs[0].invocations[0];
  assert.equal(invocation.executionSuccessful, false);
  assert.ok(invocation.toolExecutionNotifications[0].message.text);
});

test('invalid runner configuration is retained in JSON and SARIF output', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-invalid-report-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const checks = path.join(root, 'checks');
  fs.mkdirSync(checks);
  fs.writeFileSync(
    path.join(checks, 'manifest.json'),
    JSON.stringify({
      id: 'winccoa.invalid',
      name: 'Invalid',
      version: '1.0.0',
      runner: 'shell',
      entryPoint: 'exit 2',
      platforms: ['windows', 'linux', 'macos', 'docker'],
      outputs: ['sarif', 'json'],
    }),
  );
  for (const format of ['json', 'sarif']) {
    const reportPath = path.join(root, `invalid.${format}`);
    const result = capture([
      'run',
      '--check',
      'winccoa.invalid',
      '--project',
      root,
      '--checks-dir',
      checks,
      '--format',
      format,
      '--out',
      reportPath,
    ]);
    assert.equal(result.code, exitCodes.invalidConfig);
    const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
    if (format === 'json') assert.equal(report.status, 'invalid-config');
    else assert.equal(report.runs[0].invocations[0].executionSuccessful, false);
  }
});

test('run rejects missing project', () => {
  const result = capture(['run', '--check', 'winccoa.example']);
  assert.equal(result.code, exitCodes.invalidConfig);
  assert.match(result.errors[0], /--project/);
});

test('run executes configured checks and writes batch JSON and SARIF reports', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-config-run-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'pictures'));
  fs.writeFileSync(path.join(root, 'pictures', 'excluded.xyz'), 'x');
  const configPath = path.join(root, 'oalint.json');
  fs.writeFileSync(
    configPath,
    JSON.stringify({
      version: 1,
      checks: ['winccoa.markdown', 'winccoa.pictures'],
      exclude: ['pictures/**'],
      outputs: ['json', 'sarif'],
    }),
  );

  const jsonPath = path.join(root, 'report.json');
  const jsonRun = capture(['run', '--config', configPath, '--project', root, '--out', jsonPath]);
  assert.equal(jsonRun.code, exitCodes.success);
  const report = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  assert.equal(report.status, 'success');
  assert.equal(report.summary.checkCount, 2);
  assert.equal(report.summary.findingCount, 0);
  assert.equal(report.results[1].metrics[0].value, 1);

  const sarifPath = path.join(root, 'report.sarif');
  const sarifRun = capture(['run', '--config', configPath, '--project', root, '--format', 'sarif', '--out', sarifPath]);
  assert.equal(sarifRun.code, exitCodes.success);
  const sarif = JSON.parse(fs.readFileSync(sarifPath, 'utf8'));
  assert.equal(sarif.runs.length, 2);
  assert.equal(sarif.runs[1].results.length, 0);
});

test('configured SARIF is returned on stdout when --out is omitted', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-config-sarif-stdout-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const configPath = path.join(root, 'oalint.json');
  fs.writeFileSync(configPath, JSON.stringify({ version: 1, checks: ['winccoa.markdown'], outputs: ['sarif'] }));

  const result = capture(['run', '--config', configPath, '--project', root, '--format', 'sarif']);
  assert.equal(result.code, exitCodes.success);
  const report = JSON.parse(result.logs[0]);
  assert.equal(report.version, '2.1.0');
  assert.equal(report.runs.length, 1);
});

test('configured picture options reach the check runner', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-config-options-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'pictures'));
  fs.writeFileSync(path.join(root, 'pictures', 'custom.xyz'), '123');
  const configPath = path.join(root, 'oalint.json');
  fs.writeFileSync(
    configPath,
    JSON.stringify({
      version: 1,
      checks: ['winccoa.pictures'],
      checkOptions: {
        'winccoa.pictures': { maxBytes: 3, extensions: ['xyz'] },
      },
    }),
  );

  const result = capture(['run', '--config', configPath, '--project', root]);
  assert.equal(result.code, exitCodes.success);
  const report = JSON.parse(result.logs[0]);
  assert.equal(report.results[0].metrics[0].value, 1);

  fs.writeFileSync(
    configPath,
    JSON.stringify({
      version: 1,
      checks: ['winccoa.pictures'],
      checkOptions: {
        'winccoa.pictures': { maxBytes: -1 },
      },
    }),
  );
  const invalid = capture(['run', '--config', configPath, '--project', root]);
  assert.equal(invalid.code, exitCodes.invalidConfig);
});

test('run rejects invalid config selections and unsupported configured formats', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-config-invalid-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const configPath = path.join(root, 'oalint.json');
  fs.writeFileSync(configPath, JSON.stringify({ version: 1, checks: ['winccoa.markdown'], outputs: ['html'] }));

  const unsupported = capture(['run', '--config', configPath, '--project', root]);
  assert.equal(unsupported.code, exitCodes.invalidConfig);
  assert.match(unsupported.errors[0], /Unsupported output format/);

  fs.writeFileSync(configPath, JSON.stringify({ version: 1, checks: ['winccoa.markdown'] }));
  const notSelected = capture(['run', '--config', configPath, '--check', 'winccoa.pictures', '--project', root]);
  assert.equal(notSelected.code, exitCodes.invalidConfig);
  assert.match(notSelected.errors[0], /not listed in the OALint config/);
});

test('export converts normalized JSON and batch JSON to SARIF', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-export-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const resultPath = path.join(root, 'result.json');
  fs.writeFileSync(
    resultPath,
    JSON.stringify({
      $schema: 'https://winccoa-tools-pack.github.io/winccoa-oalint/schemas/v1/result.schema.json',
      schemaVersion: '1.0',
      status: 'success',
      checkId: 'winccoa.example',
      findings: [],
      metrics: [],
      execution: { platform: 'linux', durationMs: 1, runner: 'executable', entryPoint: 'example' },
    }),
  );

  const exported = capture(['export', '--in', resultPath, '--format', 'sarif']);
  assert.equal(exported.code, exitCodes.success);
  const report = JSON.parse(exported.logs[0]);
  assert.equal(report.version, '2.1.0');
  assert.equal(report.runs[0].properties.checkId, 'winccoa.example');

  const copied = capture(['export', '--in', resultPath, '--format', 'json']);
  assert.equal(copied.code, exitCodes.success);
  assert.equal(JSON.parse(copied.logs[0]).checkId, 'winccoa.example');

  assert.equal(capture(['export', '--format', 'sarif']).code, exitCodes.invalidConfig);
  assert.equal(capture(['export', '--in', resultPath, '--format', 'html']).code, exitCodes.invalidConfig);
});

test('init creates a manifest', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-init-'));
  const result = capture(['init', '--template', 'npm', '--out', root]);
  assert.equal(result.code, exitCodes.success);
  assert.equal(fs.existsSync(path.join(root, 'manifest.json')), true);

  const listed = capture(['list', '--checks-dir', root]);
  assert.equal(listed.code, exitCodes.success);
  assert.match(listed.logs[0], /winccoa\.npm-example\tnpm example check\t1\.0\.0/);
});

test('schema command requires a known name', () => {
  const missingName = capture(['schema']);
  assert.equal(missingName.code, exitCodes.invalidConfig);
  assert.match(missingName.errors[0], /Unknown schema/);

  const unknownSchema = capture(['schema', '--check', 'unknown']);
  assert.equal(unknownSchema.code, exitCodes.invalidConfig);
  assert.match(unknownSchema.errors[0], /Unknown schema/);
});

test('unknown schema fails configuration validation', () => {
  const result = capture(['schema', '--check', 'unknown']);
  assert.equal(result.code, exitCodes.invalidConfig);
  assert.match(result.errors[0], /Unknown schema/);
});

test('long and short help paths succeed', () => {
  assert.equal(capture(['help']).code, exitCodes.success);
  assert.equal(capture(['-h']).code, exitCodes.success);
  assert.match(capture(['help']).logs[0], /OALint/);
});

test('unknown command fails configuration validation', () => {
  const result = capture(['unknown-command']);
  assert.equal(result.code, exitCodes.invalidConfig);
  assert.match(result.errors[0], /Unknown command/);
});

test('list prints registered manifests sorted by discovery', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-list-'));
  fs.mkdirSync(path.join(root, 'nested'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'nested', 'manifest.json'),
    JSON.stringify({
      id: 'winccoa.example',
      name: 'Example',
      version: '1.2.3',
      runner: 'executable',
      entryPoint: 'example',
      platforms: ['linux'],
      outputs: ['sarif'],
    }),
  );

  const result = capture(['list', '--checks-dir', root]);
  assert.equal(result.code, exitCodes.success);
  assert.match(result.logs[0], /winccoa\.example\tExample\t1\.2\.3/);
});

test('doctor reports missing dependency and unsupported platform', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-doctor-'));
  fs.mkdirSync(path.join(root, 'nested'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'nested', 'manifest.json'),
    JSON.stringify({
      id: 'winccoa.example',
      name: 'Example',
      version: '1.0.0',
      runner: 'executable',
      entryPoint: 'missing',
      platforms: ['macos'],
      outputs: ['sarif'],
      dependencies: [
        {
          id: 'missing-file',
          kind: 'file',
          minimum: '1',
          path: path.join(root, 'missing-tool'),
          remediation: 'Install the tool',
        },
      ],
    }),
  );

  const result = capture(['doctor', '--checks-dir', root]);
  assert.equal(result.code, exitCodes.missingDependency);
  const report = JSON.parse(result.logs[0]);
  assert.equal(report.ok, false);
  assert.equal(report.missing.length, 2);
});

test('run rejects unknown check', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-run-missing-'));
  const result = capture(['run', '--check', 'unknown', '--project', '.', '--checks-dir', root]);
  assert.equal(result.code, exitCodes.invalidConfig);
  assert.match(result.errors[0], /Unknown check/);
});

test('run rejects manifest platform mismatch', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-run-platform-'));
  fs.writeFileSync(
    path.join(root, 'manifest.json'),
    JSON.stringify({
      id: 'winccoa.macos',
      name: 'macOS only',
      version: '1.0.0',
      runner: 'executable',
      entryPoint: 'example',
      platforms: ['macos'],
      outputs: ['sarif'],
    }),
  );

  const result = capture(['run', '--check', 'winccoa.macos', '--project', '.', '--checks-dir', root]);
  assert.equal(result.code, exitCodes.missingDependency);
  assert.match(result.errors[0], /does not support platform/);
});

test('run returns missing-dependency exit code for an unsupported Python version', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-python-minimum-'));
  fs.writeFileSync(
    path.join(root, 'manifest.json'),
    JSON.stringify({
      id: 'winccoa.python-too-new',
      name: 'Python version check',
      version: '1.0.0',
      runner: 'python',
      entryPoint: 'check.py',
      platforms: ['windows', 'linux', 'docker'],
      outputs: ['sarif', 'json'],
      dependencies: [{ id: 'python', kind: 'python', minimum: '99.99' }],
    }),
  );

  const result = capture(['run', '--check', 'winccoa.python-too-new', '--project', '.', '--checks-dir', root]);
  assert.equal(result.code, exitCodes.missingDependency);
  assert.match(result.errors[0], /Python 99\.99 or newer is required/);
});

test('run executes a registered shell runner', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-run-impl-'));
  const command =
    process.platform === 'win32'
      ? 'Write-Output \'{\"findings\":[],\"metrics\":[]}\''
      : 'printf \'{\"findings\":[],\"metrics\":[]}\'';
  fs.writeFileSync(
    path.join(root, 'manifest.json'),
    JSON.stringify({
      id: 'winccoa.example',
      name: 'Example',
      version: '1.0.0',
      runner: 'shell',
      entryPoint: command,
      platforms: ['windows', 'linux', 'docker'],
      outputs: ['sarif', 'json'],
    }),
  );

  const result = capture(['run', '--check', 'winccoa.example', '--project', '.', '--checks-dir', root]);
  assert.equal(result.code, exitCodes.success);
  assert.match(result.logs[0], /\"status\": \"success\"/);
});

test('init rejects invalid templates and supports all valid template names', () => {
  assert.equal(capture(['init', '--template', 'invalid']).code, exitCodes.invalidConfig);

  for (const template of ['npm', 'python', 'ctrl', 'executable']) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), `oalint-${template}-`));
    const result = capture(['init', '--template', template, '--out', root]);
    assert.equal(result.code, exitCodes.success);
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
    assert.equal(manifest.id, `winccoa.${template}-example`);
    assert.equal(
      manifest.$schema,
      'https://winccoa-tools-pack.github.io/winccoa-oalint/schemas/v1/check-manifest.schema.json',
    );
  }
});

test('init uses default output directory', () => {
  const previous = process.cwd();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-init-default-'));
  process.chdir(root);
  try {
    const result = capture(['init', '--template', 'python']);
    assert.equal(result.code, exitCodes.success);
    assert.equal(fs.existsSync(path.join(root, 'oalint-check', 'manifest.json')), true);
  } finally {
    process.chdir(previous);
  }
});

test('schema command resolves public schema names', () => {
  for (const name of [
    'check',
    'manifest',
    'runner',
    'result',
    'finding',
    'metric',
    'execution-error',
    'config',
    'dependency',
    'platform',
  ]) {
    const result = capture(['schema', '--check', name]);
    assert.equal(result.code, exitCodes.success);
    assert.match(result.logs[0], /schemas\/v1\/.+\.schema\.json$/);
  }
});

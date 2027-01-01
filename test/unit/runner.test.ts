import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { listProjects, listVersions } from '@winccoa-tools-pack/npm-winccoa-install-info';
import { stopWatchingProjectRegistries } from '@winccoa-tools-pack/npm-winccoa-core/types/project/ProjEnvProjectRegistry';
import type { CheckManifest } from '../../src/types.js';
import {
  createDefaultRunnerRegistry,
  executionToOalintResult,
  findWinccoaProjectForFile,
  normalizeNativeOutput,
  pythonVersionMeetsMinimum,
  ProcessRunner,
  RunnerRegistry,
  statusFromExitCode,
  resolveWinccoaCtrlExecutable,
} from '../../src/runner.js';

const manifest: CheckManifest = {
  id: 'winccoa.example',
  name: 'Example',
  version: '1.0.0',
  runner: 'executable',
  entryPoint: 'definitely-not-an-oalint-test-command',
  platforms: ['windows', 'linux', 'docker'],
  outputs: ['sarif', 'json'],
};

const hasWinccoaInstallation = (() => {
  try {
    return listVersions().length > 0;
  } catch {
    return false;
  }
})();

test('normalizes JSON findings and metrics', () => {
  const normalized = normalizeNativeOutput(
    JSON.stringify({
      findings: [
        {
          ruleId: 'example.rule',
          helpUri: 'https://example.com/rules/example',
          message: 'Example',
          severity: 'warning',
          fingerprint: 'abc',
          locations: [{ uri: 'Test/a.ctl', startLine: 12 }],
          fixes: ['Apply fix', 42],
        },
        { message: 'missing rule id' },
      ],
      metrics: [{ id: 'complexity', name: 'Complexity', value: 12, unit: 'ccn' }, { id: 'bad' }],
    }),
  );

  assert.equal(normalized.findings.length, 1);
  assert.equal(normalized.findings[0].fingerprint, 'abc');
  assert.equal(normalized.findings[0].helpUri, 'https://example.com/rules/example');
  assert.deepEqual(normalized.findings[0].fixes, ['Apply fix']);
  assert.equal(normalized.metrics.length, 1);
  assert.equal(normalized.metrics[0].value, 12);
});

test('npm banner-prefixed JSON output is normalized', () => {
  const normalized = normalizeNativeOutput(
    `\n> oalint-test\n> node tool\n\n{"findings":[],"metrics":[{"id":"count","name":"Count","value":1}]}`,
  );
  assert.equal(normalized.findings.length, 0);
  assert.equal(normalized.metrics.length, 1);
  assert.equal(normalized.metrics[0].id, 'count');
});

test('plain text output is not converted into findings', () => {
  assert.deepEqual(normalizeNativeOutput('plain native output'), { findings: [], metrics: [] });
});

test('maps exit codes and timeout states', () => {
  assert.equal(statusFromExitCode(0, [], false), 'success');
  assert.equal(
    statusFromExitCode(0, [{ ruleId: 'r', message: 'm', severity: 'warning', fingerprint: 'f' }], false),
    'findings',
  );
  assert.equal(statusFromExitCode(1, [], false), 'execution-error');
  assert.equal(statusFromExitCode(2, [], false), 'invalid-config');
  assert.equal(statusFromExitCode(127, [], false), 'execution-error');
  assert.equal(statusFromExitCode(0, [], true), 'execution-error');
  assert.equal(statusFromExitCode(null, [], false), 'execution-error');
});

test('compares Python runtime versions against the declared minimum', () => {
  assert.equal(pythonVersionMeetsMinimum('Python 3.14.0', '3.14'), true);
  assert.equal(pythonVersionMeetsMinimum('Python 3.15.1', '3.14'), true);
  assert.equal(pythonVersionMeetsMinimum('Python 3.13.9', '3.14'), false);
  assert.equal(pythonVersionMeetsMinimum('Python 2.7.18', '3.14'), false);
  assert.equal(pythonVersionMeetsMinimum('Python unknown', '3.14'), false);
});

test('Python runner reports a missing dependency when no candidate meets the minimum', async () => {
  const runner = new ProcessRunner('python');
  const execution = await runner.run(
    {
      ...manifest,
      runner: 'python',
      entryPoint: 'check.py',
      dependencies: [{ id: 'python', kind: 'python', minimum: '99.99' }],
    },
    {
      platform: process.platform === 'win32' ? 'windows' : 'linux',
      cwd: os.tmpdir(),
    },
  );

  assert.equal(execution.status, 'execution-error');
  assert.equal(execution.errorCode, 'missing-dependency');
  assert.match(execution.error ?? '', /Python 99\.99 or newer is required/);
});

test('Python runner executes a script with the Python 3.14 minimum', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-python-314-'));
  const script = path.join(root, 'check.py');
  fs.writeFileSync(script, `print('{"findings":[],"metrics":[]}')\n`);

  const execution = await new ProcessRunner('python').run(
    {
      ...manifest,
      runner: 'python',
      entryPoint: script,
      dependencies: [{ id: 'python', kind: 'python', minimum: '3.14' }],
    },
    {
      platform: process.platform === 'win32' ? 'windows' : 'linux',
      cwd: root,
    },
  );

  assert.equal(execution.status, 'success', execution.error);
  assert.equal(execution.findings.length, 0);
});

test('Python runner executes with the Python 3.14 template minimum', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-python-314-'));
  const script = path.join(root, 'check.py');
  fs.writeFileSync(script, 'print(\'{"findings":[],"metrics":[]}\')\n');

  const runner = new ProcessRunner('python');
  const execution = await runner.run(
    {
      ...manifest,
      runner: 'python',
      entryPoint: script,
      dependencies: [{ id: 'python', kind: 'python', minimum: '3.14' }],
    },
    {
      platform: process.platform === 'win32' ? 'windows' : 'linux',
      cwd: root,
    },
  );

  assert.equal(execution.status, 'success', execution.error);
  assert.equal(execution.findings.length, 0);
});

test('runner registry registers and returns runners', async () => {
  const registry = new RunnerRegistry();
  const runner = new ProcessRunner('executable');
  registry.register(runner);

  assert.equal(registry.get('executable'), runner);
  assert.equal(registry.get('python'), undefined);
  assert.equal((await registry.run(manifest, { platform: 'linux' }))?.exitCode !== undefined, true);
});

test('default registry contains every runner type', () => {
  const registry = createDefaultRunnerRegistry();
  for (const type of ['npm', 'node', 'python', 'executable', 'shell', 'batch', 'winccoa-ctrl', 'docker'] as const) {
    assert.equal(registry.get(type)?.type, type);
  }
});

test('CTRL runner executes a script with project/config arguments', { skip: process.platform === 'win32' }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-ctrl-runner-'));
  const ctrl = path.join(root, 'WCCOActrl');
  const argsFile = path.join(root, 'args.txt');
  fs.writeFileSync(
    ctrl,
    '#!/bin/sh\nprintf "%s\\n" "$@" > "$WCCOA_ARGS_FILE"\nprintf "{\\\"findings\\\":[],\\\"metrics\\\":[{\\\"id\\\":\\\"ctrl-runs\\\",\\\"name\\\":\\\"CTRL runs\\\",\\\"value\\\":1}]}"\n',
  );
  fs.chmodSync(ctrl, 0o755);
  const script = path.join(root, 'check.ctl');
  fs.writeFileSync(script, 'main() {}\n');

  const execution = await new ProcessRunner('winccoa-ctrl').run(
    {
      ...manifest,
      runner: 'winccoa-ctrl',
      entryPoint: script,
    },
    {
      platform: 'linux',
      cwd: root,
      env: { OALINT_WCCOA_CTRL_PATH: ctrl, WCCOA_ARGS_FILE: argsFile },
      checkOptions: { project: 'DPE_monitor_test_3.22', args: ['hello'] },
    },
  );

  assert.equal(execution.status, 'success', execution.error);
  assert.equal(fs.readFileSync(argsFile, 'utf8'), `-proj\nDPE_monitor_test_3.22\n-n\n${script}\nhello\n`);

  const resolved = resolveWinccoaCtrlExecutable({ OALINT_WCCOA_CTRL_PATH: ctrl }, 'linux');
  assert.equal(resolved.available, true);
});

test('CTRL runner can explicitly connect to data managers', { skip: process.platform === 'win32' }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-ctrl-live-'));
  const ctrl = path.join(root, 'WCCOActrl');
  const argsFile = path.join(root, 'args.txt');
  fs.writeFileSync(ctrl, '#!/bin/sh\nprintf "%s\\n" "$@" > "$WCCOA_ARGS_FILE"\n');
  fs.chmodSync(ctrl, 0o755);
  const script = path.join(root, 'check.ctl');
  fs.writeFileSync(script, 'main() {}\n');

  const execution = await new ProcessRunner('winccoa-ctrl').run(
    { ...manifest, runner: 'winccoa-ctrl', entryPoint: script },
    {
      platform: 'linux',
      cwd: root,
      env: { OALINT_WCCOA_CTRL_PATH: ctrl, WCCOA_ARGS_FILE: argsFile },
      checkOptions: { project: 'TestProject', connectToDataManager: true },
    },
  );
  assert.equal(execution.status, 'success', execution.error);
  assert.equal(fs.readFileSync(argsFile, 'utf8'), `-proj\nTestProject\n${script}\n`);
});

test('CTRL runner supports config and syntax-only arguments', { skip: process.platform === 'win32' }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-ctrl-config-'));
  const ctrl = path.join(root, 'WCCOActrl');
  const argsFile = path.join(root, 'args.txt');
  fs.writeFileSync(ctrl, '#!/bin/sh\nprintf "%s\\n" "$@" > "$WCCOA_ARGS_FILE"\n');
  fs.chmodSync(ctrl, 0o755);
  const script = path.join(root, 'check.ctl');
  const config = path.join(root, 'config', 'config');
  fs.mkdirSync(path.dirname(config), { recursive: true });
  fs.writeFileSync(config, '[general]\n');
  fs.writeFileSync(script, 'main() {}\n');

  const execution = await new ProcessRunner('winccoa-ctrl').run(
    { ...manifest, runner: 'winccoa-ctrl', entryPoint: script },
    {
      platform: 'linux',
      cwd: root,
      env: { OALINT_WCCOA_CTRL_PATH: ctrl, WCCOA_ARGS_FILE: argsFile },
      checkOptions: { config, syntaxOnly: true, args: ['hello'] },
    },
  );
  assert.equal(execution.status, 'success', execution.error);
  assert.equal(fs.readFileSync(argsFile, 'utf8'), `-config\n${config}\n-n\n-syntax\n${script}\nhello\n`);
});

test('CTRL runner discovers a project from the script file', { skip: !hasWinccoaInstallation }, (context) => {
  let projects: ReturnType<typeof listProjects>;
  try {
    projects = listProjects();
  } catch {
    context.skip('WinCC OA project registry is unavailable');
    return;
  } finally {
    stopWatchingProjectRegistries();
  }
  if (projects.length === 0) {
    context.skip('No registered WinCC OA projects are available');
    return;
  }

  const project = projects[0];
  const script = path.join(project.installationPath, 'scripts', 'oalint-discovery-test.ctl');
  const discovered = findWinccoaProjectForFile(script);

  assert.equal(discovered?.id, project.id);
  assert.equal(discovered?.name, project.name);
});

test(
  'CTRL runner executes native syntax check when WinCC OA is installed',
  {
    skip: !hasWinccoaInstallation,
  },
  async (context) => {
    const versions = listVersions();
    let project: ReturnType<typeof listProjects>[number] | undefined;
    try {
      project = listProjects().find((candidate) => {
        const versionIsInstalled = versions.some((version) => version.version === candidate.winccOaVersion);
        const configExists = fs.existsSync(path.join(candidate.installationPath, 'config', 'config'));
        return candidate.runnable && versionIsInstalled && configExists;
      });
    } catch {
      context.skip('WinCC OA project registry is unavailable');
      return;
    } finally {
      stopWatchingProjectRegistries();
    }
    if (!project) {
      context.skip('No registered runnable project has an installed WinCC OA version');
      return;
    }

    const version = versions.find((candidate) => candidate.version === project?.winccOaVersion);
    assert.ok(version);
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-ctrl-native-'));
    const script = path.join(root, 'syntax-check.ctl');
    fs.writeFileSync(script, 'main() {}\n');

    const execution = await new ProcessRunner('winccoa-ctrl').run(
      { ...manifest, runner: 'winccoa-ctrl', entryPoint: script },
      {
        cwd: root,
        timeoutMs: 30_000,
        checkOptions: {
          project: project.id,
          syntaxOnly: true,
          winccoaVersion: version.version,
        },
      },
    );

    assert.equal(execution.status, 'success', `${execution.error ?? ''}\n${execution.stderr}`);
  },
);

test('CTRL runner rejects invalid check options', async () => {
  const runner = new ProcessRunner('winccoa-ctrl');
  const base = { ...manifest, runner: 'winccoa-ctrl' as const, entryPoint: 'check.ctl' };

  assert.equal((await runner.run(base, { checkOptions: { unknown: true } })).status, 'invalid-config');
  assert.equal((await runner.run(base, { checkOptions: { project: 42 } })).status, 'invalid-config');
  assert.equal((await runner.run(base, { checkOptions: { config: 42 } })).status, 'invalid-config');
  assert.equal((await runner.run(base, { checkOptions: { args: ['ok', 42] } })).status, 'invalid-config');
  assert.equal((await runner.run(base, { checkOptions: { syntaxOnly: 'yes' } })).status, 'invalid-config');
  assert.equal((await runner.run(base, { checkOptions: { winccoaVersion: 322 } })).status, 'invalid-config');
  assert.equal((await runner.run(base, { checkOptions: { projectFromFile: 42 } })).status, 'invalid-config');
  assert.equal((await runner.run(base, { checkOptions: { connectToDataManager: 'yes' } })).status, 'invalid-config');
  assert.equal(
    (await runner.run(base, { checkOptions: { project: 'Demo', config: 'C:/config' } })).status,
    'invalid-config',
  );
  assert.equal((await runner.run(base, { checkOptions: {} })).status, 'invalid-config');
});

test('CTRL runner reports missing WinCC OA executable', async () => {
  const resolved = resolveWinccoaCtrlExecutable({ OALINT_WCCOA_CTRL_PATH: 'C:/missing/WCCOActrl.exe' }, 'windows');
  assert.equal(resolved.available, false);

  const execution = await new ProcessRunner('winccoa-ctrl').run(
    {
      ...manifest,
      runner: 'winccoa-ctrl',
      entryPoint: 'check.ctl',
    },
    {
      platform: 'windows',
      cwd: os.tmpdir(),
      env: { OALINT_WCCOA_CTRL_PATH: 'C:/missing/WCCOActrl.exe' },
      checkOptions: { project: 'TestProject' },
    },
  );
  assert.equal(execution.status, 'execution-error');
  assert.equal(execution.errorCode, 'missing-dependency');
  assert.match(execution.error ?? '', /OALINT_WCCOA_CTRL_PATH/);
});

test('docker runner reports a missing Docker dependency', async () => {
  const runner = new ProcessRunner('docker');
  const execution = await runner.run(
    { ...manifest, runner: 'docker', docker: { image: 'example/oalint:latest' } },
    { platform: 'linux', env: { OALINT_DOCKER_PATH: 'C:/missing/docker.exe' } },
  );
  assert.equal(execution.status, 'execution-error');
  assert.equal(execution.errorCode, 'missing-dependency');
  assert.match(execution.error ?? '', /OALINT_DOCKER_PATH|Docker CLI/);
});

test('docker runner mounts the project workspace and executes the entry point', { skip: process.platform === 'win32' }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-docker-'));
  const docker = path.join(root, 'docker');
  const argsFile = path.join(root, 'docker-args.txt');
  fs.writeFileSync(
    docker,
    '#!/bin/sh\nprintf "%s\\n" "$@" > "$DOCKER_ARGS_FILE"\nprintf "{\\\"findings\\\":[],\\\"metrics\\\":[{\\\"id\\\":\\\"docker\\\",\\\"name\\\":\\\"Docker\\\",\\\"value\\\":1}]}"\n',
  );
  fs.chmodSync(docker, 0o755);

  const execution = await new ProcessRunner('docker').run(
    {
      ...manifest,
      runner: 'docker',
      entryPoint: 'node /workspace/check.js',
      docker: { image: 'example/oalint:latest', workspace: '/workspace', args: ['--network', 'none'] },
    },
    { platform: 'linux', cwd: root, env: { OALINT_DOCKER_PATH: docker, DOCKER_ARGS_FILE: argsFile } },
  );

  assert.equal(execution.status, 'success', execution.error);
  assert.equal(execution.metrics[0].value, 1);
  const args = fs.readFileSync(argsFile, 'utf8').trim().split(/\r?\n/);
  assert.deepEqual(args.slice(0, 5), ['run', '--rm', '--network', 'none', '--volume']);
  assert.equal(args[5], `${root}:/workspace`);
  assert.deepEqual(args.slice(6, 10), ['--workdir', '/workspace', 'example/oalint:latest', 'node']);
});

test('batch runner rejects non-Windows platforms', async () => {
  const runner = new ProcessRunner('batch');
  const execution = await runner.run({ ...manifest, runner: 'batch', entryPoint: 'example.cmd' }, { platform: 'linux' });
  assert.equal(execution.status, 'execution-error');
  assert.match(execution.error ?? '', /requires Windows/);
});

test('executable missing tool produces execution error', async () => {
  const runner = new ProcessRunner('executable');
  const execution = await runner.run(manifest, { platform: 'linux', cwd: os.tmpdir(), timeoutMs: 1000 });
  assert.equal(execution.status, 'execution-error');
  assert.equal(execution.exitCode, null);
});

test('shell runner executes a platform command', async () => {
  const runner = new ProcessRunner('shell');
  const command = process.platform === 'win32' ? 'Write-Output ok' : 'printf ok';
  const execution = await runner.run(
    { ...manifest, runner: 'shell', entryPoint: command },
    {
      platform: process.platform === 'win32' ? 'windows' : 'linux',
      cwd: os.tmpdir(),
    },
  );
  assert.equal(execution.status, 'success');
  assert.equal(execution.stdout.trim(), 'ok');
});

test('node runner supports timeout and script output', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-node-timeout-'));
  const script = path.join(root, 'timeout.js');
  fs.writeFileSync(script, 'setTimeout(() => {}, 10000);');

  const runner = new ProcessRunner('node');
  const execution = await runner.run(
    { ...manifest, runner: 'node', entryPoint: script },
    {
      platform: process.platform === 'win32' ? 'windows' : 'linux',
      cwd: root,
      timeoutMs: 50,
    },
  );

  assert.equal(execution.status, 'execution-error');
  assert.equal(execution.timedOut, true);
  assert.match(execution.error ?? '', /timed out/i);
});

test('runner aborts a running process when its signal is aborted', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-node-abort-'));
  const script = path.join(root, 'wait.js');
  fs.writeFileSync(script, 'setInterval(() => {}, 1000);');

  const controller = new AbortController();
  const executionPromise = new ProcessRunner('node').run(
    { ...manifest, runner: 'node', entryPoint: script },
    {
      platform: process.platform === 'win32' ? 'windows' : 'linux',
      cwd: root,
      signal: controller.signal,
      timeoutMs: 500,
    },
  );
  setTimeout(() => controller.abort(), 30);

  const execution = await executionPromise;
  assert.equal(execution.status, 'execution-error');
  assert.equal(execution.errorCode, 'aborted');
  assert.equal(execution.timedOut, false);
});

test('runner applies manifest cwd and environment overrides', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-runner-contract-'));
  const workingDirectory = path.join(root, 'nested');
  fs.mkdirSync(workingDirectory);
  const script = path.join(root, 'contract.js');
  fs.writeFileSync(
    script,
    `process.stdout.write(JSON.stringify({findings:[],metrics:[` +
      `{id:'cwd',name:'cwd',value:process.cwd()===${JSON.stringify(workingDirectory)}?1:0},` +
      `{id:'env',name:'env',value:process.env.OALINT_RUNNER_TEST==='caller'?1:0},` +
      `{id:'inherited-path',name:'inherited path',value:typeof process.env.PATH==='string'?1:0}` +
      `]}));`,
  );

  const execution = await new ProcessRunner('node').run(
    {
      ...manifest,
      runner: 'node',
      entryPoint: script,
      workingDirectory: 'nested',
      env: { OALINT_RUNNER_TEST: 'manifest' },
    },
    {
      platform: process.platform === 'win32' ? 'windows' : 'linux',
      cwd: root,
      env: { OALINT_RUNNER_TEST: 'caller' },
    },
  );

  assert.equal(execution.status, 'success', execution.error);
  assert.deepEqual(execution.metrics.map((metric) => metric.value), [1, 1, 1]);
});

test('runner closes child stdin when no input is configured', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-runner-stdin-'));
  const script = path.join(root, 'stdin.js');
  fs.writeFileSync(
    script,
    `const input=require('node:fs').readFileSync(0,'utf8');` +
      `process.stdout.write(JSON.stringify({findings:[],metrics:[{id:'stdin',name:'stdin',value:input.length}]}));`,
  );

  const execution = await new ProcessRunner('node').run(
    { ...manifest, runner: 'node', entryPoint: script },
    {
      platform: process.platform === 'win32' ? 'windows' : 'linux',
      cwd: root,
      timeoutMs: 500,
    },
  );

  assert.equal(execution.status, 'success', execution.error);
  assert.equal(execution.metrics[0].value, 0);
});

test('NPM runner executes through npm', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-npm-run-'));
  fs.writeFileSync(
    path.join(root, 'package.json'),
    JSON.stringify({
      scripts: { 'oalint-test': 'node -e "process.stdout.write(JSON.stringify({findings:[],metrics:[]}))"' },
    }),
  );

  const runner = new ProcessRunner('npm');
  const execution = await runner.run(
    { ...manifest, runner: 'npm', entryPoint: 'oalint-test' },
    {
      platform: process.platform === 'win32' ? 'windows' : 'linux',
      cwd: root,
    },
  );

  assert.equal(execution.status, 'success');
  assert.equal(execution.metrics.length, 0);
});

test('execution result is converted to OALint result', () => {
  const execution = {
    status: 'execution-error' as const,
    exitCode: null,
    stdout: '',
    stderr: 'native failure',
    error: 'tool missing',
    timedOut: false,
    findings: [],
    metrics: [],
    startedAt: 100,
    endedAt: 150,
  };
  const result = executionToOalintResult({ ...manifest, runner: 'executable' }, execution);
  assert.equal(result.status, 'execution-error');
  assert.equal(result.executionError?.code, 'execution-error');
  assert.equal(result.executionError?.message, 'tool missing');
});

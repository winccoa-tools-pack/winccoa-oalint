import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const dockerSmoke = process.env.OALINT_DOCKER_SMOKE === '1';

test('Docker runner produces the same normalized success report', { skip: !dockerSmoke }, () => {
  const docker = spawnSync('docker', ['--version'], { encoding: 'utf8' });
  if (docker.status !== 0) {
    throw new Error(`Docker CLI unavailable: ${docker.stderr || docker.stdout}`);
  }

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-docker-smoke-'));
  fs.writeFileSync(
    path.join(root, 'check.js'),
    'process.stdout.write(JSON.stringify({findings:[],metrics:[{id:"docker-smoke",name:"Docker smoke",value:1}]}));\n',
  );

  const checksDir = path.join(root, 'checks');
  fs.mkdirSync(checksDir);
  fs.writeFileSync(
    path.join(checksDir, 'manifest.json'),
    JSON.stringify({
      id: 'winccoa.docker-smoke',
      name: 'Docker smoke',
      version: '1.0.0',
      runner: 'docker',
      entryPoint: 'node /workspace/check.js',
      platforms: ['linux', 'docker'],
      outputs: ['json'],
      docker: { image: 'node:26-alpine', workspace: '/workspace', args: ['--network', 'none'] },
    }),
  );

  const run = spawnSync(
    process.execPath,
    [
      path.resolve('dist/cjs/cli.js'),
      'run',
      '--check',
      'winccoa.docker-smoke',
      '--project-path',
      root,
      '--checks-dir',
      checksDir,
      '--format',
      'json',
    ],
    { encoding: 'utf8', timeout: 120_000 },
  );

  assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`);
  const report = JSON.parse(run.stdout);
  assert.equal(report.status, 'success');
  assert.equal(report.metrics[0].value, 1);
});

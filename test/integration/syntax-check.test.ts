import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const version = process.env.OALINT_SYNTAX_TEST_VERSION;
const syntaxCli = process.env.OALINT_SYNTAX_CHECK_CLI;

test('CLI reports real syntax findings for an unregistered project', { skip: !version || !syntaxCli }, () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-syntax-integration-'));
  const project = path.join(root, `project-${path.basename(root)}`);
  const config = path.join(project, 'config', 'config');
  try {
    fs.mkdirSync(path.join(project, 'scripts', 'libs'), { recursive: true });
    fs.writeFileSync(path.join(project, 'scripts', 'libs', 'valid.ctl'), 'main() { DebugN("ok"); }\n');
    fs.writeFileSync(
      path.join(project, 'scripts', 'libs', 'broken.ctl'),
      'hello() { DebugN("one"); }\nhello() { DebugN("two"); }\n',
    );
    const oalintConfig = path.join(root, 'oalint.json');
    const run = (checkOptions: Record<string, unknown>, subProjects: string[] = []) => {
      fs.writeFileSync(
        oalintConfig,
        JSON.stringify({
          version: 1,
          checks: ['winccoa.syntax-check'],
          checkOptions: { 'winccoa.syntax-check': checkOptions },
        }),
      );
      return spawnSync(
        process.execPath,
        [
          path.resolve('dist/cjs/cli.js'),
          'run',
          '--config',
          oalintConfig,
          '--project-path',
          project,
          '--winccoa-version',
          version!,
          ...subProjects.flatMap((subProject) => ['--sub-project-path', subProject]),
        ],
        { encoding: 'utf8', timeout: 120_000 },
      );
    };
    const valid = run({ mode: 'scripts', scriptsPath: 'libs/valid.ctl' });
    assert.equal(valid.status, 0, `${valid.stdout}\n${valid.stderr}`);
    assert.equal(JSON.parse(valid.stdout).status, 'success');
    assert.equal(fs.existsSync(config), false);

    const broken = run({ mode: 'scripts', scriptsPath: 'libs/broken.ctl' });
    assert.equal(broken.status, 1, `${broken.stdout}\n${broken.stderr}`);
    const report = JSON.parse(broken.stdout);
    assert.equal(report.status, 'findings');
    assert.equal(report.results[0].findings[0].locations[0].uri, 'scripts/libs/broken.ctl');
    assert.equal(fs.existsSync(config), false);

    fs.mkdirSync(path.join(project, 'panels'));
    fs.writeFileSync(path.join(project, 'panels', 'broken.pnl'), 'not a valid panel\n');
    const panel = run({ mode: 'panels', panelsPath: 'broken.pnl' });
    assert.equal(panel.status, 1, `${panel.stdout}\n${panel.stderr}`);
    const panelReport = JSON.parse(panel.stdout);
    assert.equal(panelReport.results[0].findings[0].locations[0].uri, 'panels/broken.pnl');

    const subProject = path.join(root, 'subproject');
    fs.mkdirSync(path.join(subProject, 'scripts', 'libs'), { recursive: true });
    fs.writeFileSync(
      path.join(subProject, 'scripts', 'libs', 'syntaxTestHelper.ctl'),
      'int syntaxTestHelper() { return 42; }\n',
    );
    fs.writeFileSync(
      path.join(project, 'scripts', 'libs', 'uses-subproject.ctl'),
      '#uses "syntaxTestHelper"\nmain() { DebugN(syntaxTestHelper()); }\n',
    );
    const withSubProject = run({ mode: 'scripts', scriptsPath: 'libs/uses-subproject.ctl' }, [subProject]);
    assert.equal(withSubProject.status, 0, `${withSubProject.stdout}\n${withSubProject.stderr}`);

    const missing = run({ mode: 'scripts', scriptsPath: 'libs/missing.ctl' });
    assert.equal(missing.status, 3, `${missing.stdout}\n${missing.stderr}`);
    assert.match(missing.stderr, /does not exist/);
    assert.equal(fs.existsSync(config), false);

    const timedOut = run({ mode: 'scripts', scriptsPath: 'libs/valid.ctl', timeout: 1 });
    assert.equal(timedOut.status, 3, `${timedOut.stdout}\n${timedOut.stderr}`);
    assert.equal(fs.existsSync(config), false);
  } finally {
    if (!fs.existsSync(config)) fs.rmSync(root, { recursive: true, force: true });
  }
});

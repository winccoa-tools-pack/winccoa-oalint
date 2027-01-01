import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  collectControlFiles,
  evaluateAreaMetrics,
  manifest,
  scriptLibraryCheck,
  type ScriptLibraryLimits,
} from '../../../src/checks/script-library/index.js';
import { CheckConfigurationError } from '../../../src/checks/types.js';
import { createDefaultRunnerRegistry } from '../../../src/runner.js';

const limits: ScriptLibraryLimits = {
  maxFileNloc: 20,
  maxFunctions: 1,
  maxAverageCcn: 10,
  maxFunctionNloc: 3,
  maxConstructorNloc: 2,
  maxFunctionCcn: 15,
  maxParameters: 1,
};

test('collects nested CTRL source files while keeping libraries separate and skipping compiled files', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-script-library-layout-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const scripts = path.join(root, 'scripts');
  const libraries = path.join(scripts, 'libs');
  fs.mkdirSync(path.join(scripts, 'nested'), { recursive: true });
  fs.mkdirSync(path.join(libraries, 'classes'), { recursive: true });
  fs.writeFileSync(path.join(scripts, 'main.ctl'), '');
  fs.writeFileSync(path.join(scripts, 'nested', 'other.CTL'), '');
  fs.writeFileSync(path.join(scripts, 'compiled.ctc'), '');
  fs.writeFileSync(path.join(libraries, 'classes', 'helper.ctl'), '');

  assert.deepEqual(collectControlFiles(scripts, libraries), [
    path.join(scripts, 'main.ctl'),
    path.join(scripts, 'nested', 'other.CTL'),
  ]);
  assert.deepEqual(collectControlFiles(libraries), [path.join(libraries, 'classes', 'helper.ctl')]);
  assert.deepEqual(collectControlFiles(path.join(root, 'missing')), []);
});

test('reports independent file and function limits with stable area-specific locations', () => {
  const result = evaluateAreaMetrics(
    path.resolve('project'),
    'scripts',
    [
      {
        filename: path.resolve('project/scripts/nested/my file.ctl'),
        nloc: 40,
        functions: [
          { name: 'Widget::Widget', startLine: 3, endLine: 5, nloc: 3, ccn: 2, parameterCount: 0 },
          { name: 'Widget::calculate', startLine: 8, endLine: 12, nloc: 4, ccn: 16, parameterCount: 2 },
        ],
      },
      {
        filename: path.resolve('project/scripts/high-average.ctl'),
        nloc: 6,
        functions: [{ name: 'complexEnough', startLine: 2, endLine: 4, nloc: 3, ccn: 12, parameterCount: 0 }],
      },
    ],
    limits,
  );

  assert.deepEqual(
    result.findings.map((finding) => finding.ruleId),
    [
      'scripts.file.max-nloc',
      'scripts.file.max-functions',
      'scripts.function.max-nloc',
      'scripts.function.max-nloc',
      'scripts.function.max-ccn',
      'scripts.function.max-parameters',
      'scripts.file.max-average-ccn',
    ],
  );
  assert.equal(result.findings[0].locations?.[0].uri, 'scripts/nested/my%20file.ctl');
  assert.equal(result.findings[2].locations?.[0].startLine, 3);
  assert.equal(result.findings[2].message, 'Widget::Widget contains 3 NLOC; the limit is 2.');
  assert.equal(result.findings[3].locations?.[0].startLine, 8);
  assert.equal(result.findings[6].locations?.[0].uri, 'scripts/high-average.ctl');
  assert.deepEqual(result.metrics, [
    { id: 'scripts-files', name: 'scripts CTRL files', value: 2, unit: 'files' },
    { id: 'scripts-nloc', name: 'scripts NLOC', value: 46, unit: 'lines' },
    { id: 'scripts-functions', name: 'scripts functions', value: 3, unit: 'functions' },
    { id: 'scripts-average-ccn', name: 'scripts average cyclomatic complexity', value: 10, unit: 'CCN' },
  ]);

  const libraries = evaluateAreaMetrics(path.resolve('project'), 'libraries', [], limits);
  assert.deepEqual(libraries.findings, []);
  assert.equal(libraries.metrics[0].id, 'libraries-files');
});

test('optional script roots return empty metrics without requiring Python or WinCC OA', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-script-library-empty-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const result = scriptLibraryCheck(root);
  assert.deepEqual(result.findings, []);
  assert.equal(result.metrics.length, 8);
  assert.ok(result.metrics.every((metric) => metric.value === 0));
  assert.equal(manifest.dependencies?.[0].minimum, '3.8');
});

test('validates independent script and library options via the generic runner', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-script-library-options-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  assert.throws(() => scriptLibraryCheck(root, { typo: true }), CheckConfigurationError);
  assert.throws(() => scriptLibraryCheck(root, { scripts: { maxFunctionCcn: -1 } }), CheckConfigurationError);
  assert.throws(() => scriptLibraryCheck(root, { libraries: { maxParameters: '10' } }), CheckConfigurationError);

  const runner = createDefaultRunnerRegistry();
  const invalid = await runner.run(manifest, { cwd: root, checkOptions: { libraries: { maxFunctions: -1 } } });
  assert.equal(invalid?.status, 'invalid-config');
});

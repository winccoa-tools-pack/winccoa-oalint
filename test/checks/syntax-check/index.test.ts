import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { interpretSyntaxReport, parseSyntaxDiagnostics, run } from '../../../src/checks/syntax-check/index.js';
import { CheckConfigurationError } from '../../../src/checks/types.js';

test('normalizes CTRL diagnostics with their actual file and line', () => {
  const project = path.resolve('sample-project');
  const file = path.join(project, 'scripts', 'libs', 'broken.ctl');
  const stderr = [
    'WCCOAui (0), 2026.12.31 11:07:51.827, CTRL, WARNING, 6/ctrl, Multiple definition of function "hello". Location:',
    `    Script: ${file}`,
    '    Line: 6',
    'WCCOAui (0), 2026.12.31 11:07:51.857, SYS, INFO, 2, Manager Stop',
  ].join('\n');
  const findings = parseSyntaxDiagnostics(stderr, project);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].ruleId, 'syntax.ctrl');
  assert.deepEqual(findings[0].locations, [{ uri: 'scripts/libs/broken.ctl', startLine: 6 }]);
});

test('normalizes a corrupt panel and preserves unclassified runtime errors', () => {
  const project = path.resolve('sample-project');
  const panel = path.join(project, 'panels', 'broken.pnl');
  const stderr = [
    'WCCOAui (0), 2026.12.31 11:07:51.827, IMPL, SEVERE, 51, Parameter incorrect, LangText, read, out of sync - LANG: expected',
    `WCCOAui (0), 2026.12.31 11:07:51.827, SYS, WARNING, 44/uim, The panel could not be read: ${panel}, File ${panel} seems to be corrupted.`,
  ].join('\n');
  const findings = parseSyntaxDiagnostics(stderr, project);
  assert.equal(findings.length, 1);
  assert.deepEqual(findings[0].locations, [{ uri: 'panels/broken.pnl', startLine: 1 }]);
  assert.throws(
    () => parseSyntaxDiagnostics('WCCOAui (0), now, SYS, SEVERE, 15, Project not registered', project),
    /unclassified error/,
  );
});

test('rejects invalid check options and missing version', () => {
  const projectRoot = path.resolve('sample-project');
  assert.throws(() => run({ projectRoot, options: { mode: 'invalid' } }), CheckConfigurationError);
  assert.throws(() => run({ projectRoot, options: { timeout: 0 } }), CheckConfigurationError);
  assert.throws(() => run({ projectRoot }), /--winccoa-version/);
});

test('rejects invalid or inconsistent execution reports instead of reporting success', () => {
  const project = path.resolve('sample-project');
  const report = {
    schemaVersion: 1,
    status: 'completed',
    result: { success: true, exitCode: 0, stdout: '', stderr: '' },
  };
  assert.deepEqual(interpretSyntaxReport(report, 0, project, ''), { findings: [], metrics: [] });
  assert.throws(() => interpretSyntaxReport({ schemaVersion: 2 }, 0, project, ''), /Invalid/);
  assert.throws(() => interpretSyntaxReport(report, 2, project, 'failed'), /exited unexpectedly/);
  assert.throws(
    () => interpretSyntaxReport({ ...report, result: { ...report.result, exitCode: 1 } }, 0, project, ''),
    /non-zero/,
  );
  assert.throws(
    () => interpretSyntaxReport({ schemaVersion: 1, status: 'error', message: 'cleanup failed' }, 2, project, ''),
    /cleanup failed/,
  );
  assert.throws(
    () =>
      interpretSyntaxReport(
        { ...report, result: { ...report.result, success: false, exitCode: 1 } },
        2,
        project,
        '',
      ),
    /without a recognized diagnostic/,
  );
});

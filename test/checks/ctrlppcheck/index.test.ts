import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  manifest,
  parseCtrlPPCheckJson,
  parseCtrlPPCheckText,
  resolveCtrlPPCheckExecutable,
} from '../../../src/checks/ctrlppcheck/index.js';

test('CtrlPPCheck module owns its manifest and dependency preflight', () => {
  assert.equal(manifest.id, 'winccoa.ctrlppcheck');
  assert.equal(manifest.dependencies?.[0].id, 'ctrlppcheck');
});

test('CtrlPPCheck preflight requires executable or environment path', () => {
  const missing = resolveCtrlPPCheckExecutable({});
  assert.equal(missing.available, false);
  assert.match(missing.remediation, /OALINT_CTRLPPCHECK_PATH/);

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-ctrlppcheck-'));
  const executable = path.join(root, 'ctrlppcheck');
  fs.writeFileSync(executable, '');

  const configured = resolveCtrlPPCheckExecutable({ OALINT_CTRLPPCHECK_PATH: executable });
  assert.equal(configured.available, true);
  assert.equal(configured.executable, executable);
});

test('CtrlPPCheck JSON issues are normalized', () => {
  const root = path.resolve('C:/ws/example');
  const findings = parseCtrlPPCheckJson(
    JSON.stringify({
      issues: [
        {
          ruleId: 'unusedVariable',
          message: 'Variable is unused',
          file: 'C:/ws/example/scripts/test.ctl',
          line: 42,
        },
      ],
    }),
    root,
  );

  assert.equal(findings.length, 1);
  assert.equal(findings[0].ruleId, 'ctrlppcheck.unusedVariable');
  assert.equal(findings[0].locations?.[0].startLine, 42);
  assert.equal(findings[0].fingerprint.includes('scripts/test.ctl'), true);
});

test('CtrlPPCheck text issues are normalized', () => {
  const root = path.resolve('ws/example');
  const file = path.join(root, 'scripts', 'test.ctl');
  const findings = parseCtrlPPCheckText(`${file}:12:3: [unusedVariable] Variable is unused`, root);

  assert.equal(findings.length, 1);
  assert.equal(findings[0].ruleId, 'ctrlppcheck.unusedVariable');
  assert.equal(findings[0].locations?.[0].uri, 'scripts/test.ctl');
});

test('CtrlPPCheck invalid or empty output has no findings', () => {
  assert.deepEqual(parseCtrlPPCheckJson('', 'C:/ws/example'), []);
  assert.deepEqual(parseCtrlPPCheckJson('not json', 'C:/ws/example'), []);
  assert.deepEqual(parseCtrlPPCheckJson('{"issues":"not-an-array"}', 'C:/ws/example'), []);
});

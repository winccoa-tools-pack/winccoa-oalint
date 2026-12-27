import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { getBuiltInCheckManifests, markdownCheck } from '../../src/checks.js';

test('built-in markdown manifest is discoverable', () => {
  const manifests = getBuiltInCheckManifests();
  assert.equal(manifests.length, 3);
  assert.equal(manifests[0].id, 'winccoa.markdown');
  assert.equal(manifests[1].id, 'winccoa.ctrlppcheck');
  assert.equal(manifests[2].id, 'winccoa.pictures');
  assert.equal(manifests[0].runner, 'node');
});

test('markdown check finds overlong file lines', () => {
  const fixture = path.resolve(process.cwd(), 'test/fixtures/markdown/overlong.md');
  const result = markdownCheck(fixture);

  assert.equal(result.findings.length, 1);
  assert.equal(result.findings[0].ruleId, 'markdownlint.MD013');
  assert.equal(result.findings[0].locations?.[0].startLine, 3);
  assert.equal(result.metrics[0].value, 1);
});

test('markdown check scans directories and ignores missing paths', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-markdown-'));
  fs.writeFileSync(path.join(root, 'long.md'), `# Test\n\n${'x'.repeat(161)}\n\n`);
  fs.writeFileSync(path.join(root, 'short.txt'), 'x'.repeat(161));

  const directoryResult = markdownCheck(root);
  assert.equal(directoryResult.findings.length >= 1, true);
  assert.equal(directoryResult.metrics[0].value, 1);

  const missing = markdownCheck(path.join(root, 'missing.md'));
  assert.equal(missing.findings.length, 0);
  assert.equal(missing.metrics[0].value, 0);
});

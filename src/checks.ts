import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import type { CheckManifest, Finding, Metric } from './types.js';

export interface CheckExecution {
  findings: Finding[];
  metrics: Metric[];
}

export function markdownCheck(project: string): CheckExecution {
  const resolved = path.resolve(project);
  const files =
    fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()
      ? collectMarkdownFiles(resolved)
      : fs.existsSync(resolved) && resolved.toLowerCase().endsWith('.md')
        ? [resolved]
        : [];

  const findings: Finding[] = [];
  let lineCount = 0;

  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    lineCount += text.split(/\r?\n/).length;

    const relative = path.relative(process.cwd(), file).replace(/\\/g, '/') || path.basename(file);
    const command = process.platform === 'win32' ? 'cmd.exe' : 'npx';
    const args =
      process.platform === 'win32'
        ? ['/d', '/c', 'npx', 'markdownlint', '--json', '--stdin']
        : ['markdownlint', '--json', '--stdin'];
    const result = spawnSync(command, args, {
      cwd: process.cwd(),
      encoding: 'utf8',
      timeout: 30_000,
      env: process.env,
      input: text,
    });

    if (result.error) continue;

    const payload =
      typeof result.stdout === 'string' && result.stdout.trim()
        ? result.stdout.trim()
        : typeof result.stderr === 'string'
          ? result.stderr.trim()
          : '';
    if (!payload) continue;

    let issues: Array<Record<string, unknown>> = [];
    try {
      issues = JSON.parse(payload) as Array<Record<string, unknown>>;
    } catch {
      continue;
    }

    for (const issue of issues) {
      const ruleNames = Array.isArray(issue.ruleNames)
        ? issue.ruleNames.filter((value): value is string => typeof value === 'string')
        : [];
      const ruleId = ruleNames[0] ?? 'MD000';
      const ruleName = ruleNames[1] ?? ruleId;
      const lineNumber = typeof issue.lineNumber === 'number' ? issue.lineNumber : 1;
      const detail = typeof issue.errorDetail === 'string' ? issue.errorDetail : '';
      const description = typeof issue.ruleDescription === 'string' ? issue.ruleDescription : ruleName;
      findings.push({
        ruleId: `markdownlint.${ruleId}`,
        message: detail ? `${description}: ${detail}` : description,
        severity: 'warning',
        fingerprint: `markdownlint.${ruleId}|${relative}|${lineNumber}|${detail}`,
        locations: [{ uri: relative, startLine: lineNumber }],
        fixes:
          issue.fixInfo && typeof issue.fixInfo === 'object'
            ? ['Apply the Markdownlint fix suggested for this rule.']
            : [],
      });
    }
  }

  return {
    findings,
    metrics: [
      { id: 'markdown-files', name: 'Markdown files', value: files.length, unit: 'files' },
      { id: 'markdown-lines', name: 'Markdown lines', value: lineCount, unit: 'lines' },
    ],
  };
}

function collectMarkdownFiles(root: string): string[] {
  const result: string[] = [];
  const pending = [root];

  while (pending.length > 0) {
    const directory = pending.pop()!;
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist') continue;
      const fullPath = path.join(directory, entry.name);
      if (entry.isDirectory()) pending.push(fullPath);
      if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) result.push(fullPath);
    }
  }

  return result.sort();
}

export function getBuiltInCheckManifests(): CheckManifest[] {
  return [
    {
      id: 'winccoa.markdown',
      name: 'Markdownlint check',
      description: 'Runs the standard Markdownlint rules against Markdown files.',
      version: '1.0.0',
      visibility: 'public',
      runner: 'node',
      entryPoint: 'built-in:markdown',
      platforms: ['windows', 'linux', 'macos', 'docker'],
      outputs: ['sarif', 'json'],
    },
    {
      id: 'winccoa.ctrlppcheck',
      name: 'CtrlPPCheck adapter',
      description: 'Runs an external CtrlPPCheck executable and normalizes its findings.',
      version: '1.0.0',
      visibility: 'public',
      runner: 'executable',
      entryPoint: 'ctrlppcheck',
      platforms: ['windows', 'linux', 'docker'],
      outputs: ['sarif', 'json'],
      dependencies: [
        {
          id: 'ctrlppcheck',
          kind: 'executable',
          minimum: '1.0.0',
          remediation: 'Install CtrlPPCheck or set OALINT_CTRLPPCHECK_PATH to the executable path.',
        },
      ],
    },
    {
      id: 'winccoa.pictures',
      name: 'Picture file check',
      description: 'Checks file sizes and extensions in the project pictures directory.',
      version: '1.0.0',
      visibility: 'public',
      runner: 'node',
      entryPoint: 'built-in:pictures',
      platforms: ['windows', 'linux', 'macos', 'docker'],
      outputs: ['sarif', 'json'],
    },
  ];
}

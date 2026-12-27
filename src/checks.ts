import fs from 'node:fs';
import path from 'node:path';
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
    const lines = text.split(/\r?\n/);
    lineCount += lines.length;

    lines.forEach((line, index) => {
      if (line.length <= 160) return;
      const relative = path.relative(process.cwd(), file).replace(/\\/g, '/') || path.basename(file);
      findings.push({
        ruleId: 'winccoa.markdown.LineLength',
        message: `Markdown line exceeds 160 characters (actual ${line.length}).`,
        severity: 'warning',
        fingerprint: `winccoa.markdown.LineLength|${relative}|${index + 1}`,
        locations: [{ uri: relative, startLine: index + 1 }],
        fixes: ['Wrap the line to 160 characters or fewer.'],
      });
    });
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
      name: 'Markdown line-length check',
      description: 'Finds Markdown lines longer than 160 characters.',
      version: '1.0.0',
      visibility: 'public',
      runner: 'node',
      entryPoint: 'built-in:markdown',
      platforms: ['windows', 'linux', 'macos', 'docker'],
      outputs: ['sarif', 'json'],
    },
  ];
}

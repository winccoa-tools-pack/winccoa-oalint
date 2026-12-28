import { existsSync } from 'node:fs';
import path from 'node:path';
import type { CheckManifest, Finding } from '../../types.js';
import type { BuiltInCheckModule } from '../types.js';

export const manifest: CheckManifest = {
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
};

export interface CtrlPPCheckExecution {
  executable: string;
  available: boolean;
  remediation: string;
}

export const module: BuiltInCheckModule = { manifest };

export function resolveCtrlPPCheckExecutable(env: NodeJS.ProcessEnv = process.env): CtrlPPCheckExecution {
  const configured = env.OALINT_CTRLPPCHECK_PATH?.trim();
  const executable = configured || 'ctrlppcheck';

  if (configured) {
    const resolved = path.resolve(configured);
    if (existsSync(resolved)) {
      return {
        executable: resolved,
        available: true,
        remediation: '',
      };
    }
  }

  return {
    executable,
    available: false,
    remediation: 'Install CtrlPPCheck or set OALINT_CTRLPPCHECK_PATH to the executable path.',
  };
}

export function parseCtrlPPCheckJson(stdout: string, projectRoot: string): Finding[] {
  const trimmed = stdout.trim();
  if (!trimmed) return [];

  try {
    const parsed = JSON.parse(trimmed) as unknown;
    const issues = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).issues)
        ? ((parsed as Record<string, unknown>).issues as unknown[])
        : [];

    return issues.flatMap((issue) => {
      if (!issue || typeof issue !== 'object') return [];
      const record = issue as Record<string, unknown>;
      const ruleId =
        typeof record.ruleId === 'string'
          ? record.ruleId
          : typeof record.id === 'string'
            ? record.id
            : 'ctrlppcheck.unknown';
      const message =
        typeof record.message === 'string'
          ? record.message
          : typeof record.description === 'string'
            ? record.description
            : 'CtrlPPCheck reported an issue.';
      const file = typeof record.file === 'string' ? record.file : typeof record.path === 'string' ? record.path : '';
      const line = typeof record.line === 'number' ? record.line : 1;
      const uri = file ? path.relative(projectRoot, path.resolve(projectRoot, file)).replace(/\\/g, '/') : '';

      return [
        {
          ruleId: `ctrlppcheck.${ruleId}`,
          message,
          severity: 'warning' as const,
          fingerprint: `ctrlppcheck.${ruleId}|${uri}|${line}|${message}`,
          locations: uri ? [{ uri, startLine: line }] : undefined,
        },
      ];
    });
  } catch {
    return parseCtrlPPCheckText(stdout, projectRoot);
  }
}

export function parseCtrlPPCheckText(stdout: string, projectRoot: string): Finding[] {
  const findings: Finding[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const match = line.match(/^(.+):(\d+):(?:\d+:)?\s*(?:\[([^\]]+)\]\s*)?(.*)$/);
    if (!match) continue;

    const [, file, lineText, ruleId, message] = match;
    const parsedLine = Number.parseInt(lineText, 10);
    const normalizedFile = file.replace(/:\d+$/, '').trim();
    const uri =
      path.relative(projectRoot, path.resolve(projectRoot, normalizedFile)).replace(/\\/g, '/') || normalizedFile;
    const id = ruleId || 'unknown';
    const text = message?.trim() || 'CtrlPPCheck reported an issue.';

    findings.push({
      ruleId: `ctrlppcheck.${id}`,
      message: text,
      severity: 'warning',
      fingerprint: `ctrlppcheck.${id}|${uri}|${parsedLine}|${text}`,
      locations: [{ uri, startLine: parsedLine }],
    });
  }
  return findings;
}

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { CheckManifest, Finding, OalintResult, Platform, RunnerType } from './types.js';
import { getBuiltInCheckManifests } from './checks.js';

export const exitCodes = Object.freeze({
  success: 0,
  findings: 1,
  invalidConfig: 2,
  executionError: 3,
  missingDependency: 4,
});

export const schemaBaseUrl = 'https://winccoa-tools-pack.github.io/winccoa-oalint/schemas/v1';

export function normalizePlatform(platform: NodeJS.Platform = process.platform): Platform {
  if (platform === 'win32') return 'windows';
  if (platform === 'linux') return 'linux';
  if (platform === 'darwin') return 'macos';
  return 'linux';
}

export function isCheckManifest(value: unknown): value is CheckManifest {
  if (!value || typeof value !== 'object') return false;
  const manifest = value as Partial<CheckManifest>;
  return (
    typeof manifest.id === 'string' &&
    typeof manifest.name === 'string' &&
    typeof manifest.version === 'string' &&
    typeof manifest.runner === 'string' &&
    typeof manifest.entryPoint === 'string' &&
    Array.isArray(manifest.platforms) &&
    Array.isArray(manifest.outputs)
  );
}

export function discoverCheckManifests(checksDir: string): CheckManifest[] {
  const manifests: CheckManifest[] = getBuiltInCheckManifests();
  if (!existsSync(checksDir)) return manifests.sort((left, right) => left.id.localeCompare(right.id));

  const pending = [path.resolve(checksDir)];

  while (pending.length > 0) {
    const directory = pending.pop()!;
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const fullPath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        pending.push(fullPath);
      } else if (entry.isFile() && entry.name === 'manifest.json') {
        try {
          const value = JSON.parse(readFileSync(fullPath, 'utf8')) as unknown;
          if (isCheckManifest(value)) manifests.push(value);
        } catch {
          // Invalid manifests are reported by list/validate commands; discovery
          // intentionally skips malformed JSON here.
        }
      }
    }
  }

  return manifests.sort((left, right) => left.id.localeCompare(right.id));
}

export function preflightDependencies(manifest: CheckManifest, platform: Platform): { ok: boolean; missing: string[] } {
  const missing: string[] = [];

  if (!manifest.platforms.includes(platform) && platform !== 'macos') {
    missing.push(`Check '${manifest.id}' does not support platform '${platform}'.`);
  }

  for (const dependency of manifest.dependencies ?? []) {
    if (dependency.kind === 'file' && dependency.path && !existsSync(dependency.path)) {
      missing.push(`${dependency.id}: ${dependency.path} was not found. ${dependency.remediation ?? ''}`.trim());
    }
  }

  return { ok: missing.length === 0, missing };
}

export function createOalintResult(
  check: CheckManifest,
  findings: Finding[] = [],
  metrics: OalintResult['metrics'] = [],
  startedAt = Date.now(),
): OalintResult {
  return {
    $schema: `${schemaBaseUrl}/result.schema.json`,
    schemaVersion: '1.0',
    status: findings.length > 0 ? 'findings' : 'success',
    checkId: check.id,
    findings,
    metrics,
    execution: {
      platform: normalizePlatform(),
      durationMs: Math.max(0, Date.now() - startedAt),
      runner: check.runner,
      entryPoint: check.entryPoint,
    },
  };
}

export function createSarifResult(
  check: CheckManifest,
  findings: Finding[],
  execution: Partial<OalintResult['execution']> = {},
  executionError?: OalintResult['executionError'],
) {
  const run = {
    platform: execution.platform ?? normalizePlatform(),
    durationMs: execution.durationMs ?? 0,
    runner: execution.runner ?? check.runner,
    entryPoint: execution.entryPoint ?? check.entryPoint,
  };
  const rules = [
    ...new Map(
      findings.map((finding) => [
        finding.ruleId,
        {
          id: finding.ruleId,
          name: finding.ruleId,
          shortDescription: { text: finding.message },
        },
      ]),
    ).values(),
  ];

  return {
    version: '2.1.0',
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    runs: [
      {
        tool: {
          driver: {
            name: 'OALint',
            informationUri: 'https://github.com/winccoa-tools-pack/winccoa-oalint',
            rules,
          },
        },
        properties: {
          checkId: check.id,
          checkVersion: check.version,
          schemaVersion: '1.0',
          platform: run.platform,
          durationMs: run.durationMs,
          runner: run.runner,
          entryPoint: run.entryPoint,
        },
        ...(executionError
          ? {
              invocations: [
                {
                  executionSuccessful: false,
                  toolExecutionNotifications: [
                    {
                      level: 'error',
                      message: { text: executionError.message },
                      descriptor: { id: executionError.code },
                    },
                  ],
                },
              ],
            }
          : {}),
        results: findings.map((finding) => ({
          ruleId: finding.ruleId,
          level: finding.severity === 'error' ? 'error' : finding.severity === 'warning' ? 'warning' : 'note',
          message: { text: finding.message },
          fingerprints: { oalintV1: finding.fingerprint },
          locations: (finding.locations ?? []).map((location) => ({
            physicalLocation: {
              artifactLocation: { uri: location.uri },
              region: {
                startLine: location.startLine,
                startColumn: location.startColumn,
                endLine: location.endLine,
                endColumn: location.endColumn,
              },
            },
          })),
          fixes: (finding.fixes ?? []).map((description) => ({ description: { text: description } })),
        })),
      },
    ],
  };
}

export function runnerLabel(runner: RunnerType): string {
  return runner;
}

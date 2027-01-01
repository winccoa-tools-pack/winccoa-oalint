import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type {
  CheckManifest,
  Finding,
  OalintConfig,
  OalintResult,
  OalintRunResult,
  OutputFormat,
  Platform,
  RunnerType,
} from './types.js';
import { getBuiltInCheckManifests } from './checks.js';

export const exitCodes = Object.freeze({
  success: 0,
  findings: 1,
  invalidConfig: 2,
  executionError: 3,
  missingDependency: 4,
});

export const schemaBaseUrl = 'https://winccoa-tools-pack.github.io/winccoa-oalint/schemas/v1';

export class ConfigFileError extends Error {}

const configProperties = new Set(['$schema', 'version', 'checks', 'exclude', 'outputs', 'checkOptions']);
const outputFormats = new Set<OutputFormat>(['sarif', 'json', 'html', 'junit']);

export function isOalintConfig(value: unknown): value is OalintConfig {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const config = value as Record<string, unknown>;
  if (Object.keys(config).some((key) => !configProperties.has(key))) return false;
  if (config.version !== 1 || !Array.isArray(config.checks)) return false;
  if (config.checks.some((check) => typeof check !== 'string' || check.length === 0)) return false;
  if (new Set(config.checks).size !== config.checks.length) return false;
  if (config.$schema !== undefined && config.$schema !== `${schemaBaseUrl}/config.schema.json`) return false;
  if (config.exclude !== undefined) {
    if (
      !Array.isArray(config.exclude) ||
      config.exclude.some((pattern) => typeof pattern !== 'string' || pattern.length === 0) ||
      new Set(config.exclude).size !== config.exclude.length
    ) {
      return false;
    }
  }
  if (config.outputs !== undefined) {
    if (
      !Array.isArray(config.outputs) ||
      config.outputs.some((format) => typeof format !== 'string' || !outputFormats.has(format as OutputFormat)) ||
      new Set(config.outputs).size !== config.outputs.length
    ) {
      return false;
    }
  }
  if (config.checkOptions !== undefined) {
    if (!config.checkOptions || typeof config.checkOptions !== 'object' || Array.isArray(config.checkOptions)) {
      return false;
    }
    for (const [checkId, options] of Object.entries(config.checkOptions)) {
      if (!config.checks.includes(checkId)) return false;
      if (!options || typeof options !== 'object' || Array.isArray(options)) return false;
    }
  }
  return true;
}

export function loadOalintConfig(filePath: string): OalintConfig {
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(filePath, 'utf8')) as unknown;
  } catch (error) {
    throw new ConfigFileError(
      `Could not read OALint config '${filePath}': ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (!isOalintConfig(value)) {
    throw new ConfigFileError(`Invalid OALint config '${filePath}'. Validate it against the public config schema.`);
  }
  return value;
}

export function normalizePlatform(platform: NodeJS.Platform = process.platform): Platform {
  if (platform === 'win32') return 'windows';
  if (platform === 'linux') return 'linux';
  if (platform === 'darwin') return 'macos';
  return 'linux';
}

export function isCheckManifest(value: unknown): value is CheckManifest {
  if (!value || typeof value !== 'object') return false;
  const manifest = value as Partial<CheckManifest>;
  const validWorkingDirectory =
    manifest.workingDirectory === undefined ||
    (typeof manifest.workingDirectory === 'string' && manifest.workingDirectory.trim().length > 0);
  const validEnvironment =
    manifest.env === undefined ||
    (typeof manifest.env === 'object' &&
      manifest.env !== null &&
      !Array.isArray(manifest.env) &&
      Object.values(manifest.env).every((item) => typeof item === 'string'));
  const docker = manifest.docker as Partial<import('./types.js').DockerRunnerConfig> | undefined;
  const validDocker =
    docker === undefined ||
    (typeof docker === 'object' &&
      typeof docker.image === 'string' &&
      docker.image.trim().length > 0 &&
      (docker.workspace === undefined ||
        (typeof docker.workspace === 'string' && docker.workspace.trim().length > 0)) &&
      (docker.args === undefined ||
        (Array.isArray(docker.args) && docker.args.every((item) => typeof item === 'string'))));
  return (
    typeof manifest.id === 'string' &&
    typeof manifest.name === 'string' &&
    typeof manifest.version === 'string' &&
    typeof manifest.runner === 'string' &&
    typeof manifest.entryPoint === 'string' &&
    Array.isArray(manifest.platforms) &&
    Array.isArray(manifest.outputs) &&
    validWorkingDirectory &&
    validEnvironment &&
    validDocker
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

export function createOalintRunResult(results: OalintResult[]): OalintRunResult {
  const errorCount = results.filter(
    (result) => result.status === 'execution-error' || result.status === 'invalid-config',
  ).length;
  const findingCount = results.reduce((count, result) => count + result.findings.length, 0);
  const status = results.some((result) => result.status === 'invalid-config')
    ? 'invalid-config'
    : errorCount > 0
      ? 'execution-error'
      : findingCount > 0
        ? 'findings'
        : 'success';

  return {
    $schema: `${schemaBaseUrl}/run-result.schema.json`,
    schemaVersion: '1.0',
    status,
    results,
    summary: { checkCount: results.length, findingCount, errorCount },
  };
}

export function filterExcludedFindings(findings: Finding[], excludes: string[] = []): Finding[] {
  if (excludes.length === 0) return findings;
  const normalizeUri = (uri: string): string =>
    uri
      .replace(/\\/g, '/')
      .split('/')
      .map((segment) => {
        try {
          return decodeURIComponent(segment);
        } catch {
          return segment;
        }
      })
      .join('/');
  return findings.flatMap((finding) => {
    if (!finding.locations || finding.locations.length === 0) return [finding];
    const locations = finding.locations.filter(
      ({ uri }) => !excludes.some((pattern) => path.posix.matchesGlob(normalizeUri(uri), normalizeUri(pattern))),
    );
    return locations.length > 0 ? [{ ...finding, locations }] : [];
  });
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
          ...(finding.helpUri ? { helpUri: finding.helpUri } : {}),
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
          ...(finding.fixes?.length ? { properties: { suggestedFixes: finding.fixes } } : {}),
        })),
      },
    ],
  };
}

export function createSarifFromOalintResult(result: OalintResult) {
  const manifest: CheckManifest = {
    id: result.checkId,
    name: result.checkId,
    version: '1.0.0',
    runner: result.execution.runner,
    entryPoint: result.execution.entryPoint,
    platforms: [result.execution.platform],
    outputs: ['sarif', 'json'],
  };
  return createSarifResult(manifest, result.findings, result.execution, result.executionError);
}

export function createSarifExportResult(value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ConfigFileError('The export input must contain a normalized OALint JSON result or run result.');
  }
  const record = value as Record<string, unknown>;
  const results = Array.isArray(record.results) ? record.results : typeof record.checkId === 'string' ? [value] : [];
  if (results.length === 0) {
    throw new ConfigFileError('The export input has no OALint normalized results.');
  }
  const sarifRuns = results.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const normalized = item as OalintResult;
    if (typeof normalized.checkId !== 'string' || !normalized.execution) return [];
    return createSarifFromOalintResult(normalized).runs;
  });
  if (sarifRuns.length === 0) {
    throw new ConfigFileError('The export input contains no valid OALint normalized results.');
  }
  return {
    version: '2.1.0',
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    runs: sarifRuns,
  };
}

export function createSarifRunResult(results: Array<{ manifest: CheckManifest; result: OalintResult }>) {
  return {
    version: '2.1.0',
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    runs: results.flatMap(
      ({ manifest, result }) =>
        createSarifResult(manifest, result.findings, result.execution, result.executionError).runs,
    ),
  };
}

export function runnerLabel(runner: RunnerType): string {
  return runner;
}

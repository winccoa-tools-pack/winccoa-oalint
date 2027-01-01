import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  createOalintRunResult,
  createSarifExportResult,
  createSarifResult,
  createSarifRunResult,
  discoverCheckManifests,
  exitCodes,
  filterExcludedFindings,
  loadOalintConfig,
  normalizePlatform,
  preflightDependencies,
  schemaBaseUrl,
} from './core.js';
import { createDefaultRunnerRegistry, executionToOalintResult } from './runner.js';
import { isWinccoaVersion } from './checks/types.js';
import type { CheckManifest, OalintResult } from './types.js';
import type { RunnerExecution } from './runner.js';

export interface CliIo {
  log(message: string): void;
  error(message: string): void;
}

export interface CliOptions {
  [key: string]: string | string[] | boolean | undefined;
}

export function parseArgs(argv: string[]): { command: string; options: CliOptions } {
  const command = argv[0] ?? 'help';
  const options: CliOptions = {};

  for (let index = 1; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg.startsWith('--')) continue;
    const key = arg.slice(2);
    const value = argv[index + 1];
    if (value && !value.startsWith('--')) {
      if (key === 'sub-project-path') {
        const existing = options[key];
        options[key] = Array.isArray(existing) ? [...existing, value] : existing === undefined ? [value] : true;
      } else {
        options[key] = value;
      }
      index += 1;
    } else {
      options[key] = true;
    }
  }

  return { command, options };
}

const help = `OALint - unified WinCC OA static analysis

Usage:
  oalint list [--checks-dir <path>]
  oalint doctor [--checks-dir <path>]
  oalint run --check <id> | --config <path> --project-path <path> [--winccoa-version <version>] [--sub-project-path <path> ...] [--checks-dir <path>] [--format sarif|json] [--out <path>]
  oalint export --in <path> [--format sarif|json] [--out <path>]
  oalint init --template <npm|python|ctrl|executable> [--out <path>]
  oalint schema --check <name>

Exit codes:
  0 success
  1 findings
  2 invalid configuration
  3 execution error
  4 missing dependency
`;

function failedExecution(message: string, errorCode = 'execution-error'): RunnerExecution {
  const startedAt = Date.now();
  return {
    status: 'execution-error',
    exitCode: null,
    stdout: '',
    stderr: '',
    error: message,
    errorCode,
    timedOut: false,
    findings: [],
    metrics: [],
    startedAt,
    endedAt: Date.now(),
  };
}

function filterResultFindings(result: OalintResult, excludes: string[]): OalintResult {
  if (result.status !== 'findings' || excludes.length === 0) return result;
  const findings = filterExcludedFindings(result.findings, excludes);
  return {
    ...result,
    status: findings.length > 0 ? 'findings' : 'success',
    findings,
  };
}

export async function main(
  argv: string[] = process.argv.slice(2),
  io: CliIo = console,
  signal?: AbortSignal,
): Promise<number> {
  const { command, options } = parseArgs(argv);

  if (command === '--help' || command === '-h' || command === 'help') {
    io.log(help.trim());
    return exitCodes.success;
  }

  const checksDir =
    typeof options['checks-dir'] === 'string' ? options['checks-dir'] : path.resolve(process.cwd(), 'checks');

  if (command === 'list') {
    const manifests = discoverCheckManifests(checksDir);
    if (manifests.length === 0) {
      io.log('No OALint checks registered.');
      return exitCodes.success;
    }
    io.log(manifests.map((manifest) => `${manifest.id}\t${manifest.name}\t${manifest.version}`).join('\n'));
    return exitCodes.success;
  }

  if (command === 'doctor') {
    const manifests = discoverCheckManifests(checksDir);
    const platform = normalizePlatform();
    if (manifests.length === 0) {
      io.log(JSON.stringify({ platform, ok: true, missing: [] }, null, 2));
      return exitCodes.success;
    }

    const missing: string[] = [];
    for (const manifest of manifests) {
      const report = preflightDependencies(manifest, platform);
      missing.push(...report.missing);
    }

    io.log(JSON.stringify({ platform, ok: missing.length === 0, missing }, null, 2));
    return missing.length === 0 ? exitCodes.success : exitCodes.missingDependency;
  }

  if (command === 'run') {
    if (options.project !== undefined) {
      io.error('--project is not supported. Use --project-path with a filesystem path.');
      return exitCodes.invalidConfig;
    }
    const projectPath = options['project-path'];
    if (typeof projectPath !== 'string' || projectPath.trim() === '') {
      io.error('Missing or invalid required option: --project-path');
      return exitCodes.invalidConfig;
    }

    if (options.dependency !== undefined || options['sub-project'] !== undefined) {
      io.error('Use --sub-project-path with a filesystem path; project names are not supported.');
      return exitCodes.invalidConfig;
    }

    if (
      options['sub-project-path'] !== undefined &&
      (!Array.isArray(options['sub-project-path']) || options['sub-project-path'].some((item) => item.trim() === ''))
    ) {
      io.error('Invalid --sub-project-path option. Provide a path for each occurrence.');
      return exitCodes.invalidConfig;
    }

    const winccoaVersion = options['winccoa-version'];
    if (winccoaVersion !== undefined && !isWinccoaVersion(winccoaVersion)) {
      io.error('Invalid --winccoa-version. Provide a version such as 3.22.');
      return exitCodes.invalidConfig;
    }

    const configPath = options.config;
    const hasConfig = configPath !== undefined;
    if (hasConfig && typeof configPath !== 'string') {
      io.error('Invalid --config option. Provide a path to an OALint JSON config file.');
      return exitCodes.invalidConfig;
    }

    let config;
    if (typeof configPath === 'string') {
      try {
        config = loadOalintConfig(path.resolve(configPath));
      } catch (error) {
        io.error(error instanceof Error ? error.message : String(error));
        return exitCodes.invalidConfig;
      }
    }

    const requestedIds = config
      ? typeof options.check === 'string'
        ? [options.check]
        : config.checks
      : typeof options.check === 'string'
        ? [options.check]
        : [];
    if (requestedIds.length === 0) {
      io.error(
        config ? 'The OALint config must select at least one check.' : 'Missing required option: --check or --config.',
      );
      return exitCodes.invalidConfig;
    }
    if (config && typeof options.check === 'string' && !config.checks.includes(options.check)) {
      io.error(`Check '${options.check}' is not listed in the OALint config.`);
      return exitCodes.invalidConfig;
    }

    const supportedFormats = ['json', 'sarif'] as const;
    const requestedFormat = typeof options.format === 'string' ? options.format : undefined;
    const configuredFormat = config?.outputs?.find((output) =>
      supportedFormats.includes(output as (typeof supportedFormats)[number]),
    );
    const format = requestedFormat ?? configuredFormat ?? 'json';
    if (
      !supportedFormats.includes(format as (typeof supportedFormats)[number]) ||
      (config?.outputs !== undefined &&
        requestedFormat !== undefined &&
        !config.outputs.includes(requestedFormat as 'json' | 'sarif')) ||
      (config?.outputs !== undefined && config.outputs.length > 0 && !configuredFormat && requestedFormat === undefined)
    ) {
      io.error('Unsupported output format. Configured runs currently support json and sarif.');
      return exitCodes.invalidConfig;
    }

    const availableManifests = discoverCheckManifests(checksDir);
    const manifests: CheckManifest[] = [];
    for (const id of requestedIds) {
      const manifest = availableManifests.find((check) => check.id === id);
      if (!manifest) {
        io.error(`Unknown check '${id}'. Run 'oalint list' to see registered checks.`);
        return exitCodes.invalidConfig;
      }
      manifests.push(manifest);
    }

    const platform = normalizePlatform();
    const registry = createDefaultRunnerRegistry();
    const results: Array<{ manifest: CheckManifest; result: OalintResult; errorCode?: string }> = [];
    for (const manifest of manifests) {
      const preflight = preflightDependencies(manifest, platform);
      const execution = preflight.ok
        ? ((await registry.run(manifest, {
            platform,
            cwd: projectPath,
            checkOptions: config?.checkOptions?.[manifest.id],
            subProjectPaths: options['sub-project-path'],
            winccoaVersion,
            signal,
          })) ?? failedExecution(`No runner implementation registered for '${manifest.runner}'.`))
        : failedExecution(preflight.missing.join('\n'), 'missing-dependency');
      const unfiltered = executionToOalintResult(manifest, execution);
      const result = filterResultFindings(unfiltered, config?.exclude ?? []);
      results.push({ manifest, result, errorCode: execution.errorCode });
    }

    const runResult = config ? createOalintRunResult(results.map(({ result }) => result)) : results[0].result;

    const report =
      format === 'sarif'
        ? config
          ? createSarifRunResult(results.map(({ manifest, result }) => ({ manifest, result })))
          : createSarifResult(
              results[0].manifest,
              results[0].result.findings,
              results[0].result.execution,
              results[0].result.executionError,
            )
        : runResult;
    if (typeof options.out === 'string') {
      mkdirSync(path.dirname(path.resolve(options.out)), { recursive: true });
      writeFileSync(path.resolve(options.out), JSON.stringify(report, null, 2));
    } else {
      io.log(JSON.stringify(report, null, 2));
    }

    const errorResult = results.find(({ result }) => result.status === 'invalid-config');
    if (errorResult) {
      io.error(errorResult.result.executionError?.message ?? 'Invalid check configuration.');
      return exitCodes.invalidConfig;
    }
    const executionError = results.find(({ result }) => result.status === 'execution-error');
    if (executionError) {
      io.error(executionError.result.executionError?.message ?? 'Runner execution failed.');
      return executionError.errorCode === 'missing-dependency' ? exitCodes.missingDependency : exitCodes.executionError;
    }
    if (runResult.status === 'findings') {
      return exitCodes.findings;
    }

    return exitCodes.success;
  }

  if (command === 'export') {
    const inputPath =
      typeof options.in === 'string' ? options.in : typeof options.input === 'string' ? options.input : '';
    if (!inputPath) {
      io.error('Missing required option: --in');
      return exitCodes.invalidConfig;
    }

    const format = typeof options.format === 'string' ? options.format : 'json';
    if (format !== 'json' && format !== 'sarif') {
      io.error('Unsupported export format. Use json or sarif.');
      return exitCodes.invalidConfig;
    }

    let input: unknown;
    try {
      input = JSON.parse(readFileSync(path.resolve(inputPath), 'utf8')) as unknown;
    } catch (error) {
      io.error(
        error instanceof Error ? `Could not read export input: ${error.message}` : 'Could not read export input.',
      );
      return exitCodes.invalidConfig;
    }

    let report: unknown;
    try {
      report = format === 'sarif' ? createSarifExportResult(input) : input;
    } catch (error) {
      io.error(error instanceof Error ? error.message : 'Could not export the normalized result.');
      return exitCodes.invalidConfig;
    }

    const text = JSON.stringify(report, null, 2);
    if (typeof options.out === 'string') {
      mkdirSync(path.dirname(path.resolve(options.out)), { recursive: true });
      writeFileSync(path.resolve(options.out), text);
    } else {
      io.log(text);
    }
    return exitCodes.success;
  }

  if (command === 'init') {
    const template = typeof options.template === 'string' ? options.template : '';
    if (!['npm', 'python', 'ctrl', 'executable'].includes(template)) {
      io.error('Missing or invalid --template. Use npm, python, ctrl or executable.');
      return exitCodes.invalidConfig;
    }

    const output = typeof options.out === 'string' ? options.out : path.resolve(process.cwd(), 'oalint-check');
    mkdirSync(output, { recursive: true });
    writeFileSync(
      path.join(output, 'manifest.json'),
      JSON.stringify(
        {
          $schema: `${schemaBaseUrl}/check-manifest.schema.json`,
          id: `winccoa.${template}-example`,
          name: `${template} example check`,
          version: '1.0.0',
          visibility: 'public',
          runner: template === 'ctrl' ? 'winccoa-ctrl' : template,
          entryPoint: 'example-entry-point',
          platforms: ['windows', 'linux', 'docker'],
          outputs: ['sarif', 'json'],
          dependencies: [],
          inputs: {},
        },
        null,
        2,
      ) + '\n',
    );

    io.log(`Created OALint check template in ${output}`);
    return exitCodes.success;
  }

  if (command === 'schema') {
    const name = typeof options.check === 'string' ? options.check : '';
    const schemas: Record<string, string> = {
      check: 'check-manifest.schema.json',
      manifest: 'check-manifest.schema.json',
      runner: 'runner-manifest.schema.json',
      result: 'result.schema.json',
      run: 'run-result.schema.json',
      finding: 'finding.schema.json',
      metric: 'metric.schema.json',
      'execution-error': 'execution-error.schema.json',
      config: 'config.schema.json',
      dependency: 'dependency.schema.json',
      platform: 'platform.schema.json',
    };
    const schema = schemas[name];
    if (!schema) {
      io.error(
        `Unknown schema '${name}'. Use check, runner, result, run, finding, metric, execution-error, config, dependency or platform.`,
      );
      return exitCodes.invalidConfig;
    }
    io.log(`${schemaBaseUrl}/${schema}`);
    return exitCodes.success;
  }

  io.error(`Unknown command: ${command}`);
  io.log(help.trim());
  return exitCodes.invalidConfig;
}

if (typeof require !== 'undefined' && typeof module !== 'undefined' && require.main === module) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  process.once('SIGINT', abort);
  process.once('SIGTERM', abort);

  void main(process.argv.slice(2), console, controller.signal)
    .then((exitCode) => {
      process.exitCode = exitCode;
    })
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = exitCodes.executionError;
    })
    .finally(() => {
      process.off('SIGINT', abort);
      process.off('SIGTERM', abort);
    });
}

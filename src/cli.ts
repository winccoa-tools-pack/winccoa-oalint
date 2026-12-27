import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  createOalintResult,
  createSarifResult,
  discoverCheckManifests,
  exitCodes,
  normalizePlatform,
  preflightDependencies,
  schemaBaseUrl,
} from './core.js';
import { createDefaultRunnerRegistry, executionToOalintResult } from './runner.js';
import type { PictureCheckOptions } from './pictures.js';

export interface CliIo {
  log(message: string): void;
  error(message: string): void;
}

export interface CliOptions {
  [key: string]: string | boolean | undefined;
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
      options[key] = value;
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
  oalint run --check <id> --project <path> [--checks-dir <path>] [--format sarif|json] [--out <path>]
    winccoa.pictures options: [--picture-max-bytes <bytes>] [--picture-extensions <ext,...>]
  oalint init --template <npm|python|ctrl|executable> [--out <path>]
  oalint schema --check <name>

Exit codes:
  0 success
  1 findings
  2 invalid configuration
  3 execution error
  4 missing dependency
`;

export function main(argv: string[] = process.argv.slice(2), io: CliIo = console): number {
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
    if (typeof options.check !== 'string' || typeof options.project !== 'string') {
      io.error('Missing required options: --check and --project');
      return exitCodes.invalidConfig;
    }

    const manifest = discoverCheckManifests(checksDir).find((check) => check.id === options.check);
    if (!manifest) {
      io.error(`Unknown check '${options.check}'. Run 'oalint list' to see registered checks.`);
      return exitCodes.invalidConfig;
    }

    const maxBytes = options['picture-max-bytes'];
    const extensions = options['picture-extensions'];
    const hasPictureOptions = maxBytes !== undefined || extensions !== undefined;
    if (hasPictureOptions && manifest.id !== 'winccoa.pictures') {
      io.error('Picture options can only be used with winccoa.pictures.');
      return exitCodes.invalidConfig;
    }
    if (
      (maxBytes !== undefined && (typeof maxBytes !== 'string' || !/^\d+$/.test(maxBytes))) ||
      (extensions !== undefined && typeof extensions !== 'string')
    ) {
      io.error('Invalid picture options: provide a byte limit and a comma-separated extension list.');
      return exitCodes.invalidConfig;
    }
    const pictureOptions: PictureCheckOptions = {
      maxBytes: typeof maxBytes === 'string' ? Number(maxBytes) : undefined,
      extensions: typeof extensions === 'string' ? extensions.split(',').map((item) => item.trim()) : undefined,
    };

    const platform = normalizePlatform();
    const preflight = preflightDependencies(manifest, platform);
    if (!preflight.ok) {
      io.error(preflight.missing.join('\n'));
      return exitCodes.missingDependency;
    }

    const registry = createDefaultRunnerRegistry();
    const execution = registry.run(manifest, {
      platform,
      cwd: typeof options.project === 'string' ? options.project : process.cwd(),
      pictureOptions,
    });

    if (!execution) {
      io.error(`No runner implementation registered for '${manifest.runner}'.`);
      return exitCodes.executionError;
    }

    const result = executionToOalintResult(manifest, execution);
    const format = typeof options.format === 'string' ? options.format : 'json';

    if (execution.status === 'execution-error') {
      io.error(result.executionError?.message ?? 'Runner execution failed.');
      return execution.errorCode === 'missing-dependency' ? exitCodes.missingDependency : exitCodes.executionError;
    }
    if (execution.status === 'invalid-config') {
      io.error(result.executionError?.message ?? 'Invalid check configuration.');
      return exitCodes.invalidConfig;
    }
    if (typeof options.out === 'string') {
      mkdirSync(path.dirname(path.resolve(options.out)), { recursive: true });
      const report =
        format === 'sarif'
          ? createSarifResult(manifest, result.findings, result.execution)
          : createOalintResult(manifest, result.findings, result.metrics, execution.startedAt);
      writeFileSync(path.resolve(options.out), JSON.stringify(report, null, 2));
    }
    if (execution.status === 'findings') {
      io.log(JSON.stringify(result, null, 2));
      return exitCodes.findings;
    }

    io.log(JSON.stringify(result, null, 2));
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
        `Unknown schema '${name}'. Use check, runner, result, finding, metric, execution-error, config, dependency or platform.`,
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
  process.exitCode = main();
}

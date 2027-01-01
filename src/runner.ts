import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { CheckManifest, Finding, Metric, OalintResult, Platform, RunnerType } from './types.js';
import { normalizePlatform, schemaBaseUrl } from './core.js';
import { runBuiltInCheck } from './checks.js';
import { CheckConfigurationError, CheckDependencyError } from './checks/types.js';
import { CtrlComponent } from '@winccoa-tools-pack/npm-winccoa-core/types/components/implementations/CtrlComponent';
import { ProjEnvProject } from '@winccoa-tools-pack/npm-winccoa-core/types/project/ProjEnvProject';
import {
  getRegisteredProjects,
  stopWatchingProjectRegistries,
} from '@winccoa-tools-pack/npm-winccoa-core/types/project/ProjEnvProjectRegistry';

export interface DiscoveredWinccoaProject {
  id: string;
  name: string;
  dir: string;
  config: string;
}

export function findWinccoaProjectForFile(filePath: string): DiscoveredWinccoaProject | null {
  const resolved = path.resolve(filePath);
  try {
    for (const registry of getRegisteredProjects()) {
      const project = new ProjEnvProject();
      project.initFromRegister(registry);
      if (!project.isProjectFile(resolved)) continue;

      const id = project.getId();
      const name = project.getName() || id;
      const dir = project.getDir();
      const config = project.getConfigPath('config');
      if (id && dir) return { id, name, dir, config };
    }
    return null;
  } catch {
    return null;
  } finally {
    stopWatchingProjectRegistries();
  }
}

export interface RunnerOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  platform?: Platform;
  signal?: AbortSignal;
  checkOptions?: Record<string, unknown>;
  subProjectPaths?: string[];
  winccoaVersion?: string;
}

export interface DockerExecutable {
  executable: string;
  available: boolean;
  remediation: string;
}

export function resolveDockerExecutable(env: NodeJS.ProcessEnv = process.env): DockerExecutable {
  const configured = env.OALINT_DOCKER_PATH?.trim();
  if (configured) {
    if (existsSync(configured)) {
      return { executable: configured, available: true, remediation: '' };
    }
    return {
      executable: configured,
      available: false,
      remediation: 'Install Docker or set OALINT_DOCKER_PATH to the Docker CLI executable.',
    };
  }
  return {
    executable: 'docker',
    available: true,
    remediation: 'Install Docker and ensure the docker command is available on PATH.',
  };
}

export interface WinccoaCtrlExecutable {
  executable: string;
  available: boolean;
  remediation: string;
}

export function resolveWinccoaCtrlExecutable(
  env: NodeJS.ProcessEnv = process.env,
  platform: Platform = normalizePlatform(),
): WinccoaCtrlExecutable {
  const configured = env.OALINT_WCCOA_CTRL_PATH?.trim();
  if (configured) {
    const executable = path.resolve(configured);
    if (existsSync(executable)) {
      return { executable, available: true, remediation: '' };
    }
    return {
      executable,
      available: false,
      remediation: 'Install WinCC OA or set OALINT_WCCOA_CTRL_PATH to WCCOActrl.',
    };
  }

  const version = env.WCCOA_VERSION?.trim() || env.PVSS_II_VERSION?.trim();
  if (version) {
    try {
      const ctrl = new CtrlComponent();
      ctrl.setVersion(version);
      const executable = ctrl.getPath(version);
      if (executable && existsSync(executable)) {
        return { executable, available: true, remediation: '' };
      }
    } catch {
      // Fall through to explicit environment paths and PATH lookup.
    }
  }

  const roots = [env.PVSS_II_ROOT, env.WCCOA_HOME].filter((value): value is string => Boolean(value));
  const binaryName = platform === 'windows' ? 'WCCOActrl.exe' : 'WCCOActrl';
  for (const root of roots) {
    const executable = path.join(root, 'bin', binaryName);
    if (existsSync(executable)) {
      return { executable, available: true, remediation: '' };
    }
  }

  return {
    executable: binaryName,
    available: true,
    remediation: 'Install WinCC OA or set OALINT_WCCOA_CTRL_PATH to WCCOActrl.',
  };
}

export interface RunnerExecution {
  status: 'success' | 'findings' | 'invalid-config' | 'execution-error';
  exitCode: number | null;
  stdout: string;
  stderr: string;
  error?: string;
  errorCode?: string;
  timedOut: boolean;
  findings: Finding[];
  metrics: Metric[];
  startedAt: number;
  endedAt: number;
}

interface ProcessExecution {
  status: number | null;
  stdout: string;
  stderr: string;
  error?: Error;
  timedOut: boolean;
  aborted: boolean;
}

export function pythonVersionMeetsMinimum(output: string, minimum: string | number): boolean {
  const actualMatch = output.match(/Python\s+(\d+)\.(\d+)(?:\.(\d+))?/i);
  const minimumMatch = String(minimum).match(/^(\d+)\.(\d+)/);
  if (!actualMatch || !minimumMatch) return false;

  const actual = [Number(actualMatch[1]), Number(actualMatch[2])];
  const required = [Number(minimumMatch[1]), Number(minimumMatch[2])];
  return actual[0] > required[0] || (actual[0] === required[0] && actual[1] >= required[1]);
}

export interface Runner {
  readonly type: RunnerType;
  run(check: CheckManifest, options?: RunnerOptions): Promise<RunnerExecution>;
}

export function normalizeNativeOutput(stdout: string): { findings: Finding[]; metrics: Metric[] } {
  const findings: Finding[] = [];
  const metrics: Metric[] = [];

  const text = stdout.trim();
  if (!text) return { findings, metrics };

  let parsedText = text;
  try {
    JSON.parse(parsedText);
  } catch {
    const candidates = text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.startsWith('{') && line.endsWith('}'))
      .reverse();
    parsedText =
      candidates.find((line) => {
        try {
          JSON.parse(line);
          return true;
        } catch {
          return false;
        }
      }) ?? '';
  }

  if (!parsedText) return { findings, metrics };

  try {
    const parsed = JSON.parse(parsedText) as unknown;
    if (parsed && typeof parsed === 'object') {
      const record = parsed as Record<string, unknown>;

      if (Array.isArray(record.findings)) {
        for (const value of record.findings) {
          if (!value || typeof value !== 'object') continue;
          const finding = value as Record<string, unknown>;
          if (typeof finding.ruleId !== 'string' || typeof finding.message !== 'string') continue;

          findings.push({
            ruleId: finding.ruleId,
            helpUri: typeof finding.helpUri === 'string' && finding.helpUri.length > 0 ? finding.helpUri : undefined,
            message: finding.message,
            severity: finding.severity === 'error' || finding.severity === 'note' ? finding.severity : 'warning',
            fingerprint:
              typeof finding.fingerprint === 'string' ? finding.fingerprint : `${finding.ruleId}|${finding.message}`,
            locations: Array.isArray(finding.locations) ? (finding.locations as Finding['locations']) : undefined,
            fixes: Array.isArray(finding.fixes)
              ? (finding.fixes.filter((value) => typeof value === 'string') as string[])
              : undefined,
          });
        }
      }

      if (Array.isArray(record.metrics)) {
        for (const value of record.metrics) {
          if (!value || typeof value !== 'object') continue;
          const metric = value as Record<string, unknown>;
          if (typeof metric.id !== 'string' || typeof metric.name !== 'string' || typeof metric.value !== 'number') {
            continue;
          }
          metrics.push({
            id: metric.id,
            name: metric.name,
            value: metric.value,
            unit: typeof metric.unit === 'string' ? metric.unit : undefined,
          });
        }
      }
    }
  } catch {
    // Native tools may produce plain text; plain text is not a finding.
  }

  return { findings, metrics };
}

export function statusFromExitCode(
  exitCode: number | null,
  findings: Finding[],
  timedOut: boolean,
): RunnerExecution['status'] {
  if (timedOut) return 'execution-error';
  if (exitCode === null) return 'execution-error';
  if (exitCode === 0) return findings.length > 0 ? 'findings' : 'success';
  if (exitCode === 1) return findings.length > 0 ? 'findings' : 'execution-error';
  if (exitCode === 2) return 'invalid-config';
  return 'execution-error';
}

function shellForRunner(runner: RunnerType, platform: Platform): 'powershell' | 'cmd' | 'bash' | 'none' {
  if (runner === 'shell') return platform === 'windows' ? 'powershell' : 'bash';
  if (runner === 'batch') return platform === 'windows' ? 'cmd' : 'none';
  return 'none';
}

function executeProcess(
  command: string,
  args: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv; timeoutMs: number; signal?: AbortSignal },
): Promise<ProcessExecution> {
  if (options.signal?.aborted) {
    return Promise.resolve({ status: null, stdout: '', stderr: '', timedOut: false, aborted: true });
  }

  return new Promise((resolve) => {
    const abortController = new AbortController();
    let stdout = '';
    let stderr = '';
    let error: Error | undefined;
    let timedOut = false;
    let aborted = false;

    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      signal: abortController.signal,
    });
    const timeout = setTimeout(() => {
      timedOut = true;
      abortController.abort();
    }, options.timeoutMs);
    const abort = () => {
      if (!timedOut) aborted = true;
      abortController.abort();
    };

    options.signal?.addEventListener('abort', abort, { once: true });
    child.stdout?.on('data', (chunk: Buffer | string) => {
      stdout += chunk.toString();
    });
    child.stderr?.on('data', (chunk: Buffer | string) => {
      stderr += chunk.toString();
    });
    child.on('error', (processError) => {
      error = processError;
    });
    child.on('close', (status) => {
      clearTimeout(timeout);
      options.signal?.removeEventListener('abort', abort);
      resolve({ status, stdout, stderr, error, timedOut, aborted });
    });
  });
}

export class ProcessRunner implements Runner {
  constructor(readonly type: RunnerType) {}

  async run(check: CheckManifest, options: RunnerOptions = {}): Promise<RunnerExecution> {
    const platform = options.platform ?? normalizePlatform();
    const startedAt = Date.now();
    const baseCwd = options.cwd ? path.resolve(options.cwd) : process.cwd();
    const cwd = check.workingDirectory ? path.resolve(baseCwd, check.workingDirectory) : baseCwd;
    const env = { ...process.env, ...check.env, ...options.env };
    const timeoutMs = options.timeoutMs ?? 120_000;

    if (options.signal?.aborted) {
      return {
        status: 'execution-error',
        exitCode: null,
        stdout: '',
        stderr: '',
        error: 'Runner aborted.',
        errorCode: 'aborted',
        timedOut: false,
        findings: [],
        metrics: [],
        startedAt,
        endedAt: Date.now(),
      };
    }

    if (this.type === 'node' && check.entryPoint.startsWith('built-in:')) {
      try {
        const report = runBuiltInCheck(check, {
          projectRoot: cwd,
          options: options.checkOptions,
          subProjectPaths: options.subProjectPaths,
          winccoaVersion: options.winccoaVersion,
        });
        if (report) {
          return {
            status: report.findings.length > 0 ? 'findings' : 'success',
            exitCode: report.findings.length > 0 ? 1 : 0,
            stdout: '',
            stderr: '',
            timedOut: false,
            findings: report.findings,
            metrics: report.metrics,
            startedAt,
            endedAt: Date.now(),
          };
        }
      } catch (error) {
        return {
          status: error instanceof CheckConfigurationError ? 'invalid-config' : 'execution-error',
          exitCode: null,
          stdout: '',
          stderr: '',
          error: error instanceof Error ? error.message : String(error),
          errorCode: error instanceof CheckDependencyError ? 'missing-dependency' : undefined,
          timedOut: false,
          findings: [],
          metrics: [],
          startedAt,
          endedAt: Date.now(),
        };
      }
      return {
        status: 'execution-error',
        exitCode: null,
        stdout: '',
        stderr: '',
        error: `No built-in check module is registered for '${check.id}'.`,
        timedOut: false,
        findings: [],
        metrics: [],
        startedAt,
        endedAt: Date.now(),
      };
    }

    if (this.type === 'winccoa-ctrl') {
      const ctrlOptions = options.checkOptions ?? {};
      const allowed = new Set([
        'project',
        'config',
        'projectFromFile',
        'args',
        'syntaxOnly',
        'connectToDataManager',
        'winccoaVersion',
      ]);
      const unknown = Object.keys(ctrlOptions).find((key) => !allowed.has(key));
      if (unknown) {
        return {
          status: 'invalid-config',
          exitCode: null,
          stdout: '',
          stderr: '',
          error: `Unknown WinCC OA CTRL option '${unknown}'.`,
          timedOut: false,
          findings: [],
          metrics: [],
          startedAt,
          endedAt: Date.now(),
        };
      }

      const project = ctrlOptions.project;
      const config = ctrlOptions.config;
      const args = ctrlOptions.args;
      const syntaxOnly = ctrlOptions.syntaxOnly;
      const winccoaVersion = ctrlOptions.winccoaVersion;
      const projectFromFile = ctrlOptions.projectFromFile;
      const connectToDataManager = ctrlOptions.connectToDataManager;
      if (project !== undefined && typeof project !== 'string') {
        return {
          status: 'invalid-config',
          exitCode: null,
          stdout: '',
          stderr: '',
          error: 'WinCC OA CTRL option project must be a string.',
          timedOut: false,
          findings: [],
          metrics: [],
          startedAt,
          endedAt: Date.now(),
        };
      }
      if (config !== undefined && typeof config !== 'string') {
        return {
          status: 'invalid-config',
          exitCode: null,
          stdout: '',
          stderr: '',
          error: 'WinCC OA CTRL option config must be a string.',
          timedOut: false,
          findings: [],
          metrics: [],
          startedAt,
          endedAt: Date.now(),
        };
      }
      if (args !== undefined && (!Array.isArray(args) || args.some((item) => typeof item !== 'string'))) {
        return {
          status: 'invalid-config',
          exitCode: null,
          stdout: '',
          stderr: '',
          error: 'WinCC OA CTRL option args must be an array of strings.',
          timedOut: false,
          findings: [],
          metrics: [],
          startedAt,
          endedAt: Date.now(),
        };
      }
      if (winccoaVersion !== undefined && typeof winccoaVersion !== 'string') {
        return {
          status: 'invalid-config',
          exitCode: null,
          stdout: '',
          stderr: '',
          error: 'WinCC OA CTRL option winccoaVersion must be a string.',
          timedOut: false,
          findings: [],
          metrics: [],
          startedAt,
          endedAt: Date.now(),
        };
      }
      if (connectToDataManager !== undefined && typeof connectToDataManager !== 'boolean') {
        return {
          status: 'invalid-config',
          exitCode: null,
          stdout: '',
          stderr: '',
          error: 'WinCC OA CTRL option connectToDataManager must be a boolean.',
          timedOut: false,
          findings: [],
          metrics: [],
          startedAt,
          endedAt: Date.now(),
        };
      }
      if (
        projectFromFile !== undefined &&
        typeof projectFromFile !== 'boolean' &&
        typeof projectFromFile !== 'string'
      ) {
        return {
          status: 'invalid-config',
          exitCode: null,
          stdout: '',
          stderr: '',
          error: 'WinCC OA CTRL option projectFromFile must be a boolean or file path.',
          timedOut: false,
          findings: [],
          metrics: [],
          startedAt,
          endedAt: Date.now(),
        };
      }
      if (typeof project === 'string' && typeof config === 'string') {
        return {
          status: 'invalid-config',
          exitCode: null,
          stdout: '',
          stderr: '',
          error: 'WinCC OA CTRL options project and config are mutually exclusive.',
          timedOut: false,
          findings: [],
          metrics: [],
          startedAt,
          endedAt: Date.now(),
        };
      }

      let resolvedProject = typeof project === 'string' ? project : '';
      const resolvedConfig = typeof config === 'string' ? path.resolve(config) : '';
      if (!resolvedProject && !resolvedConfig) {
        if (projectFromFile === undefined) {
          return {
            status: 'invalid-config',
            exitCode: null,
            stdout: '',
            stderr: '',
            error: 'WinCC OA CTRL requires a project, config, or projectFromFile option.',
            timedOut: false,
            findings: [],
            metrics: [],
            startedAt,
            endedAt: Date.now(),
          };
        }
        const scriptPath =
          typeof projectFromFile === 'string'
            ? path.resolve(cwd, projectFromFile)
            : path.isAbsolute(check.entryPoint)
              ? check.entryPoint
              : path.resolve(cwd, check.entryPoint);
        const discovered = findWinccoaProjectForFile(scriptPath);
        if (discovered) {
          resolvedProject = discovered.name || discovered.id;
        } else {
          return {
            status: 'invalid-config',
            exitCode: null,
            stdout: '',
            stderr: '',
            error: 'WinCC OA CTRL requires a project/config or a script file contained by a registered project.',
            timedOut: false,
            findings: [],
            metrics: [],
            startedAt,
            endedAt: Date.now(),
          };
        }
      }
      if (syntaxOnly !== undefined && typeof syntaxOnly !== 'boolean') {
        return {
          status: 'invalid-config',
          exitCode: null,
          stdout: '',
          stderr: '',
          error: 'WinCC OA CTRL option syntaxOnly must be a boolean.',
          timedOut: false,
          findings: [],
          metrics: [],
          startedAt,
          endedAt: Date.now(),
        };
      }

      const ctrlEnv = typeof winccoaVersion === 'string' ? { ...env, WCCOA_VERSION: winccoaVersion } : env;
      const resolved = resolveWinccoaCtrlExecutable(ctrlEnv, platform);
      if (!resolved.available) {
        return {
          status: 'execution-error',
          exitCode: null,
          stdout: '',
          stderr: '',
          error: resolved.remediation,
          errorCode: 'missing-dependency',
          timedOut: false,
          findings: [],
          metrics: [],
          startedAt,
          endedAt: Date.now(),
        };
      }

      const ctrlArgs: string[] = [];
      if (resolvedConfig) {
        ctrlArgs.push('-config', resolvedConfig);
      } else if (resolvedProject) {
        ctrlArgs.push('-proj', resolvedProject);
      }
      if (connectToDataManager !== true) ctrlArgs.push('-n');
      if (syntaxOnly === true) ctrlArgs.push('-syntax');
      ctrlArgs.push(path.isAbsolute(check.entryPoint) ? check.entryPoint : path.resolve(cwd, check.entryPoint));
      if (Array.isArray(args)) ctrlArgs.push(...args);

      const result = await executeProcess(resolved.executable, ctrlArgs, {
        cwd,
        env,
        timeoutMs,
        signal: options.signal,
      });
      if (result.error && (result.error as NodeJS.ErrnoException).code === 'ENOENT') {
        return {
          status: 'execution-error',
          exitCode: null,
          stdout: '',
          stderr: '',
          error: resolved.remediation,
          errorCode: 'missing-dependency',
          timedOut: false,
          findings: [],
          metrics: [],
          startedAt,
          endedAt: Date.now(),
        };
      }
      return this.finish(check, result, startedAt);
    }

    if (this.type === 'docker') {
      if (!check.docker?.image) {
        return {
          status: 'invalid-config',
          exitCode: null,
          stdout: '',
          stderr: '',
          error: "Docker runner requires a manifest 'docker.image' value.",
          timedOut: false,
          findings: [],
          metrics: [],
          startedAt,
          endedAt: Date.now(),
        };
      }

      const resolved = resolveDockerExecutable(env);
      if (!resolved.available) {
        return {
          status: 'execution-error',
          exitCode: null,
          stdout: '',
          stderr: '',
          error: resolved.remediation,
          errorCode: 'missing-dependency',
          timedOut: false,
          findings: [],
          metrics: [],
          startedAt,
          endedAt: Date.now(),
        };
      }

      const workspace = check.docker.workspace ?? '/workspace';
      const dockerArgs = [
        'run',
        '--rm',
        ...(check.docker.args ?? []),
        '--volume',
        `${cwd}:${workspace}`,
        '--workdir',
        workspace,
        check.docker.image,
        ...check.entryPoint.trim().split(/\s+/),
      ];
      const result = await executeProcess(resolved.executable, dockerArgs, {
        cwd,
        env,
        timeoutMs,
        signal: options.signal,
      });
      if (result.error && (result.error as NodeJS.ErrnoException).code === 'ENOENT') {
        return {
          status: 'execution-error',
          exitCode: null,
          stdout: '',
          stderr: '',
          error: resolved.remediation,
          errorCode: 'missing-dependency',
          timedOut: false,
          findings: [],
          metrics: [],
          startedAt,
          endedAt: Date.now(),
        };
      }
      return this.finish(check, result, startedAt);
    }

    const shell = shellForRunner(this.type, platform);
    if (shell === 'none' && this.type === 'batch') {
      return {
        status: 'execution-error',
        exitCode: null,
        stdout: '',
        stderr: '',
        error: 'Batch runner requires Windows.',
        timedOut: false,
        findings: [],
        metrics: [],
        startedAt,
        endedAt: Date.now(),
      };
    }

    const command = check.entryPoint;
    let args: string[] = [];

    if (this.type === 'npm') {
      args = platform === 'windows' ? ['/d', '/c', 'npm', 'run', command] : ['run', command];
    } else if (this.type === 'python') {
      const pythonDependency = (check.dependencies ?? []).find((dependency) => dependency.kind === 'python');
      const minimum = String(pythonDependency?.minimum ?? '3.14');
      const minimumMatch = minimum.match(/^(\d+)\.(\d+)/);
      const versionSelector = minimumMatch ? `${minimumMatch[1]}.${minimumMatch[2]}` : '3.14';
      const candidates =
        platform === 'windows'
          ? [
              { command: 'py', prefix: [`-${versionSelector}`] },
              { command: 'py', prefix: ['-3'] },
            ]
          : [
              { command: `python${versionSelector}`, prefix: [] as string[] },
              { command: 'python3', prefix: [] as string[] },
            ];

      for (const candidate of candidates) {
        const versionResult = await executeProcess(candidate.command, [...candidate.prefix, '--version'], {
          cwd,
          env,
          timeoutMs: Math.min(timeoutMs, 10_000),
          signal: options.signal,
        });
        const versionOutput = `${versionResult.stdout ?? ''}\n${versionResult.stderr ?? ''}`;
        if (versionResult.aborted || versionResult.timedOut) {
          return this.finish(check, versionResult, startedAt);
        }
        if (versionResult.error || versionResult.status !== 0 || !pythonVersionMeetsMinimum(versionOutput, minimum)) {
          continue;
        }

        const result = await executeProcess(candidate.command, [...candidate.prefix, command], {
          cwd,
          env,
          timeoutMs,
          signal: options.signal,
        });
        return this.finish(check, result, startedAt);
      }

      return {
        status: 'execution-error',
        exitCode: null,
        stdout: '',
        stderr: '',
        error: `Python ${minimum} or newer is required. Install a compatible Python runtime and ensure it is available on PATH.`,
        errorCode: 'missing-dependency',
        timedOut: false,
        findings: [],
        metrics: [],
        startedAt,
        endedAt: Date.now(),
      };
    } else if (this.type === 'node') {
      args = [command];
    } else if (shell === 'powershell') {
      args = ['-NoProfile', '-Command', command];
    } else if (shell === 'cmd') {
      args = ['/d', '/c', command];
    } else if (shell === 'bash') {
      args = ['-lc', command];
    }

    const executable =
      this.type === 'npm'
        ? platform === 'windows'
          ? 'cmd.exe'
          : 'npm'
        : this.type === 'node'
          ? platform === 'windows'
            ? 'node.exe'
            : 'node'
          : shell === 'powershell'
            ? 'powershell.exe'
            : shell === 'cmd'
              ? 'cmd.exe'
              : shell === 'bash'
                ? 'bash'
                : command;

    const executableArgs =
      (this.type === 'npm' && platform === 'windows') || shell === 'powershell' || shell === 'cmd' || shell === 'bash'
        ? args
        : this.type === 'executable'
          ? []
          : args;

    const processResult = await executeProcess(
      this.type === 'executable' ? command : executable,
      this.type === 'executable' ? [] : executableArgs,
      { cwd, env, timeoutMs, signal: options.signal },
    );

    return this.finish(check, processResult, startedAt);
  }

  private finish(check: CheckManifest, result: ProcessExecution, startedAt: number): RunnerExecution {
    const normalized = normalizeNativeOutput(result.stdout);
    const exitCode = (result.error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT' ? null : result.status;
    const status = statusFromExitCode(exitCode, normalized.findings, result.timedOut);

    return {
      status,
      exitCode,
      stdout: result.stdout,
      stderr: result.stderr,
      error: result.timedOut
        ? 'Runner timed out.'
        : result.aborted
          ? 'Runner aborted.'
          : result.error
            ? result.error.message
            : status === 'execution-error'
              ? 'Runner exited without a successful result.'
              : undefined,
      errorCode: result.aborted
        ? 'aborted'
        : result.timedOut
          ? 'timeout'
          : (result.error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT'
            ? 'missing-dependency'
            : undefined,
      timedOut: result.timedOut,
      findings: normalized.findings,
      metrics: normalized.metrics,
      startedAt,
      endedAt: Date.now(),
    };
  }
}

export class RunnerRegistry {
  private readonly runners = new Map<RunnerType, Runner>();

  register(runner: Runner): void {
    this.runners.set(runner.type, runner);
  }

  get(type: RunnerType): Runner | undefined {
    return this.runners.get(type);
  }

  run(check: CheckManifest, options?: RunnerOptions): Promise<RunnerExecution> | undefined {
    const runner = this.get(check.runner);
    if (!runner) return undefined;
    return runner.run(check, options);
  }
}

export function createDefaultRunnerRegistry(): RunnerRegistry {
  const registry = new RunnerRegistry();
  const types: RunnerType[] = ['npm', 'node', 'python', 'executable', 'shell', 'batch', 'winccoa-ctrl', 'docker'];
  for (const type of types) registry.register(new ProcessRunner(type));
  return registry;
}

export function executionToOalintResult(check: CheckManifest, execution: RunnerExecution): OalintResult {
  const result = {
    $schema: `${schemaBaseUrl}/result.schema.json`,
    schemaVersion: '1.0' as const,
    status: execution.status,
    checkId: check.id,
    findings: execution.findings,
    metrics: execution.metrics,
    execution: {
      platform: normalizePlatform(),
      durationMs: Math.max(0, execution.endedAt - execution.startedAt),
      runner: check.runner,
      entryPoint: check.entryPoint,
    },
  };

  if (execution.status === 'execution-error' || execution.status === 'invalid-config') {
    return {
      ...result,
      executionError: {
        code: execution.errorCode ?? execution.status,
        message: (execution.error ?? execution.stderr) || 'Runner execution failed.',
        remediation:
          execution.status === 'invalid-config'
            ? 'Review the check manifest and native command inputs.'
            : 'Review the runner command, dependencies and native tool logs.',
      },
    };
  }

  return result;
}

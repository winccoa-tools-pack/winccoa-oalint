import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { ProjEnvProjectConfig } from '@winccoa-tools-pack/npm-winccoa-core/types/project/ProjEnvProjectConfig';
import { getWinCCOAInstallationPathByVersion } from '@winccoa-tools-pack/npm-winccoa-core/utils/winccoa-paths';
import type { CheckManifest, Finding } from '../../types.js';
import { CheckConfigurationError, CheckDependencyError, isWinccoaVersion } from '../types.js';
import type { BuiltInCheckModule, CheckExecution, CheckRunContext } from '../types.js';

export const manifest: CheckManifest = {
  id: 'winccoa.syntax-check',
  name: 'WinCC OA syntax check',
  description: 'Runs the WinCC OA syntax check for scripts and panels.',
  version: '1.0.0',
  visibility: 'public',
  runner: 'node',
  entryPoint: 'built-in:syntax-check',
  platforms: ['windows', 'linux', 'docker'],
  outputs: ['sarif', 'json'],
};

interface SyntaxResult {
  success: boolean;
  exitCode: number;
  stderr: string;
  stdout: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function cliPath(): string {
  const configured = process.env.OALINT_SYNTAX_CHECK_CLI;
  if (configured) {
    const resolved = path.resolve(configured);
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
      throw new CheckDependencyError(`Syntax-check CLI does not exist: ${resolved}`);
    }
    return resolved;
  }
  const anchor = typeof __filename === 'string' ? __filename : path.resolve(process.argv[1] ?? 'oalint.js');
  try {
    return createRequire(anchor).resolve('@winccoa-tools-pack/npm-winccoa-syntax-check/cli');
  } catch (error) {
    if (
      error instanceof Error &&
      'code' in error &&
      (error.code === 'MODULE_NOT_FOUND' || error.code === 'ERR_PACKAGE_PATH_NOT_EXPORTED')
    ) {
      throw new CheckDependencyError(
        'Install a version of @winccoa-tools-pack/npm-winccoa-syntax-check with JSON report support.',
      );
    }
    throw error;
  }
}

function finding(ruleId: string, message: string, projectRoot: string, file?: string, line = 1): Finding {
  const uri = file
    ? path.relative(projectRoot, path.resolve(projectRoot, file)).split(path.sep).map(encodeURIComponent).join('/')
    : '';
  return {
    ruleId,
    message,
    severity: 'error',
    fingerprint: `${ruleId}|${uri}|${line}|${message}`,
    locations: uri ? [{ uri, startLine: line }] : undefined,
  };
}

export function parseSyntaxDiagnostics(stderr: string, projectRoot: string): Finding[] {
  const lines = stderr.split(/\r?\n/);
  const findings: Finding[] = [];
  let panelError = false;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const ctrl = line.match(/,\s*CTRL,\s*(?:WARNING|SEVERE|FATAL),\s*[^,]+,\s*(.+)$/i);
    if (ctrl) {
      let file: string | undefined;
      let lineNumber = 1;
      for (let next = index + 1; next < lines.length && !/^WCCOAui\s*\(/.test(lines[next]); next += 1) {
        const script = lines[next].match(/^\s*Script:\s*(.+?)\s*$/);
        const sourceLine = lines[next].match(/^\s*Line:\s*(\d+)/);
        if (script) file = script[1];
        if (sourceLine && Number(sourceLine[1]) > 0) lineNumber = Number(sourceLine[1]);
      }
      findings.push(finding('syntax.ctrl', ctrl[1].trim(), projectRoot, file, lineNumber));
      continue;
    }
    const panel = line.match(/The panel could not be read:\s*(.+?),\s*File\s+/i);
    if (panel) {
      panelError = true;
      findings.push(finding('syntax.panel', 'The panel could not be read.', projectRoot, panel[1].trim()));
    }
  }

  const unknown = lines.find((line) => {
    if (!/^WCCOAui\s*\(/.test(line) || !/,\s*(WARNING|SEVERE|FATAL),/i.test(line)) return false;
    if (/PmonTable: did not find the progs-file/.test(line)) return false;
    if (/,\s*CTRL,\s*(WARNING|SEVERE|FATAL),/i.test(line)) return false;
    if (/The panel could not be read:/i.test(line)) return false;
    if (
      panelError &&
      /,\s*IMPL,\s*SEVERE,\s*51,\s*Parameter incorrect,\s*LangText,\s*read,\s*out of sync/i.test(line)
    ) {
      return false;
    }
    return true;
  });
  if (unknown) throw new Error(`WinCC OA reported an unclassified error: ${unknown.trim()}`);
  return findings;
}

export function interpretSyntaxReport(
  report: unknown,
  exitStatus: number | null,
  projectRoot: string,
  processStderr: string,
): CheckExecution {
  if (!isRecord(report) || report.schemaVersion !== 1) throw new Error('Invalid syntax-check JSON report.');
  if (report.status === 'error' && typeof report.message === 'string') throw new Error(report.message);
  if (
    report.status !== 'completed' ||
    !isRecord(report.result) ||
    typeof report.result.success !== 'boolean' ||
    typeof report.result.exitCode !== 'number' ||
    typeof report.result.stderr !== 'string' ||
    typeof report.result.stdout !== 'string'
  ) {
    throw new Error('Invalid syntax-check JSON result.');
  }
  const result: SyntaxResult = {
    success: report.result.success,
    exitCode: report.result.exitCode,
    stderr: report.result.stderr,
    stdout: report.result.stdout,
  };
  if (exitStatus !== (result.success ? 0 : 2)) {
    throw new Error(`Syntax-check exited unexpectedly (${exitStatus}): ${processStderr.trim()}`);
  }
  if (result.success && result.exitCode !== 0) {
    throw new Error('Syntax-check reported success with a non-zero WinCC OA exit code.');
  }
  if (result.success) return { findings: [], metrics: [] };
  const findings = parseSyntaxDiagnostics(`${result.stdout}\n${result.stderr}`, projectRoot);
  if (findings.length === 0) {
    throw new Error(`Syntax-check failed without a recognized diagnostic: ${result.stderr.trim()}`);
  }
  return { findings, metrics: [] };
}

export function run({
  projectRoot,
  options = {},
  subProjectPaths = [],
  winccoaVersion,
}: CheckRunContext): CheckExecution {
  const allowed = new Set(['mode', 'integrity', 'scriptsPath', 'panelsPath', 'timeout']);
  const unknown = Object.keys(options).find((key) => !allowed.has(key));
  if (unknown) throw new CheckConfigurationError(`Unknown syntax check option '${unknown}'.`);
  const mode = options.mode ?? 'all';
  const integrity = options.integrity ?? false;
  const timeout = options.timeout ?? 60_000;
  if (mode !== 'all' && mode !== 'scripts' && mode !== 'panels') {
    throw new CheckConfigurationError('Syntax check mode must be all, scripts or panels.');
  }
  if (typeof integrity !== 'boolean') throw new CheckConfigurationError('Syntax integrity must be a boolean.');
  if (typeof timeout !== 'number' || !Number.isSafeInteger(timeout) || timeout <= 0 || timeout > 2_147_423_647) {
    throw new CheckConfigurationError('Syntax timeout must be a positive integer up to 2147423647 milliseconds.');
  }
  for (const key of ['scriptsPath', 'panelsPath'] as const) {
    const value = options[key];
    if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
      throw new CheckConfigurationError(`${key} must be a non-empty path.`);
    }
    if (
      (mode === 'panels' && options.scriptsPath !== undefined) ||
      (mode === 'scripts' && options.panelsPath !== undefined)
    ) {
      throw new CheckConfigurationError('The selected start path does not apply to the syntax check mode.');
    }
  }
  const config = path.join(projectRoot, 'config', 'config');
  const hasConfig = fs.existsSync(config);
  if (hasConfig && subProjectPaths.length > 0) {
    throw new CheckConfigurationError('Sub-project paths cannot be added to an existing project config.');
  }
  const resolvedSubProjects = subProjectPaths.map((subProject) => {
    const resolved = path.resolve(projectRoot, subProject);
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
      throw new CheckConfigurationError(`Sub-project path is not a directory: ${resolved}`);
    }
    return resolved;
  });
  let version = winccoaVersion;
  if (version === undefined && hasConfig) version = new ProjEnvProjectConfig(config).getEntryValue('proj_version');
  if (!isWinccoaVersion(version)) {
    throw new CheckConfigurationError('Supply --winccoa-version or a valid proj_version in the project config.');
  }
  if (!getWinCCOAInstallationPathByVersion(version)) {
    throw new CheckDependencyError(`WinCC OA ${version} must be installed.`);
  }

  const cli = cliPath();
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'oalint-syntax-report-'));
  try {
    const reportFile = path.join(temp, 'report.json');
    const args = [
      cli,
      '--version',
      version,
      ...(hasConfig ? ['--config', config] : ['--project-path', projectRoot]),
      '--mode',
      mode,
      '--timeout',
      String(timeout),
      '--report-file',
      reportFile,
    ];
    if (integrity) args.push('--integrity');
    if (typeof options.scriptsPath === 'string') args.push('--scripts', options.scriptsPath);
    if (typeof options.panelsPath === 'string') args.push('--panels', options.panelsPath);
    for (const subProject of resolvedSubProjects) {
      args.push('--sub-project-path', subProject);
    }
    const execution = spawnSync(process.execPath, args, {
      encoding: 'utf8',
      timeout: timeout + 60_000,
      maxBuffer: 64 * 1024 * 1024,
      windowsHide: true,
    });
    if (execution.error) {
      throw new Error(
        `Syntax-check process failed: ${execution.error.message}. Check for a temporary project registration and config.`,
      );
    }
    if (!fs.existsSync(reportFile)) {
      throw new Error(`Syntax-check produced no JSON report: ${execution.stderr.trim()}`);
    }
    const report: unknown = JSON.parse(fs.readFileSync(reportFile, 'utf8'));
    return interpretSyntaxReport(report, execution.status, projectRoot, execution.stderr);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

export const module: BuiltInCheckModule = { manifest, run };

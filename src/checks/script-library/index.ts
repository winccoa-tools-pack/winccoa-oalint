import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { CheckManifest, Finding, Metric } from '../../types.js';
import { CheckConfigurationError, CheckDependencyError } from '../types.js';
import type { BuiltInCheckModule, CheckExecution, CheckRunContext } from '../types.js';

export const manifest: CheckManifest = {
  id: 'winccoa.script-library',
  name: 'CTRL script and library check',
  description: 'Reports CTRL function and file metrics for scripts and libraries.',
  version: '1.0.0',
  visibility: 'public',
  runner: 'node',
  entryPoint: 'built-in:script-library',
  platforms: ['windows', 'linux', 'macos', 'docker'],
  outputs: ['sarif', 'json'],
  dependencies: [
    {
      id: 'python',
      kind: 'python',
      minimum: '3.8',
      remediation: 'Install Python 3.8 or newer and the CTRL-enabled Lizard fork.',
    },
  ],
};

export interface ScriptFunctionMetrics {
  name: string;
  startLine: number;
  endLine: number;
  nloc: number;
  ccn: number;
  parameterCount: number;
}

export interface ScriptFileMetrics {
  filename: string;
  nloc: number;
  functions: ScriptFunctionMetrics[];
}

export interface ScriptLibraryLimits {
  maxFileNloc: number;
  maxFunctions: number;
  maxAverageCcn: number;
  maxFunctionNloc: number;
  maxConstructorNloc: number;
  maxFunctionCcn: number;
  maxParameters: number;
}

export type ScriptLibraryArea = 'scripts' | 'libraries';

const defaultLimits: ScriptLibraryLimits = {
  maxFileNloc: 600,
  maxFunctions: 100,
  maxAverageCcn: 10,
  maxFunctionNloc: 80,
  maxConstructorNloc: 20,
  maxFunctionCcn: 15,
  maxParameters: 10,
};

const pythonBridge = [
  'import json, sys',
  'from lizard_core.analysis import analyze_files',
  'from lizard_languages import CLikeReader, get_reader_for',
  'if "ctrl" not in CLikeReader.language_names or get_reader_for("probe.ctl") is not CLikeReader:',
  '    sys.stderr.write("Installed Lizard does not include WinCC OA CTRL support.\\n")',
  '    sys.exit(42)',
  'paths = json.load(sys.stdin)',
  'result = []',
  'for file in analyze_files(paths):',
  '    result.append({"filename": file.filename, "nloc": file.nloc, "functions": [',
  '        {"name": f.name, "startLine": f.start_line, "endLine": f.end_line,',
  '         "nloc": f.nloc, "ccn": f.cyclomatic_complexity, "parameterCount": f.parameter_count}',
  '        for f in file.function_list',
  '    ]})',
  'print(json.dumps(result))',
].join('\n');

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function finiteNonNegative(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function parseLimits(value: unknown, area: ScriptLibraryArea): ScriptLibraryLimits {
  if (value === undefined) return { ...defaultLimits };
  if (!isRecord(value)) {
    throw new CheckConfigurationError(`${area} options must be an object.`);
  }
  const allowed = Object.keys(defaultLimits);
  const unknown = Object.keys(value).find((key) => !allowed.includes(key));
  if (unknown) throw new CheckConfigurationError(`Unknown ${area} option '${unknown}'.`);

  const result: ScriptLibraryLimits = { ...defaultLimits };
  for (const [key, limit] of Object.entries(value)) {
    if (!finiteNonNegative(limit)) {
      throw new CheckConfigurationError(`${area}.${key} must be a non-negative number.`);
    }
    result[key as keyof ScriptLibraryLimits] = limit;
  }
  return result;
}

function readOptions(options: Record<string, unknown> = {}): Record<ScriptLibraryArea, ScriptLibraryLimits> {
  const unknown = Object.keys(options).find((key) => key !== 'scripts' && key !== 'libraries');
  if (unknown) throw new CheckConfigurationError(`Unknown script/library check option '${unknown}'.`);
  return {
    scripts: parseLimits(options.scripts, 'scripts'),
    libraries: parseLimits(options.libraries, 'libraries'),
  };
}

export function collectControlFiles(directory: string, excludedDirectory?: string): string[] {
  let rootStat: fs.Stats;
  try {
    rootStat = fs.lstatSync(directory);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return [];
    throw error;
  }
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    throw new Error(`CTRL scan root is not a directory or is a symbolic link: ${directory}`);
  }

  const files: string[] = [];
  const pending = [directory];
  while (pending.length > 0) {
    const current = pending.pop()!;
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const fullPath = path.join(current, entry.name);
      if (excludedDirectory && path.resolve(fullPath) === path.resolve(excludedDirectory)) continue;
      if (entry.isDirectory()) pending.push(fullPath);
      else if (entry.isFile() && path.extname(entry.name).toLowerCase() === '.ctl') files.push(fullPath);
    }
  }
  return files.sort();
}

function pythonCandidates(): Array<{ command: string; prefix: string[] }> {
  const configured = process.env.OALINT_PYTHON?.trim();
  if (configured) return [{ command: configured, prefix: [] }];
  return process.platform === 'win32'
    ? [
        { command: 'py', prefix: ['-3'] },
        { command: 'python', prefix: [] },
      ]
    : [
        { command: 'python3', prefix: [] },
        { command: 'python', prefix: [] },
      ];
}

function meetsPythonMinimum(output: string): boolean {
  const match = output.match(/Python\s+(\d+)\.(\d+)/i);
  return Boolean(match && (Number(match[1]) > 3 || (Number(match[1]) === 3 && Number(match[2]) >= 8)));
}

function analyzeFiles(files: string[], projectRoot: string): ScriptFileMetrics[] {
  if (files.length === 0) return [];

  const candidates = pythonCandidates();
  let selected: { command: string; prefix: string[] } | undefined;
  for (const candidate of candidates) {
    const version = spawnSync(candidate.command, [...candidate.prefix, '--version'], {
      cwd: projectRoot,
      encoding: 'utf8',
      timeout: 10_000,
      windowsHide: true,
    });
    if (!version.error && version.status === 0 && meetsPythonMinimum(`${version.stdout}\n${version.stderr}`)) {
      selected = candidate;
      break;
    }
    if (process.env.OALINT_PYTHON) {
      throw new CheckDependencyError(
        `Could not use OALINT_PYTHON as Python 3.8 or newer: ${version.error?.message ?? version.stderr ?? 'unsupported Python version'}`,
      );
    }
  }
  if (!selected) {
    throw new CheckDependencyError(
      'Python 3.8 or newer is required. Install Python and ensure it is available on PATH, or set OALINT_PYTHON to its executable.',
    );
  }

  const result = spawnSync(selected.command, [...selected.prefix, '-c', pythonBridge], {
    cwd: projectRoot,
    encoding: 'utf8',
    input: JSON.stringify(files),
    timeout: 120_000,
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true,
  });
  if (result.error) {
    throw new Error(`Could not run Lizard: ${result.error.message}`);
  }
  if (result.status !== 0) {
    const details = result.stderr.trim() || `Lizard process exited with status ${String(result.status)}.`;
    if (
      result.status === 42 ||
      details.includes("No module named 'lizard_core'") ||
      details.includes("No module named 'lizard_languages'") ||
      details.includes('ModuleNotFoundError: No module named')
    ) {
      throw new CheckDependencyError(
        'The CTRL-enabled Lizard fork (including its Python dependencies) is required. Install it with: python -m pip install "git+https://github.com/winccoa-tools-pack/lizard.git@d7f7450c5cd82dd31f4a3c6050f35614a4be5f0f".',
      );
    }
    throw new Error(`Lizard could not analyze CTRL files: ${details}`);
  }
  if (result.stderr.trim()) {
    throw new Error(`Lizard reported analysis errors: ${result.stderr.trim()}`);
  }

  let value: unknown;
  try {
    value = JSON.parse(result.stdout) as unknown;
  } catch (error) {
    throw new Error(`Lizard returned invalid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!Array.isArray(value)) throw new Error('Lizard returned an unexpected analysis result.');

  return value.map((file, fileIndex): ScriptFileMetrics => {
    if (!isRecord(file) || typeof file.filename !== 'string' || !finiteNonNegative(file.nloc)) {
      throw new Error(`Lizard returned invalid file metrics at result index ${fileIndex}.`);
    }
    if (!Array.isArray(file.functions)) throw new Error(`Lizard returned invalid functions for '${file.filename}'.`);
    const functions = file.functions.map((fn, functionIndex): ScriptFunctionMetrics => {
      if (
        !isRecord(fn) ||
        typeof fn.name !== 'string' ||
        !Number.isSafeInteger(fn.startLine) ||
        !Number.isSafeInteger(fn.endLine) ||
        !finiteNonNegative(fn.nloc) ||
        !finiteNonNegative(fn.ccn) ||
        !Number.isSafeInteger(fn.parameterCount)
      ) {
        throw new Error(`Lizard returned invalid function metrics at ${file.filename}#${functionIndex}.`);
      }
      return {
        name: fn.name,
        startLine: fn.startLine as number,
        endLine: fn.endLine as number,
        nloc: fn.nloc,
        ccn: fn.ccn,
        parameterCount: fn.parameterCount as number,
      };
    });
    return { filename: file.filename, nloc: file.nloc, functions };
  });
}

function addFinding(
  findings: Finding[],
  root: string,
  file: string,
  ruleId: string,
  message: string,
  startLine = 1,
  endLine?: number,
): void {
  const uri = path.relative(root, file).split(path.sep).map(encodeURIComponent).join('/');
  findings.push({
    ruleId,
    message,
    severity: 'warning',
    fingerprint: `${ruleId}|${uri}|${startLine}|${message}`,
    locations: [{ uri, startLine, endLine }],
  });
}

export function evaluateAreaMetrics(
  root: string,
  area: ScriptLibraryArea,
  files: ScriptFileMetrics[],
  limits: ScriptLibraryLimits,
): CheckExecution {
  const findings: Finding[] = [];
  const metrics: Metric[] = [];
  let functionCount = 0;
  let totalNloc = 0;
  let totalCcn = 0;

  for (const file of files) {
    const absoluteFile = path.isAbsolute(file.filename) ? file.filename : path.resolve(root, file.filename);
    totalNloc += file.nloc;
    functionCount += file.functions.length;
    totalCcn += file.functions.reduce((sum, fn) => sum + fn.ccn, 0);

    if (file.nloc > limits.maxFileNloc) {
      addFinding(
        findings,
        root,
        absoluteFile,
        `${area}.file.max-nloc`,
        `File contains ${file.nloc} NLOC; the limit is ${limits.maxFileNloc}.`,
      );
    }
    if (file.functions.length > limits.maxFunctions) {
      addFinding(
        findings,
        root,
        absoluteFile,
        `${area}.file.max-functions`,
        `File contains ${file.functions.length} functions; the limit is ${limits.maxFunctions}.`,
      );
    }
    const averageCcn =
      file.functions.length === 0 ? 0 : file.functions.reduce((sum, fn) => sum + fn.ccn, 0) / file.functions.length;
    if (averageCcn > limits.maxAverageCcn) {
      addFinding(
        findings,
        root,
        absoluteFile,
        `${area}.file.max-average-ccn`,
        `File average cyclomatic complexity is ${averageCcn.toFixed(2)}; the limit is ${limits.maxAverageCcn}.`,
      );
    }

    for (const fn of file.functions) {
      const location = fn.startLine > 0 ? fn.startLine : 1;
      const ctorParts = fn.name.split('::');
      const isConstructor = ctorParts.length > 1 && ctorParts[ctorParts.length - 1] === ctorParts[ctorParts.length - 2];
      const nlocLimit = isConstructor ? limits.maxConstructorNloc : limits.maxFunctionNloc;
      if (fn.nloc > nlocLimit) {
        addFinding(
          findings,
          root,
          absoluteFile,
          `${area}.function.max-nloc`,
          `${fn.name} contains ${fn.nloc} NLOC; the limit is ${nlocLimit}.`,
          location,
          fn.endLine,
        );
      }
      if (fn.ccn > limits.maxFunctionCcn) {
        addFinding(
          findings,
          root,
          absoluteFile,
          `${area}.function.max-ccn`,
          `${fn.name} has cyclomatic complexity ${fn.ccn}; the limit is ${limits.maxFunctionCcn}.`,
          location,
          fn.endLine,
        );
      }
      if (fn.parameterCount > limits.maxParameters) {
        addFinding(
          findings,
          root,
          absoluteFile,
          `${area}.function.max-parameters`,
          `${fn.name} has ${fn.parameterCount} parameters; the limit is ${limits.maxParameters}.`,
          location,
          fn.endLine,
        );
      }
    }
  }

  metrics.push(
    { id: `${area}-files`, name: `${area} CTRL files`, value: files.length, unit: 'files' },
    { id: `${area}-nloc`, name: `${area} NLOC`, value: totalNloc, unit: 'lines' },
    { id: `${area}-functions`, name: `${area} functions`, value: functionCount, unit: 'functions' },
    {
      id: `${area}-average-ccn`,
      name: `${area} average cyclomatic complexity`,
      value: functionCount === 0 ? 0 : totalCcn / functionCount,
      unit: 'CCN',
    },
  );
  return { findings, metrics };
}

export function scriptLibraryCheck(project: string, options: Record<string, unknown> = {}): CheckExecution {
  const limits = readOptions(options);
  const root = path.resolve(project);
  const projectStat = fs.statSync(root);
  if (!projectStat.isDirectory()) throw new Error(`Project path is not a directory: ${root}`);

  const scriptsRoot = path.join(root, 'scripts');
  const librariesRoot = path.join(scriptsRoot, 'libs');
  const scriptPaths = collectControlFiles(scriptsRoot, librariesRoot);
  const libraryPaths = collectControlFiles(librariesRoot);
  const scriptFiles = analyzeFiles(scriptPaths, root);
  const libraryFiles = analyzeFiles(libraryPaths, root);

  const scripts = evaluateAreaMetrics(root, 'scripts', scriptFiles, limits.scripts);
  const libraries = evaluateAreaMetrics(root, 'libraries', libraryFiles, limits.libraries);
  return {
    findings: [...scripts.findings, ...libraries.findings],
    metrics: [...scripts.metrics, ...libraries.metrics],
  };
}

export function run({ projectRoot, options }: CheckRunContext): CheckExecution {
  return scriptLibraryCheck(projectRoot, options);
}

export const module: BuiltInCheckModule = { manifest, run };

import fs from 'node:fs';
import path from 'node:path';
import type { CheckManifest, Finding } from '../../types.js';
import { CheckConfigurationError } from '../types.js';
import type { BuiltInCheckModule, CheckExecution, CheckRunContext } from '../types.js';

export const manifest: CheckManifest = {
  id: 'winccoa.directories',
  name: 'Directory check',
  description: 'Checks empty directories and the number of files and subdirectories.',
  version: '1.0.0',
  visibility: 'public',
  runner: 'node',
  entryPoint: 'built-in:directories',
  platforms: ['windows', 'linux', 'macos', 'docker'],
  outputs: ['sarif', 'json'],
};

function pathsOption(value: unknown, name: string, defaultValue: string[]): string[] {
  if (value === undefined) return defaultValue;
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string' || item.trim() === '')) {
    throw new CheckConfigurationError(`${name} must be an array of non-empty project-relative paths.`);
  }
  if (name === 'directories' && value.length === 0) {
    throw new CheckConfigurationError('directories must contain at least one path.');
  }
  return value;
}

function resolveProjectPath(root: string, value: string): string {
  if (path.isAbsolute(value) || path.win32.isAbsolute(value)) {
    throw new CheckConfigurationError(`Path must be relative to the project: ${value}`);
  }
  const resolved = path.resolve(root, value);
  const relative = path.relative(root, resolved);
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new CheckConfigurationError(`Path must remain within the project: ${value}`);
  }
  return resolved;
}

export function directoryCheck(project: string, options: Record<string, unknown> = {}): CheckExecution {
  const allowedOptions = ['directories', 'exclude', 'maxFiles', 'maxSubdirectories', 'checkEmpty'];
  if (Object.keys(options).some((key) => !allowedOptions.includes(key))) {
    throw new CheckConfigurationError('Unknown directory check option.');
  }

  const maxFiles = options.maxFiles === undefined ? 10 : options.maxFiles;
  const maxSubdirectories = options.maxSubdirectories === undefined ? 5 : options.maxSubdirectories;
  const checkEmpty = options.checkEmpty === undefined ? true : options.checkEmpty;
  if (
    typeof maxFiles !== 'number' ||
    !Number.isSafeInteger(maxFiles) ||
    maxFiles < 0 ||
    typeof maxSubdirectories !== 'number' ||
    !Number.isSafeInteger(maxSubdirectories) ||
    maxSubdirectories < 0
  ) {
    throw new CheckConfigurationError('Directory count limits must be non-negative safe integers.');
  }
  if (typeof checkEmpty !== 'boolean') {
    throw new CheckConfigurationError('checkEmpty must be a boolean.');
  }
  const directories = pathsOption(options.directories, 'directories', ['.']);
  const exclusions = pathsOption(options.exclude, 'exclude', []);
  const root = path.resolve(project);
  const roots = directories.map((item) => resolveProjectPath(root, item));
  const excluded = exclusions.map((item) => resolveProjectPath(root, item));
  if (excluded.some((item) => path.relative(root, item) === '')) {
    throw new CheckConfigurationError('The project root cannot be excluded.');
  }
  const isExcluded = (directory: string): boolean =>
    excluded.some((item) => {
      const relative = path.relative(item, directory);
      return (
        relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
      );
    });
  if (!fs.statSync(root).isDirectory()) throw new Error(`Project path is not a directory: ${root}`);

  for (const directory of roots) {
    if (isExcluded(directory)) continue;
    const parts = path.relative(root, directory).split(path.sep).filter(Boolean);
    let current = root;
    for (const part of parts) {
      current = path.join(current, part);
      if (!fs.lstatSync(current).isDirectory()) {
        throw new Error(`Directory path is not a directory or is a symbolic link: ${current}`);
      }
    }
  }

  const findings: Finding[] = [];
  const visited = new Set<string>();
  const pending = roots.sort().reverse();
  while (pending.length > 0) {
    const directory = pending.pop()!;
    const key = process.platform === 'win32' ? directory.toLowerCase() : directory;
    if (visited.has(key) || isExcluded(directory)) continue;
    visited.add(key);

    const entries = fs.readdirSync(directory, { withFileTypes: true });
    const files = entries.filter((entry) => entry.isFile() && !isExcluded(path.join(directory, entry.name)));
    const children = entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => path.join(directory, entry.name))
      .filter((child) => !isExcluded(child))
      .sort();
    const uri = path.relative(root, directory).split(path.sep).map(encodeURIComponent).join('/') || '.';
    const addFinding = (ruleId: string, message: string): void => {
      findings.push({
        ruleId,
        message,
        severity: 'warning',
        fingerprint: `${ruleId}|${uri}`,
        locations: [{ uri, startLine: 1 }],
      });
    };

    if (checkEmpty && files.length === 0 && children.length === 0) {
      addFinding('directories.empty', 'Directory contains no files or subdirectories.');
    }
    if (files.length > maxFiles) {
      addFinding('directories.max-files', `Directory contains ${files.length} files; the limit is ${maxFiles}.`);
    }
    if (children.length > maxSubdirectories) {
      addFinding(
        'directories.max-subdirectories',
        `Directory contains ${children.length} subdirectories; the limit is ${maxSubdirectories}.`,
      );
    }
    pending.push(...children.reverse());
  }

  return {
    findings,
    metrics: [{ id: 'directories-scanned', name: 'Directories scanned', value: visited.size, unit: 'directories' }],
  };
}

export function run({ projectRoot, options }: CheckRunContext): CheckExecution {
  return directoryCheck(projectRoot, options);
}

export const module: BuiltInCheckModule = { manifest, run };

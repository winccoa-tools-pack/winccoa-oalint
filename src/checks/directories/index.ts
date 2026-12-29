import fs from 'node:fs';
import path from 'node:path';
import { ProjEnvProjectFileSysStruct } from '@winccoa-tools-pack/npm-winccoa-core/types/project/ProjEnv';
import type { CheckManifest, Finding } from '../../types.js';
import { CheckConfigurationError } from '../types.js';
import type { BuiltInCheckModule, CheckExecution, CheckRunContext } from '../types.js';

export const manifest: CheckManifest = {
  id: 'winccoa.directories',
  name: 'Directory check',
  description: 'Checks project root directories, empty directories, and directory sizes.',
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

function isWithin(parent: string, directory: string): boolean {
  const relative = path.relative(parent, directory);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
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
  const canonicalDirectories = [...new Set(Object.values(ProjEnvProjectFileSysStruct))];
  const defaultDirectories = canonicalDirectories.filter((item) => item !== ProjEnvProjectFileSysStruct.DB_REL_PATH);
  const directories = pathsOption(options.directories, 'directories', defaultDirectories);
  const exclusions = pathsOption(options.exclude, 'exclude', []);
  const root = path.resolve(project);
  const database = resolveProjectPath(root, ProjEnvProjectFileSysStruct.DB_REL_PATH);
  const logs = resolveProjectPath(root, ProjEnvProjectFileSysStruct.LOG_REL_PATH);
  const excluded = exclusions.map((item) => resolveProjectPath(root, item));
  if (excluded.some((item) => path.relative(root, item) === '')) {
    throw new CheckConfigurationError('The project root cannot be excluded.');
  }
  const isExcluded = (directory: string): boolean => excluded.some((item) => isWithin(item, directory));
  if (!fs.statSync(root).isDirectory()) throw new Error(`Project path is not a directory: ${root}`);

  const roots: string[] = [];
  for (const item of directories) {
    const directory = resolveProjectPath(root, item);
    if (isWithin(database, directory)) {
      throw new CheckConfigurationError('The db/wincc_oa directory cannot be scanned.');
    }
    if (isExcluded(directory)) continue;
    const parts = path.relative(root, directory).split(path.sep).filter(Boolean);
    let current = root;
    let available = true;
    for (const part of parts) {
      current = path.join(current, part);
      let stat: fs.Stats;
      try {
        stat = fs.lstatSync(current);
      } catch (error) {
        if (options.directories === undefined && error instanceof Error && 'code' in error && error.code === 'ENOENT') {
          available = false;
          break;
        }
        throw error;
      }
      if (options.directories === undefined && stat.isSymbolicLink()) {
        available = false;
        break;
      }
      if (!stat.isDirectory()) {
        throw new Error(`Directory path is not a directory or is a symbolic link: ${current}`);
      }
    }
    if (available) roots.push(directory);
  }

  const findings: Finding[] = [];
  const keyFor = (directory: string): string => (process.platform === 'win32' ? directory.toLowerCase() : directory);
  const rootKey = keyFor(root);
  const scriptsKey = keyFor(resolveProjectPath(root, ProjEnvProjectFileSysStruct.SCRIPTS_REL_PATH));
  const librariesKey = keyFor(resolveProjectPath(root, ProjEnvProjectFileSysStruct.LIBS_REL_PATH));
  const rootNames = new Set(canonicalDirectories.map((directory) => keyFor(directory.split('/')[0])));
  const addFinding = (directory: string, ruleId: string, message: string): void => {
    const uri = path.relative(root, directory).split(path.sep).map(encodeURIComponent).join('/') || '.';
    findings.push({
      ruleId,
      helpUri: `https://github.com/winccoa-tools-pack/winccoa-oalint/blob/main/src/checks/directories/README.md#${ruleId}`,
      message,
      severity: 'warning',
      fingerprint: `${ruleId}|${uri}`,
      locations: [{ uri, startLine: 1 }],
      fixes:
        ruleId === 'directories.unknown-root'
          ? [
              'Move project content into a standard WinCC OA root directory.',
              'Add the directory to `exclude` only when it is intentionally outside the project layout.',
            ]
          : ruleId === 'directories.empty'
            ? ['Remove the empty directory.', 'Populate it with required files or documented generated content.']
            : ruleId === 'directories.max-files'
              ? [
                  'Split or archive the directory content.',
                  'Raise `checkOptions.maxFiles` only with a documented project requirement.',
                ]
              : [
                  'Split the subdirectories into narrower areas.',
                  'Raise `checkOptions.maxSubdirectories` only with a documented project requirement.',
                ],
    });
  };
  const rootEntries = fs.readdirSync(root, { withFileTypes: true });
  const isProjectRoot = canonicalDirectories.some((directory) => fs.existsSync(resolveProjectPath(root, directory)));
  if (isProjectRoot) {
    const rootDirectories = rootEntries
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    for (const name of rootDirectories) {
      const directory = path.join(root, name);
      if (!rootNames.has(keyFor(name)) && !isExcluded(directory)) {
        addFinding(
          directory,
          'directories.unknown-root',
          'Directory is not a standard WinCC OA project root directory.',
        );
      }
    }
  }

  const visited = new Set<string>();
  const pending = isProjectRoot ? roots.sort().reverse() : [root];
  const scanWholeProject = roots.some((directory) => keyFor(directory) === rootKey);
  while (pending.length > 0) {
    const directory = pending.pop()!;
    const key = keyFor(directory);
    if (visited.has(key) || isExcluded(directory)) continue;
    visited.add(key);

    const entries = key === rootKey ? rootEntries : fs.readdirSync(directory, { withFileTypes: true });
    const files = entries.filter((entry) => entry.isFile() && !isExcluded(path.join(directory, entry.name)));
    const children = entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => path.join(directory, entry.name))
      .filter((child) => !isExcluded(child))
      .sort();
    if (key === scriptsKey) {
      const libraries = children.find((child) => keyFor(child) === librariesKey);
      if (libraries) {
        children.splice(children.indexOf(libraries), 1);
        if (scanWholeProject) pending.push(libraries);
      }
    }

    if (key !== rootKey && checkEmpty && files.length === 0 && children.length === 0) {
      addFinding(directory, 'directories.empty', 'Directory contains no files or subdirectories.');
    }
    if (key !== rootKey && !isWithin(logs, directory) && files.length > maxFiles) {
      addFinding(
        directory,
        'directories.max-files',
        `Directory contains ${files.length} files; the limit is ${maxFiles}.`,
      );
    }
    if (key !== rootKey && children.length > maxSubdirectories) {
      addFinding(
        directory,
        'directories.max-subdirectories',
        `Directory contains ${children.length} subdirectories; the limit is ${maxSubdirectories}.`,
      );
    }
    pending.push(...children.filter((child) => !isWithin(database, child)).reverse());
  }

  visited.add(rootKey);
  return {
    findings,
    metrics: [{ id: 'directories-scanned', name: 'Directories scanned', value: visited.size, unit: 'directories' }],
  };
}

export function run({ projectRoot, options }: CheckRunContext): CheckExecution {
  return directoryCheck(projectRoot, options);
}

export const module: BuiltInCheckModule = { manifest, run };

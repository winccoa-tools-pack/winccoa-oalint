import fs from 'node:fs';
import path from 'node:path';
import type { CheckManifest, Finding, Metric } from '../../types.js';
import { CheckConfigurationError } from '../types.js';
import type { BuiltInCheckModule, CheckExecution, CheckRunContext } from '../types.js';

export const manifest: CheckManifest = {
  id: 'winccoa.pictures',
  name: 'Picture file check',
  description: 'Checks file sizes and extensions in the project pictures directory.',
  version: '1.0.0',
  visibility: 'public',
  runner: 'node',
  entryPoint: 'built-in:pictures',
  platforms: ['windows', 'linux', 'macos', 'docker'],
  outputs: ['sarif', 'json'],
};

const defaultMaxBytes = 1024 * 1024;
const defaultExtensions = ['bmp', 'xpm', 'jpg', 'png', 'svg', 'jpeg', 'gif', 'mng', 'ico', 'wmf'];

export function pictureCheck(
  project: string,
  options: Record<string, unknown> = {},
): { findings: Finding[]; metrics: Metric[] } {
  const maxBytes = options.maxBytes === undefined ? defaultMaxBytes : options.maxBytes;
  const extensions = options.extensions === undefined ? defaultExtensions : options.extensions;
  if (Object.keys(options).some((key) => key !== 'maxBytes' && key !== 'extensions')) {
    throw new CheckConfigurationError('Unknown picture check option.');
  }
  if (typeof maxBytes !== 'number' || !Number.isSafeInteger(maxBytes) || maxBytes < 0) {
    throw new CheckConfigurationError('Picture size limit must be a non-negative integer number of bytes.');
  }
  if (
    !Array.isArray(extensions) ||
    extensions.length === 0 ||
    extensions.some((extension) => typeof extension !== 'string' || !/^[a-z0-9]+$/i.test(extension))
  ) {
    throw new CheckConfigurationError('Picture extensions must be a non-empty list of extensions without dots.');
  }

  const allowed = new Set(extensions.map((extension) => extension.toLowerCase()));
  const root = path.resolve(project);
  if (!fs.statSync(root).isDirectory()) throw new Error(`Project path is not a directory: ${root}`);

  const pictures = path.join(root, 'pictures');
  let picturesStat: fs.Stats;
  try {
    picturesStat = fs.lstatSync(pictures);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { findings: [], metrics: [{ id: 'picture-files', name: 'Picture files', value: 0, unit: 'files' }] };
    }
    throw error;
  }
  if (!picturesStat.isDirectory()) throw new Error(`Pictures path is not a directory: ${pictures}`);

  const files: string[] = [];
  const pending = [pictures];
  while (pending.length > 0) {
    const directory = pending.pop()!;
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) pending.push(file);
      else if (entry.isFile()) files.push(file);
    }
  }
  files.sort();

  const findings: Finding[] = [];
  for (const file of files) {
    const uri = path.relative(root, file).split(path.sep).map(encodeURIComponent).join('/');
    const size = fs.statSync(file).size;
    const extension = path.extname(file).slice(1).toLowerCase();
    const addFinding = (ruleId: string, message: string): void => {
      findings.push({
        ruleId,
        helpUri:
          'https://github.com/winccoa-tools-pack/winccoa-oalint/blob/main/src/checks/pictures/README.md#results-and-limitations',
        message,
        severity: 'warning',
        fingerprint: `${ruleId}|${uri}`,
        locations: [{ uri, startLine: 1 }],
        fixes:
          ruleId === 'pictures.extension'
            ? [
                'Rename or convert the file to an allowed picture format.',
                'Set `checkOptions.extensions` only when the extension is intentionally supported.',
              ]
            : [
                'Compress or resize the file.',
                'Raise `checkOptions.maxBytes` only for a documented large-picture requirement.',
              ],
      });
    };
    if (size > maxBytes) {
      addFinding('pictures.max-size', `File size ${size} bytes exceeds the limit of ${maxBytes} bytes.`);
    }
    if (!allowed.has(extension)) {
      addFinding('pictures.extension', `File extension ${extension ? `.${extension}` : '(none)'} is not allowed.`);
    }
  }
  return {
    findings,
    metrics: [{ id: 'picture-files', name: 'Picture files', value: files.length, unit: 'files' }],
  };
}

export function run({ projectRoot, options }: CheckRunContext): CheckExecution {
  return pictureCheck(projectRoot, options);
}

export const module: BuiltInCheckModule = { manifest, run };

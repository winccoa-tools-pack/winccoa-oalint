import fs from 'node:fs';
import path from 'node:path';
import type { Finding, Metric } from './types.js';

export interface PictureCheckOptions {
  maxBytes?: number;
  extensions?: string[];
}

export class PictureConfigError extends Error {}

const defaultMaxBytes = 1024 * 1024;
const defaultExtensions = ['bmp', 'xpm', 'jpg', 'png', 'svg', 'jpeg', 'gif', 'mng', 'ico', 'wmf'];

export function pictureCheck(
  project: string,
  options: PictureCheckOptions = {},
): { findings: Finding[]; metrics: Metric[] } {
  const maxBytes = options.maxBytes ?? defaultMaxBytes;
  const extensions = options.extensions ?? defaultExtensions;
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) {
    throw new PictureConfigError('Picture size limit must be a non-negative integer number of bytes.');
  }
  if (extensions.length === 0 || extensions.some((extension) => !/^[a-z0-9]+$/i.test(extension))) {
    throw new PictureConfigError('Picture extensions must be a non-empty list of extensions without dots.');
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
        message,
        severity: 'warning',
        fingerprint: `${ruleId}|${uri}`,
        locations: [{ uri, startLine: 1 }],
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

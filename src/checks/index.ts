import type { CheckManifest } from '../types.js';
import { module as ctrlppcheck } from './ctrlppcheck/index.js';
import { module as directories } from './directories/index.js';
import { module as markdown } from './markdown/index.js';
import { module as overloadedFiles } from './overloaded-files/index.js';
import { module as pictures } from './pictures/index.js';
import { module as scriptLibrary } from './script-library/index.js';
import { module as syntaxCheck } from './syntax-check/index.js';
import type { BuiltInCheckModule, CheckExecution, CheckRunContext } from './types.js';

export type { BuiltInCheckModule, CheckExecution, CheckRunContext } from './types.js';
export { markdownCheck } from './markdown/index.js';
export { pictureCheck } from './pictures/index.js';
export { CheckConfigurationError, CheckDependencyError } from './types.js';
export { directoryCheck } from './directories/index.js';

const builtInCheckModules: readonly BuiltInCheckModule[] = [
  markdown,
  ctrlppcheck,
  pictures,
  directories,
  overloadedFiles,
  scriptLibrary,
  syntaxCheck,
];

export function getBuiltInCheckModules(): readonly BuiltInCheckModule[] {
  return builtInCheckModules;
}

export function getBuiltInCheckManifests(): CheckManifest[] {
  return builtInCheckModules.map(({ manifest }) => manifest);
}

export function runBuiltInCheck(check: CheckManifest, context: CheckRunContext): CheckExecution | undefined {
  const module = builtInCheckModules.find(
    (candidate) => candidate.manifest.id === check.id && candidate.manifest.entryPoint === check.entryPoint,
  );
  return module?.run?.(context);
}

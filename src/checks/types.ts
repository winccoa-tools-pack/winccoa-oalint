import type { CheckManifest, Finding, Metric } from '../types.js';

export class CheckConfigurationError extends Error {}
export class CheckDependencyError extends Error {}

export function isWinccoaVersion(value: unknown): value is string {
  return typeof value === 'string' && /^\d+\.\d+(?:\.\d+)?$/.test(value);
}

export interface CheckExecution {
  findings: Finding[];
  metrics: Metric[];
}

export interface CheckRunContext {
  projectRoot: string;
  options?: Record<string, unknown>;
  subProjectPaths?: string[];
  winccoaVersion?: string;
}

export interface BuiltInCheckModule {
  manifest: CheckManifest;
  run?: (context: CheckRunContext) => CheckExecution;
}

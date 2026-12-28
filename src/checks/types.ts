import type { CheckManifest, Finding, Metric } from '../types.js';

export class CheckConfigurationError extends Error {}
export class CheckDependencyError extends Error {}

export interface CheckExecution {
  findings: Finding[];
  metrics: Metric[];
}

export interface CheckRunContext {
  projectRoot: string;
  options?: Record<string, unknown>;
  dependencyPaths?: string[];
}

export interface BuiltInCheckModule {
  manifest: CheckManifest;
  run?: (context: CheckRunContext) => CheckExecution;
}

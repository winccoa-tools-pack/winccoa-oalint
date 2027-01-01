export type Platform = 'windows' | 'linux' | 'macos' | 'docker';
export type OutputFormat = 'sarif' | 'json' | 'html' | 'junit';
export type RunnerType = 'npm' | 'node' | 'python' | 'executable' | 'shell' | 'batch' | 'winccoa-ctrl' | 'docker';

export interface DependencyManifest {
  id: string;
  kind: 'node' | 'python' | 'executable' | 'winccoa' | 'file' | 'docker';
  minimum: string | number;
  path?: string;
  remediation?: string;
}

export interface DockerRunnerConfig {
  image: string;
  workspace?: string;
  args?: string[];
}

export interface CheckManifest {
  id: string;
  name: string;
  description?: string;
  version: string;
  visibility?: 'public' | 'private';
  runner: RunnerType;
  entryPoint: string;
  workingDirectory?: string;
  env?: Record<string, string>;
  platforms: Platform[];
  outputs: OutputFormat[];
  dependencies?: DependencyManifest[];
  inputs?: Record<string, unknown>;
  docker?: DockerRunnerConfig;
}

export interface OalintConfig {
  $schema?: string;
  version: 1;
  checks: string[];
  exclude?: string[];
  outputs?: OutputFormat[];
  checkOptions?: Record<string, Record<string, unknown>>;
}

export interface FindingLocation {
  uri: string;
  startLine: number;
  startColumn?: number;
  endLine?: number;
  endColumn?: number;
}

export interface Finding {
  ruleId: string;
  helpUri?: string;
  message: string;
  severity: 'error' | 'warning' | 'note';
  fingerprint: string;
  locations?: FindingLocation[];
  fixes?: string[];
}

export interface Metric {
  id: string;
  name: string;
  value: number;
  unit?: string;
}

export interface ExecutionInfo {
  platform: Platform;
  durationMs: number;
  runner: RunnerType;
  entryPoint: string;
}

export interface OalintResult {
  $schema: string;
  schemaVersion: '1.0';
  status: 'success' | 'findings' | 'invalid-config' | 'execution-error';
  checkId: string;
  findings: Finding[];
  metrics: Metric[];
  execution: ExecutionInfo;
  executionError?: {
    code: string;
    message: string;
    remediation?: string;
  };
}

export interface OalintRunResult {
  $schema: string;
  schemaVersion: '1.0';
  status: 'success' | 'findings' | 'invalid-config' | 'execution-error';
  results: OalintResult[];
  summary: {
    checkCount: number;
    findingCount: number;
    errorCount: number;
  };
}

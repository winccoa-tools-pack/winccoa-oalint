import { existsSync } from 'node:fs';

export const exitCodes = Object.freeze({
  success: 0,
  findings: 1,
  invalidConfig: 2,
  executionError: 3,
  missingDependency: 4
});

export function normalizePlatform(platform = process.platform) {
  if (platform === 'win32') return 'windows';
  if (platform === 'linux') return 'linux';
  if (platform === 'darwin') return 'macos';
  return platform;
}

export function createExecutionError(code, message, remediation = '') {
  return {
    $schema: 'https://winccoa-tools-pack.github.io/winccoa-oalint/schemas/execution-result.schema.json',
    schemaVersion: '1.0',
    status: 'execution-error',
    code,
    message,
    remediation
  };
}

export function preflightDependencies(dependencies = [], platform = normalizePlatform()) {
  const missing = [];

  for (const dependency of dependencies) {
    if (dependency.kind === 'file' && dependency.path && !existsSync(dependency.path)) {
      missing.push({
        id: dependency.id,
        kind: dependency.kind,
        message: dependency.path + ' was not found',
        remediation: dependency.remediation ?? ''
      });
    }
  }

  return {
    platform,
    ok: missing.length === 0,
    missing
  };
}

export function createSarifResult(checkId, findings = []) {
  return {
    version: '2.1.0',
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    runs: [{
      tool: {
        driver: {
          name: 'OALint',
          rules: []
        }
      },
      properties: {
        checkId,
        schemaVersion: '1.0',
        platform: normalizePlatform()
      },
      results: findings
    }]
  };
}

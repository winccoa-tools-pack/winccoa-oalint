import fs from 'node:fs';
import path from 'node:path';
import { ProjEnvProjectConfig } from '@winccoa-tools-pack/npm-winccoa-core/types/project/ProjEnvProjectConfig';
import { getWinCCOAInstallationPathByVersion } from '@winccoa-tools-pack/npm-winccoa-core/utils/winccoa-paths';
import type { CheckManifest, Finding } from '../../types.js';
import { CheckConfigurationError, CheckDependencyError, isWinccoaVersion } from '../types.js';
import type { BuiltInCheckModule, CheckExecution, CheckRunContext } from '../types.js';

export const manifest: CheckManifest = {
  id: 'winccoa.overloaded-files',
  name: 'Overloaded files check',
  description: 'Finds project files that override files from WinCC OA or supplied subprojects.',
  version: '1.0.0',
  visibility: 'public',
  runner: 'node',
  entryPoint: 'built-in:overloaded-files',
  platforms: ['windows', 'linux', 'docker'],
  outputs: ['sarif', 'json'],
};

const allowedOverrides = new Set(
  [
    'config/powerconfig',
    'data/RDBSetup/ora/RDB_config_template.sql',
    'data/Reporting/Reporting.wsdl',
    'data/Reporting/Reporting_document_literal.wsdl',
    'data/Reporting/Templates/BIRT/alertGetPeriod_1DPE_Table.rptdesign',
    'data/Reporting/Templates/BIRT/dpGetPeriod_1DPE_Line_2D.rptdesign',
    'data/Reporting/Templates/BIRT/dpGetPeriod_2DPE_Bar_2D.rptdesign',
    'data/Reporting/Templates/BIRT/dpGetPeriod_2DPE_Bar_3D.rptdesign',
    'data/Reporting/Templates/BIRT/dpGetPeriod_4DPE_Bar_2D.rptdesign',
    'data/Reporting/Templates/BIRT/dpQuery_alarms_Timerange_Table.rptdesign',
    'data/Reporting/Templates/BIRT/dpQuery_AlertsCount_Bar_2D.rptdesign',
    'data/Reporting/Templates/BIRT/dpQuery_Value_Bar_2D.rptdesign',
    'data/Reporting/Templates/BIRT/dpQuery_Value_Pie_2D.rptdesign',
    'data/Reporting/Templates/BIRT/dpQuery_Value_Pie_3D.rptdesign',
    'data/Reporting/Templates/BIRT/localization.properties',
    'data/Reporting/Templates/BIRT/localization_de_AT.properties',
    'data/Reporting/Templates/InformationServer/WinCC_OA_AlarmTable.rdl',
    'data/Reporting/Templates/InformationServer/WinCC_OA_LineChart.rdl',
    'data/iec104/PKI/certs/iec.crt',
    'data/iec104/PKI/certs/iecRoot.crt',
    'data/iec104/PKI/crl/empty.del',
    'data/iec104/PKI/private/iec.key',
    'data/iec104/PKI/private/iecRoot.key',
    'data/opcua/client/PKI/CA/certs/WinCC_OA_UA_Client.der',
    'data/opcua/client/PKI/CA/certs/WinCC_OA_UA_Server.der',
    'data/opcua/client/PKI/CA/crl/empty.del',
    'data/opcua/client/PKI/CA/private/WinCC_OA_UA_Client.pem',
    'data/opcua/client/PKI/CA/rejected/empty.del',
    'data/opcua/client/PKI/issuers/certs/empty.del',
    'data/opcua/client/PKI/issuers/crl/empty.del',
    'data/opcua/server/PKI/CA/certs/WinCC_OA_UA_Client.der',
    'data/opcua/server/PKI/CA/certs/WinCC_OA_UA_Server.der',
    'data/opcua/server/PKI/CA/crl/empty.del',
    'data/opcua/server/PKI/CA/private/WinCC_OA_UA_Server.pem',
    'data/opcua/server/PKI/CA/rejected/empty.del',
    'data/opcua/server/PKI/issuers/certs/empty.del',
    'data/opcua/server/PKI/issuers/crl/empty.del',
    'data/xls_report/ATVTemplate.xltm',
    'data/xls_report/CstTemplate.xltm',
    'data/xls_report/OprTemplate.xltm',
    'data/xls_report/Report.cmd',
    'data/xls_report/Report.mdb',
    'data/xls_report/Report.xls',
    'data/xls_report/SQLTemplate.xltm',
    'data/xls_report/StdTemplate.xltm',
    'scripts/userDrivers.ctl',
    'scripts/userPara.ctl',
    'scripts/libs/aesuser.ctl',
    'scripts/libs/asModifyDisplay.ctl',
    'scripts/libs/classes/oaTest/OaTest.ctl',
    'scripts/libs/driverSettings_HOOK.ctl',
    'panels/vision/aes/_AS_propFilterExtended.pnl',
    'panels/vision/aes/_ES_propFilterExtended.pnl',
  ].map((item) => (process.platform === 'win32' ? item.toLowerCase() : item)),
);

function keyFor(value: string): string {
  return process.platform === 'win32' ? value.toLowerCase() : value;
}

function isWithin(parent: string, value: string): boolean {
  const relative = path.relative(parent, value);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

function fileExists(file: string): boolean {
  try {
    return fs.statSync(file).isFile();
  } catch (error) {
    if (error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) {
      return false;
    }
    throw error;
  }
}

function directoryPath(value: string, label: string): string {
  const resolved = fs.realpathSync(value);
  if (!fs.statSync(resolved).isDirectory()) throw new Error(`${label} is not a directory: ${value}`);
  return resolved;
}

export function compareProjectFiles(project: string, installation: string, subProjects: string[]): CheckExecution {
  const root = directoryPath(project, 'Project path');
  const oaRoot = directoryPath(installation, 'WinCC OA installation');
  const subProjectRoots = subProjects.map((item) => directoryPath(path.resolve(root, item), 'Subproject path'));
  const roots = [...subProjectRoots, oaRoot];
  if (roots.some((item) => keyFor(item) === keyFor(root))) {
    throw new CheckConfigurationError('The project cannot also be a subproject or WinCC OA installation.');
  }

  const findings: Finding[] = [];
  let scanned = 0;
  const pending = [root];
  while (pending.length > 0) {
    const directory = pending.pop()!;
    const entries = fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const file = path.join(directory, entry.name);
      const relative = path.relative(root, file).split(path.sep).join('/');
      const key = keyFor(relative);
      if (key === keyFor('config') || key === keyFor('log') || key === keyFor('db/wincc_oa')) continue;
      if (key === keyFor('data/AddonInformation.json')) continue;
      if (entry.isDirectory()) {
        if (!roots.some((sourceRoot) => isWithin(sourceRoot, file))) pending.push(file);
        continue;
      }
      if (!entry.isFile() || allowedOverrides.has(key)) continue;
      scanned++;
      const source = roots.find((item) => fileExists(path.join(item, relative)));
      if (!source) continue;
      const uri = relative.split('/').map(encodeURIComponent).join('/');
      const sourceKind = source === oaRoot ? 'WinCC OA' : 'subproject';
      findings.push({
        ruleId: 'overloaded-files.overridden',
        message: `Project file overrides a file from ${sourceKind}: ${path.join(source, relative)}`,
        severity: 'warning',
        fingerprint: `overloaded-files.overridden|${uri}`,
        locations: [{ uri, startLine: 1 }],
      });
    }
  }
  findings.sort((a, b) => a.fingerprint.localeCompare(b.fingerprint));
  return {
    findings,
    metrics: [{ id: 'project-files-compared', name: 'Project files compared', value: scanned, unit: 'files' }],
  };
}

export function run({
  projectRoot,
  options = {},
  subProjectPaths = [],
  winccoaVersion,
}: CheckRunContext): CheckExecution {
  if (Object.keys(options).some((key) => key !== 'subProjectPaths')) {
    throw new CheckConfigurationError('Unknown overloaded files check option.');
  }
  const configured = options.subProjectPaths === undefined ? [] : options.subProjectPaths;
  if (!Array.isArray(configured) || configured.some((item) => typeof item !== 'string' || item.trim() === '')) {
    throw new CheckConfigurationError('subProjectPaths must be an array of non-empty paths.');
  }
  const configPath = path.join(projectRoot, 'config', 'config');
  let version = winccoaVersion;
  if (version === undefined) {
    try {
      version = new ProjEnvProjectConfig(configPath).getEntryValue('proj_version');
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
        throw new CheckConfigurationError(`Project config not found: ${configPath}. Provide --winccoa-version.`);
      }
      throw error;
    }
  }
  if (!isWinccoaVersion(version)) {
    throw new CheckConfigurationError(`Provide --winccoa-version or a valid proj_version in ${configPath}.`);
  }
  const installation = getWinCCOAInstallationPathByVersion(version);
  if (!installation) throw new CheckDependencyError(`WinCC OA ${version} must be installed.`);
  return compareProjectFiles(projectRoot, installation, [...configured, ...subProjectPaths]);
}

export const module: BuiltInCheckModule = { manifest, run };

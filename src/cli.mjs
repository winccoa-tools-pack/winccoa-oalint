#!/usr/bin/env node

import { fileURLToPath } from 'node:url';
import { exitCodes, normalizePlatform, preflightDependencies } from './core.mjs';

const help = `OALint - unified WinCC OA static analysis\n\nUsage:\n  oalint list\n  oalint doctor\n  oalint run --check <id> --project <path> [--format sarif|json] [--out <path>]\n\nExit codes:\n  0 success\n  1 findings\n  2 invalid configuration\n  3 execution error\n  4 missing dependency\n`;

function parseArgs(argv) {
  const command = argv[0] ?? 'help';
  const options = {};

  for (let index = 1; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg.startsWith('--')) continue;
    const key = arg.slice(2);
    const value = argv[index + 1];
    if (value && !value.startsWith('--')) {
      options[key] = value;
      index += 1;
    } else {
      options[key] = true;
    }
  }

  return { command, options };
}

export function main(argv = process.argv.slice(2), io = console) {
  const { command, options } = parseArgs(argv);

  if (command === '--help' || command === '-h' || command === 'help') {
    io.log(help.trim());
    return exitCodes.success;
  }

  if (command === 'list') {
    io.log('No checks are registered in this initial Core release.');
    return exitCodes.success;
  }

  if (command === 'doctor') {
    const report = preflightDependencies([], normalizePlatform());
    io.log(JSON.stringify(report, null, 2));
    return report.ok ? exitCodes.success : exitCodes.missingDependency;
  }

  if (command === 'run') {
    if (!options.check || !options.project) {
      io.error('Missing required options: --check and --project');
      return exitCodes.invalidConfig;
    }

    io.error(`Check '${options.check}' is not registered in this initial Core release.`);
    return exitCodes.executionError;
  }

  io.error(`Unknown command: ${command}`);
  io.log(help.trim());
  return exitCodes.invalidConfig;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = main();
}

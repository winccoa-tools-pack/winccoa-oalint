import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

function collectTestFiles(rootDir: string): string[] {
  const out: string[] = [];
  const stack = [rootDir];

  while (stack.length > 0) {
    const dir = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) stack.push(fullPath);
      if (entry.isFile() && entry.name.endsWith('.test.ts')) out.push(fullPath);
    }
  }

  return out.sort();
}

const rawArgs = process.argv.slice(2);
const coverageMode = rawArgs.includes('--coverage');
const targets = rawArgs.filter(arg => !arg.startsWith('-'));
if (targets.length === 0) {
  console.error('Usage: node --import tsx scripts/run-node-tests.ts <file|dir>');
  process.exit(2);
}

const cwd = process.cwd();
const files = targets.flatMap(target => {
  const resolved = path.resolve(cwd, target);
  try {
    const stat = fs.statSync(resolved);
    if (stat.isFile() && resolved.endsWith('.test.ts')) return [resolved];
    if (stat.isDirectory()) return collectTestFiles(resolved);
  } catch {
    return [];
  }
  return [];
});

if (files.length === 0) {
  console.error(`No '*.test.ts' files found under: ${targets.join(', ')}`);
  process.exit(1);
}

let failed = false;
if (coverageMode) {
  const result = spawnSync(
    process.execPath,
    ['--import', 'tsx', '--experimental-test-coverage', '--test', ...files],
    { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 }
  );

  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  process.stdout.write(result.stdout ?? '');
  process.stderr.write(result.stderr ?? '');

  fs.mkdirSync(path.resolve(process.cwd(), 'coverage'), { recursive: true });
  fs.writeFileSync(path.resolve(process.cwd(), 'coverage/report.txt'), output);

  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (summaryPath) {
    fs.appendFileSync(summaryPath, `## OALint test coverage\n\n\`\`\`text\n${output}\n\`\`\`\n`);
  }

  if (result.status !== 0) failed = true;
} else {
  for (const file of files) {
    const result = spawnSync(process.execPath, ['--import', 'tsx', '--test', file], { stdio: 'inherit' });
    if (result.status !== 0) failed = true;
  }
}
process.exit(failed ? 1 : 0);

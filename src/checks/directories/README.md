# Directory Check

## Purpose and scope

The built-in `winccoa.directories` check validates the project root and
reports empty directories and directories containing too many immediate files
or subdirectories. It runs without a WinCC OA installation and does not modify
the project.

## Run

```powershell
oalint run --check winccoa.directories --project-path C:\ws\Project `
  --format sarif --out .\reports\directories.sarif
```

The project root is checked for nonstandard directories, including tool
directories such as `.git`, `.github`, `.vscode` and `node_modules`. Standard
root directories are optional. Root files are ignored, and the empty and
count-limit rules do not apply to the root itself.
`--project-path` always identifies the project root; sub-project paths are
not used by this check.

By default, the check recursively scans the canonical project-relative paths
from `ProjEnvProjectFileSysStruct` in
[`npm-winccoa-core`](https://github.com/winccoa-tools-pack/npm-winccoa-core/blob/78705dd49acb11f1e86b11f8f2d21e574339496c/src/types/project/ProjEnv.ts#L101-L127):
`bin`, `source`, `help`, `msg`, `config`, `pictures`, `printers`, `colorDB`,
`panels`, `images`, `scripts`, `scripts/libs`, `data`, `log`, `dplist`, `nls`
and `javascript`. Missing default paths are skipped. `db` is allowed at the
project root, but `db/wincc_oa` and its contents are never scanned, even when
using custom roots. Picture path aliases are scanned only once.

`scripts/libs` is a separate logical area: it is not counted in or traversed
from `scripts`, but is scanned separately by default. The default limits for
each scanned directory are 10 direct files and 5 direct subdirectories. The
file limit does not apply to `log` or its descendants; the other rules still
apply. An item exactly at the limit passes. Only regular files and directories
count; symbolic links are ignored.

The generic directory rules still apply to `msg`, including language
directories such as `msg/<lang>/messages.cat`. A dedicated
internationalization check could later validate languages and translations;
this is not implemented by the directory check.

## Configuration

The generic runner's `checkOptions` accepts:

- `directories`: non-empty array of project-relative scan roots; defaults to
  the canonical paths listed above.
- `exclude`: array of project-relative files or directories omitted from
  counts and traversal, including entire directory subtrees and root
  validation; default `[]`.
- `maxFiles`: maximum immediate files outside `log`, default `10`.
- `maxSubdirectories`: maximum immediate subdirectories, default `5`.
- `checkEmpty`: whether to report empty directories, default `true`.

For example:

```typescript
registry.run(manifest, {
  cwd: projectRoot,
  checkOptions: {
    directories: ['scripts', 'panels'],
    exclude: ['scripts/generated'],
    maxFiles: 20,
  },
});
```

Limits must be non-negative safe integers. Paths must stay inside the project;
the project root cannot be excluded. Root validation also runs when custom
scan roots are supplied. Explicit scan roots must exist, must not be within
`db/wincc_oa`, and must not be symbolic links or pass through one; default
roots through symlinks are skipped.
Select `scripts` or `scripts/libs` separately to run them with different
limits. An explicit `directories: ['.']` recursively scans the project except
`db/wincc_oa`, including the libraries as a separate area, without applying the
count rules to the root. Unknown and invalid options are configuration errors.
The CLI currently cannot supply check options and always uses the defaults.

## Results and limitations

### `directories.unknown-root`

**What it checks:** Root-level directory names against standard WinCC OA and
checked-project directories.

**Why it matters:** Unexpected root folders usually indicate generated
output, external tools or misplaced project content.

**Good defaults:** Standard project folders. Repository folders such as
`.git`, `.github`, `.vscode` and `node_modules` can be explicitly excluded
when appropriate.

**Do not exceed:** The configured excluded-root policy. Do not disable the
rule broadly to hide misplaced source files.

**Repair:** Move project content into a standard directory or add it explicitly
to `exclude` only when it is intentionally outside the WinCC OA project
layout.

### `directories.empty`, `directories.max-files`, `directories.max-subdirectories`

**What they check:** Empty directories and immediate file/subdirectory counts.

**Why they matter:** They reveal packaging drift, stale output and directory
structures that are too dense to maintain.

**Good defaults:** `checkEmpty: true`, `maxFiles: 10`, `maxSubdirectories: 5`;
log trees keep the file limit exemption.

**Do not exceed:** Additive bulk limits without review. Missing an
empty-directory rule can hide abandoned paths.

**Repair:** Remove or populate empty directories, split dense directories,
move generated files, or document a narrow limit/option override.

- `directories.unknown-root`: a nonstandard, non-excluded root directory.
- `directories.empty`: no regular files or non-excluded directories.
- `directories.max-files`: the immediate file count exceeds the limit.
- `directories.max-subdirectories`: the immediate subdirectory count exceeds
  the limit.
- Findings are warnings with project-relative locations and stable rule IDs.
  The `directories-scanned` metric counts checked directories, including the
  separately validated project root. No score is calculated.
- Symbolic links are neither followed nor counted. Excluded files and
  directories are not counted in their parent.
- Missing configured scan roots, unreadable directories and invalid project
  paths produce execution errors, not clean results.

## Tests

```powershell
node --import tsx scripts/run-node-tests.ts test/checks/directories
```

# Directory Check

## Purpose and scope

The built-in `winccoa.directories` check reports empty directories and
directories containing too many immediate files or subdirectories. It helps
identify structures that may be difficult to navigate. It runs without a
WinCC OA installation and does not modify the project.

## Run

```powershell
oalint run --check winccoa.directories --project C:\ws\Project `
  --format sarif --out .\reports\directories.sarif
```

By default, the entire project directory is scanned recursively, including
hidden directories such as `.git` and `node_modules`. The default limits are
10 direct files and 5 direct subdirectories. An item exactly at the limit
passes. Only regular files and directories count; symbolic links are ignored.

## Configuration

The generic runner's `checkOptions` accepts:

- `directories`: non-empty array of project-relative roots, default `['.']`.
- `exclude`: array of project-relative files or directories omitted from
  counts and traversal, including entire directory subtrees; default `[]`.
- `maxFiles`: maximum immediate files, default `10`.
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
the project root cannot be excluded. Configured scan roots must exist and
must not be symbolic links or pass through one. Unknown and invalid options
are configuration errors. The CLI currently cannot supply check options and
always uses the defaults.

## Results and limitations

- `directories.empty`: no regular files or non-excluded directories.
- `directories.max-files`: the immediate file count exceeds the limit.
- `directories.max-subdirectories`: the immediate subdirectory count exceeds
  the limit.
- Findings are warnings with project-relative locations and stable rule IDs.
  The `directories-scanned` metric counts checked directories. No score is
  calculated.
- Symbolic links are neither followed nor counted. Excluded files and
  directories are not counted in their parent.
- Missing configured scan roots, unreadable directories and invalid project
  paths produce execution errors, not clean results.

## Tests

```powershell
node --import tsx scripts/run-node-tests.ts test/checks/directories
```

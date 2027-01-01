# WinCC OA Syntax Check

`winccoa.syntax-check` runs WinCC OA's UI manager to check CTRL scripts and
panels. It requires a WinCC OA installation and a version of
`@winccoa-tools-pack/npm-winccoa-syntax-check` that supports `--project-path` and
`--report-file`. Those features are not present in the currently published
1.0.7 package and must be released before this integration can be used.

```powershell
oalint run --check winccoa.syntax-check --project-path C:\ws\Project `
  --winccoa-version 3.20 --sub-project-path C:\ws\Library
```

For a project with an existing config, the check uses it and reads
`proj_version` unless `--winccoa-version` is supplied. Sub-project paths
cannot be added to an existing config through this check.

For a project without a config, the syntax-check package creates a temporary
config in the project, uses `-autofreg`, then unregisters it and removes the
config. A colliding project registration is an error. The directory must be
writable; do not register another project with the same name concurrently.
An interrupted or forcibly terminated run may require manual cleanup.
The supplied sub-project paths are used for lookup; only the main project is
scanned. WinCC OA may create other files, such as logs, in the project.

Options in `checkOptions["winccoa.syntax-check"]` are `mode` (`all`, `scripts`
or `panels`), `integrity` (boolean), `scriptsPath`, `panelsPath` and `timeout`
in milliseconds. The default mode is `all` and the default timeout is 60000 ms.
Start paths are relative to their respective project directories.

Known CTRL and unreadable-panel diagnostics become findings. Unrecognized
WinCC OA errors and execution failures are reported as execution errors, not
as clean results. `OALINT_SYNTAX_CHECK_CLI` can point to the compatible package's
JavaScript CLI when it cannot be resolved from OALint.

The opt-in end-to-end test needs WinCC OA and a locally built compatible
syntax-check CLI:

```powershell
$env:OALINT_SYNTAX_TEST_VERSION = '3.20'
$env:OALINT_SYNTAX_CHECK_CLI = 'C:\path\to\syntax-check\dist\cjs\cli.js'
node --import tsx --test test/integration/syntax-check.test.ts
```

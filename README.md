# OALint

`OALint` is a unified WinCC OA static-analysis platform for local
developers and CI systems.

OALint requires Node.js 26 LTS or newer. Python checks use the version declared
by their manifest; the built-in Python template currently requires Python 3.14
or newer and does not bundle third-party Python packages.

Status: early public monorepo. It includes a Node CLI, manifest-based runners,
built-in Markdown analysis, a CtrlPPCheck adapter boundary, versioned JSON
schemas and SARIF output. Further integrations remain roadmap work.

## Repository layout

```text
src/       Core CLI plus independent src/checks/<name>/ modules
test/      Shared tests and test/checks/<name>/ module tests/fixtures
schemas/   Public JSON schemas
examples/  Platform, CI and editor-task examples
docs/      Architecture, contracts and migration documentation
```

Checks remain independent modules so they can later move into dedicated
repositories. Private customer and ETM checks can consume the same manifests
and normalized results.

See [Monorepo and package consumption](docs/monorepo-and-consumption.md) for
the public/private boundary, extraction rules and current package-loading
limits. Example host integrations are available for
[GitHub Actions](examples/github-actions-oalint.yml) and a
[VS Code task](examples/vscode-oalint-tasks.json).

## Commands

```powershell
oalint --help
oalint doctor
oalint list
oalint run --check winccoa.example --project-path C:\ws\Project `
  --format sarif --out .\reports\oalint.sarif
```

```bash
npx @winccoa-tools-pack/oalint --help
npx @winccoa-tools-pack/oalint doctor
npx @winccoa-tools-pack/oalint list
npx @winccoa-tools-pack/oalint run --check winccoa.example \
  --project-path ./Project --format sarif --out ./reports/oalint.sarif
```

Run the configured check set from a versioned JSON config:

```powershell
oalint run --config .\oalint.json --project-path C:\ws\Project `
  --format sarif --out .\reports\oalint.sarif
```

See [Configuration](docs/configuration.md) for multi-check reports, excludes,
and format selection.

The `run` command also accepts `--winccoa-version <version>` and repeatable
`--sub-project-path <path>` options as shared context for checks that use them.
Use `--project-path` for the project directory; the former `--project`
option is not supported.

Convert a prior normalized JSON report to JSON or SARIF:

```powershell
oalint export --in .\reports\oalint.json --format sarif `
  --out .\reports\oalint.sarif
```

Batch JSON reports are converted to one SARIF run per check. HTML and JUnit
export are not implemented yet.
Text-only fix suggestions are included in SARIF result properties as
`suggestedFixes`; they are not automatic file edits.

## Exit codes

- `0`: success
- `1`: findings
- `2`: invalid configuration
- `3`: execution error
- `4`: missing dependency

## Runner contract

The runner layer supports `npm`, `node`, `python`, `executable`, `shell`,
`batch`, `winccoa-ctrl` and later `docker` adapters. It provides:

- platform-specific native execution
- working directory and environment options
- timeout and cancellation information
- native JSON normalization to findings and metrics
- execution error separation
- stable exit-code mapping

Native plain-text output is not converted into findings. A runner may emit
JSON with `findings` and `metrics`; otherwise the result is success or an
execution error according to its exit state.

## Picture check

`winccoa.pictures` checks picture file sizes and extensions without WinCC OA.
See the [picture check documentation](src/checks/pictures/README.md) for
usage, configuration and limitations.

## Overloaded files check

`winccoa.overloaded-files` detects project files that override files from the
installed WinCC OA version or optional subprojects. WinCC OA must be installed.
For projects without `config/config`, provide `--winccoa-version 3.22` when
running the check.
See the [overloaded files documentation](src/checks/overloaded-files/README.md)
for dependency paths, fixed exceptions and usage.

## CTRL script and library check

`winccoa.script-library` analyzes `.ctl` files under `scripts/` and
`scripts/libs/` separately using the CTRL-enabled Lizard fork. It runs without
WinCC OA, but requires Python 3.8 or newer and the fork:

```powershell
py -3 -m pip install "git+https://github.com/winccoa-tools-pack/lizard.git@d7f7450c5cd82dd31f4a3c6050f35614a4be5f0f"
oalint run --check winccoa.script-library --project-path C:\ws\Project
```

The check reports function length, cyclomatic complexity and parameter-count
limits, plus file NLOC, function count and average complexity. Defaults retain
the existing Quality Gate upper limits; the `scripts` and `libraries` limits
can be configured independently. This is a C-like heuristic analysis, not a
CTRL syntax check or AST. Compiled `.ctc` files are not analyzed. See
[issue #5](https://github.com/winccoa-tools-pack/winccoa-oalint/issues/5) for
the decision on future parser migration.
See the [script and library check documentation](src/checks/script-library/README.md)
for configuration and limitations.

## WinCC OA syntax check

`winccoa.syntax-check` checks CTRL scripts and panels using the WinCC OA UI
manager. It requires WinCC OA and a compatible syntax-check package release.
See the [syntax-check documentation](src/checks/syntax-check/README.md) for
requirements, temporary registration, configuration and limitations.

## Directory check

`winccoa.directories` checks the project root against the recommended WinCC OA
directory structure, and reports empty directories and excessive numbers of
files or subdirectories. See the [directory check documentation](src/checks/directories/README.md)
for usage, configuration and limitations.

The database subtree `db/wincc_oa` is not scanned, and `log` has no file-count
limit. The generic rules still apply to `msg/<lang>/messages.cat` layouts;
language and translation validation could be added as a separate future
internationalization check.

## Public schemas

Versioned JSON Schemas are published in `schemas/`:

- `check-manifest.schema.json`
- `runner-manifest.schema.json`
- `config.schema.json`
- `result.schema.json`
- `run-result.schema.json`
- `finding.schema.json`
- `metric.schema.json`
- `execution-error.schema.json`
- `dependency.schema.json`
- `platform.schema.json`

The public versioned schema URLs, compatibility policy, and report-state
contract are documented in [Schema contracts](docs/schema-contracts.md).

## Report model

- SARIF 2.1.0 is the primary findings format.
- JSON is used for normalized results, configuration and execution metadata.
- Findings, metrics and execution failures are separate result types.

## Development

```powershell
npm test
npm run lint
npm start -- --help
```

See [Releases](docs/releases.md) for the version-tagged npm publishing process.

## License

MIT

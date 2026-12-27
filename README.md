# OALint

`OALint` is a unified WinCC OA static-analysis platform for local
developers and CI systems.

OALint requires Node.js 26 LTS or newer. Python checks use the version declared
by their manifest; the built-in Python template currently requires Python 3.14
or newer and does not bundle third-party Python packages.

Status: initial public monorepo scaffold. The public implementation starts
with a Node CLI, JSON contracts and SARIF-compatible result generation.

## Repository layout

```text
src/       Core CLI and normalized result helpers
checks/    Public check implementations and manifests
schemas/   Public JSON schemas
examples/  Windows, Linux and Docker examples
docs/      Architecture, contracts and migration documentation
test/      Unit and contract tests
```

Checks remain independent modules so they can later move into dedicated
repositories. Private customer and ETM checks can consume the same manifests
and normalized results.

## Commands

```powershell
oalint --help
oalint doctor
oalint list
oalint run --check winccoa.example --project C:\ws\Project `
  --format sarif --out .\reports\oalint.sarif
```

```bash
npx @winccoa-tools-pack/oalint --help
npx @winccoa-tools-pack/oalint doctor
npx @winccoa-tools-pack/oalint list
npx @winccoa-tools-pack/oalint run --check winccoa.example \
  --project ./Project --format sarif --out ./reports/oalint.sarif
```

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

`winccoa.pictures` recursively checks regular files in a project's `pictures`
directory, without requiring WinCC OA. It reports `pictures.max-size` when a
file exceeds 1,048,576 bytes and `pictures.extension` when its extension is
not one of `bmp`, `xpm`, `jpg`, `png`, `svg`, `jpeg`, `gif`, `mng`, `ico`
or `wmf`. Extensions are case-insensitive; file contents are not validated.
Findings are warnings and include a project-relative location. The check
reports the number of scanned files as a metric and does not calculate scores.

The project path must exist and be a directory. A missing `pictures` directory
is treated as an empty scan; symbolic links inside it are not followed. An
unreadable directory or file is an execution error.

```powershell
oalint run --check winccoa.pictures --project C:\ws\Project `
  --picture-max-bytes 2097152 --picture-extensions png,jpg,svg `
  --format sarif --out .\reports\pictures.sarif
```

Both options are optional. The byte limit must be a non-negative integer, and
the comma-separated list must contain extensions without leading dots. A file
exactly at the size limit passes. Omit the options to use the defaults above.

## Public schemas

Versioned JSON Schemas are published in `schemas/`:

- `check-manifest.schema.json`
- `runner-manifest.schema.json`
- `config.schema.json`
- `result.schema.json`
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

## License

MIT

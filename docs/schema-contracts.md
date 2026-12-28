# Schema contracts

OALint publishes JSON Schema Draft 2020-12 contracts at
`https://winccoa-tools-pack.github.io/winccoa-oalint/schemas/v1/`. The `v1`
path is the immutable major-version boundary. Additive, backward-compatible
changes stay under `v1`; incompatible changes require a new versioned path.

| Contract        | Filename                      |
| --------------- | ----------------------------- |
| Check manifest  | `check-manifest.schema.json`  |
| Runner manifest | `runner-manifest.schema.json` |
| Configuration   | `config.schema.json`          |
| Result          | `result.schema.json`          |
| Configured run  | `run-result.schema.json`      |
| Finding         | `finding.schema.json`         |
| Metric          | `metric.schema.json`          |
| Execution error | `execution-error.schema.json` |
| Dependency      | `dependency.schema.json`      |
| Platform        | `platform.schema.json`        |

The checked-in files under `schemas/` are the source of truth. The
`Publish JSON schemas` workflow publishes them without changing their contents,
so relative references resolve within the same versioned directory. Manifests,
configuration and normalized JSON reports identify their contract with
`$schema`.

Findings describe project or source issues. Metrics are measurements and do
not affect the finding state. Execution errors describe checks that could not
run or complete; they are represented separately from findings and metrics.
SARIF 2.1.0 remains the primary findings format. OALint run properties record
the check ID and version, schema version, platform, runner, entry point and
duration; the tool driver identifies OALint and its repository.

When a runner reports an execution or configuration error, `--out` writes the
normalized error state in JSON. SARIF instead records an unsuccessful
invocation and a tool execution notification, not a clean run. Errors detected
before a runner starts (such as an unknown check) are reported on stderr.

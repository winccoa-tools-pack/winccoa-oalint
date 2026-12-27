# OALint architecture

## Goals

- A unified CLI across native Windows, native Linux and WinCC OA Docker images.
- Public Community checks and private ETM/customer adapters using the same contract.
- SARIF 2.1.0 for findings.
- JSON for configuration, execution metadata and aggregate results.
- A monorepo that permits later extraction of a check package or repository.

## Components

```text
CLI
  -> manifest discovery
  -> dependency doctor
  -> runner selection
  -> normalized result
  -> SARIF/JSON/HTML/JUnit exporter
```

## Check boundaries

A check must not depend on Jenkins, Azure DevOps or GitHub. It receives project
paths and runner options and returns normalized findings, metrics or execution
errors.

Private ETM policies may wrap public checks or add private manifests, but must
not alter the public report contract.

## Later repository extraction

Each check module should contain:

- `manifest.json`
- implementation
- fixtures and tests
- documentation
- platform definitions
- dependency declarations
- golden reports

This permits extraction as a package or repository without changing the OALint
Core CLI contract.

## Stable names and ownership

The public core repository is `winccoa-tools-pack/winccoa-oalint`; the npm
package is `@winccoa-tools-pack/oalint`. A check's manifest ID and its rule IDs
are its stable public identity. Package and repository names may change during
extraction without changing those IDs or the normalized result contract.

Public checks contain no ETM-only code, credentials, TFS policy or private
project fixtures. Private checks may consume the public CLI and schemas, then
apply customer or ETM policy in a separately permissioned repository. Private
credentials are supplied by the host environment and never stored in
manifests or public reports.

The initial monorepo does not implement automatic package installation or
plugin loading. Check manifests are discovered recursively from `checks/` or
the path passed with `--checks-dir`; runner entry points execute in the
selected project working directory. See
[Monorepo and package consumption](monorepo-and-consumption.md) for the
supported workflow and its current limits.

## Out of scope for the core bootstrap

- Installing or resolving private check packages automatically.
- Loading Jenkins or Azure credentials or ETM policy in the public package.
- VS Code Problems/Tree View diagnostics; the task example only invokes the
  CLI. The extension is a separate integration.
- GitHub, Jenkins or Azure publisher adapters; examples show host-native
  invocation and do not add publisher behavior to the core.

## Platform support

Every runner declaration must contain Windows and Linux commands or state why
a platform is unsupported. Docker support uses the same manifest entry point
with a mounted workspace.

## Report states

- `finding`: source/project defect
- `metric`: numeric measurement, not a finding
- `execution-error`: the tool did not run or did not complete
- `invalid-config`: the manifest or CLI input is invalid

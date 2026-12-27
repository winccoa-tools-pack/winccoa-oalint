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

## Platform support

Every runner declaration must contain Windows and Linux commands or state why
a platform is unsupported. Docker support uses the same manifest entry point
with a mounted workspace.

## Report states

- `finding`: source/project defect
- `metric`: numeric measurement, not a finding
- `execution-error`: the tool did not run or did not complete
- `invalid-config`: the manifest or CLI input is invalid

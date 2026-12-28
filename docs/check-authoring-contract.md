# Check Authoring Contract

Every built-in check is an independent module. Keep check-specific behavior
out of the generic CLI and runner.

## Required layout

```text
src/checks/<check-name>/
  index.ts       manifest and check implementation
  README.md      purpose, use, dependencies and motivation
  docs/          optional detailed or domain-specific documentation
test/checks/<check-name>/
  *.test.ts      module behavior and contract tests
  fixtures/      check-owned valid and invalid inputs
```

The module exports its `CheckManifest` and implements the built-in check
module contract from `src/checks/types.ts`. Add the module once to
`src/checks/index.ts`. The generic runner dispatches through that registry;
do not add check-ID conditionals to `src/runner.ts` or check-specific flags to
`src/cli.ts`. Check-specific runtime settings belong in the generic
`CheckRunContext.options` object; define and validate their shape inside the
owning module until public config wiring is available.

## README requirements

The module README explains:

- what the check analyzes and what it intentionally does not analyze
- how to invoke it locally and in CI
- required tools, versions, configuration and environment variables
- finding IDs, locations, severity, and metric meanings
- why the check exists and any domain assumptions or limitations
- how to run its focused tests

Use the optional module-local `docs/` directory for longer examples,
background, rule catalogs or migration notes. Keep the module README as the
concise entry point.

## Tests and stable behavior

Tests live beside the module boundary in `test/checks/<check-name>/` and cover
valid and invalid inputs, normalized findings/metrics, execution failures and
stable rule IDs/fingerprints as applicable. Shared CLI and runner contract
tests remain under `test/unit/`.

Keep manifest IDs, rule IDs, fingerprints and normalized result semantics
stable when moving a check to a separate repository. Update registry and
packaging tests when changing module discovery or distribution.

This document is also the future input contract for AI-assisted check
development. An AI authoring skill may scaffold code and tests from these
requirements, but must not merge or publish changes without the repository's
normal review and CI gates.

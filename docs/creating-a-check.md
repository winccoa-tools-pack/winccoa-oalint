# Creating an OALint check

A public or private check is an independent module under
`src/checks/<check-name>/`. Its implementation, manifest, README, and tests
belong to that check; shared execution and report serialization stay in OALint
Core.

## Required files

- `index.ts` exporting the check manifest and its implementation
- `README.md` in the check module directory
- unit tests under `test/checks/<check-name>/`
- integration fixtures owned by the check under `test/checks/<check-name>/`
- optional detailed docs under `docs/` in the check module directory
- Windows and Linux examples
- expected SARIF/JSON reports

## Public check rules

Public checks must not depend on Jenkins, Azure DevOps, TFS credentials or
ETM-only projects.

Private checks may wrap a public check and add ETM-specific policies.

## Local contract

1. Read project and CLI options.
2. Preflight dependencies.
3. Run the native or library tool.
4. Return findings, metrics and execution status.
5. Export SARIF and/or JSON.

## Templates

Use one of:

- `templates/check-npm`
- `templates/check-python`
- `templates/check-executable`
- `templates/check-ctrl`

## Add a check

For a new built-in check, create `src/checks/<check-name>/index.ts`, export its
manifest and implementation, add its tests under `test/checks/<check-name>/`,
and register it once in `src/checks/index.ts`. Follow the required module
layout in [Check authoring contract](check-authoring-contract.md).

For an external check consumed through `--checks-dir`, generate a starter
manifest and replace its ID, entry point, dependencies and supported platforms:

```powershell
npm start -- init --template executable --out .\checks\my-check
npm start -- list --checks-dir .\checks
```

`init` currently generates an external JSON manifest only; it does not scaffold
a built-in module or its tests. Contract tests in OALint validate starter
manifests against the public check-manifest schema.

During OALint development, run one check from this checkout with:

```powershell
npm start -- run --check winccoa.my-check --project-path C:\ws\Project `
  --checks-dir .\checks --format sarif --out .\reports\my-check.sarif
```

The current CLI runs one check per invocation. External check manifests are
discovered from `--checks-dir`; built-in check modules are registered in
`src/checks/index.ts`. The option does not install a package or change the
working directory used by the runner. See
[Monorepo and package consumption](monorepo-and-consumption.md) for package
and private-check guidance.

## Stability

A later standalone repository or npm package should keep:

- manifest ID
- rule IDs
- entry point behavior
- output contract
- test fixtures
- documentation

Only package/repository distribution should change. The implementation and
public contract should not be rewritten during extraction.

## Integration examples

- [GitHub Actions](../examples/github-actions-oalint.yml)
- [VS Code task](../examples/vscode-oalint-tasks.json)

The VS Code task runs the CLI and writes SARIF; it does not create editor
diagnostics. That requires the separate VS Code integration.

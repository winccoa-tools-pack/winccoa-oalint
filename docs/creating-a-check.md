# Creating an OALint check

A public or private check should be a small module with one manifest and one
normalized result adapter.

## Required files

- `manifest.json`
- implementation entry point
- unit and integration fixtures
- `README.md` or module documentation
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

Generate a starter manifest, then replace its ID, entry point, dependencies
and supported platforms with the values for the check:

```powershell
npm start -- init --template executable --out .\checks\my-check
npm start -- list --checks-dir .\checks
```

`init` currently generates the manifest only; it does not generate the check
implementation or its test suite. Add those files and valid/invalid fixtures
to the check module, then run that module's tests. Contract tests in OALint
validate every starter manifest against the public check-manifest schema.

During OALint development, run one check from this checkout with:

```powershell
npm start -- run --check winccoa.my-check --project C:\ws\Project `
  --checks-dir .\checks --format sarif --out .\reports\my-check.sarif
```

The current CLI runs one check per invocation. Check manifests are discovered
from `--checks-dir`; this option does not install a package or change the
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

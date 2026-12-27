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

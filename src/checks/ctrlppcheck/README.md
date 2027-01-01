# CtrlPPCheck Adapter

## Purpose

The `winccoa.ctrlppcheck` module defines the public check manifest and
normalizes CtrlPPCheck JSON or text diagnostics into OALint findings. The
native CtrlPPCheck executable is external; OALint does not bundle it.

## Run

Install a compatible CtrlPPCheck executable and make it available on `PATH`,
or set `OALINT_CTRLPPCHECK_PATH` to its path. Then run:

```powershell
npm start -- run --check winccoa.ctrlppcheck --project-path C:\ws\Project `
  --format sarif --out .\reports\ctrlppcheck.sarif
```

The module contract tests can be run with `node --import tsx
scripts/run-node-tests.ts test/checks/ctrlppcheck` from the repository root.

## Design notes

Rule IDs are prefixed with `ctrlppcheck.`. Fingerprints include the normalized
rule, project-relative file, line and message. Keep output parsing and
CtrlPPCheck-specific behavior in this module; generic process execution and
report serialization belong to OALint Core.

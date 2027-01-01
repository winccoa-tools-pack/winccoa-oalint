# Markdown Check

## Purpose

The built-in `winccoa.markdown` check runs Markdownlint against Markdown files
under the selected project. It normalizes Markdownlint rules into OALint
findings and reports file and line-count metrics. It does not modify files.

## Run

From the OALint repository:

```powershell
npm start -- run --check winccoa.markdown --project-path C:\ws\Project `
  --format sarif --out .\reports\markdown.sarif
```

For focused module tests, run `node --import tsx scripts/run-node-tests.ts
test/checks/markdown` from the repository root. The CLI test is the supported
user-facing entry point.

## Design notes

This module wraps the upstream Markdownlint CLI rather than maintaining a
second set of Markdown rules. Rule IDs retain the `markdownlint.MDxxx` prefix
so findings remain identifiable in SARIF and JSON. Markdownlint is a runtime
dependency of the OALint package because this built-in check uses it when
installed by a consumer.

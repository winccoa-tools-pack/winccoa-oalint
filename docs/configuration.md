# OALint Configuration

OALint accepts a version-1 JSON config validated by the public
[`config.schema.json`](../schemas/config.schema.json). Start from
[`examples/oalint.json`](../examples/oalint.json).

```powershell
oalint run --config .\oalint.json --project-path C:\ws\Project `
  --format sarif --out .\reports\oalint.sarif
```

The `checks` array selects one or more registered checks. Without `--check`,
`run --config` executes each configured check and produces a versioned batch
JSON report or a SARIF file with one run per check. With no `--out`, the selected
format is written to stdout. `--check <id>` can select a
single check from the config; it cannot add a check that is absent from the
config. Without an explicit `--format`, the CLI uses the first configured
format it supports (`json` or `sarif`), or JSON if `outputs` is omitted/empty.
HTML and JUnit are schema-recognized future formats, but the CLI does not emit
them yet.

`checkOptions` is a map from configured check ID to that check's runtime options.
For example:

```json
{
  "checkOptions": {
    "winccoa.pictures": {
      "maxBytes": 2097152,
      "extensions": ["png", "jpg", "svg"]
    }
  }
}
```

Each check validates and documents its own option keys and value types. The
CLI rejects option entries for check IDs that are not selected by `checks`.
Unknown or invalid module options are reported as invalid configuration.

`exclude` contains project-relative glob patterns. It filters findings with
matching source locations after each check runs; findings without locations
remain, and check metrics continue to describe the full scan. This is report
filtering, not a promise that excluded paths are skipped during check I/O.

Configured runs preserve per-check results and errors in the batch JSON
envelope. Their exit code is `2` if a check reports invalid configuration,
otherwise `3` for execution errors, `1` for findings, and `0` when all checks
complete without findings. A missing dependency retains exit code `4` when it
is the first execution failure reported to the CLI.

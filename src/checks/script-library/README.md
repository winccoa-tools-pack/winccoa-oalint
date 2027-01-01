# CTRL Script and Library Check

## Purpose and requirements

`winccoa.script-library` reports file and function metrics for `.ctl` files
under `scripts/` and `scripts/libs/`. Libraries are analyzed separately and
are not counted as ordinary scripts. Missing directories are optional.

The check runs without WinCC OA. It requires Python 3.8 or newer and the
CTRL-enabled Lizard fork:

```powershell
py -3 -m pip install "git+https://github.com/winccoa-tools-pack/lizard.git@d7f7450c5cd82dd31f4a3c6050f35614a4be5f0f"
oalint run --check winccoa.script-library --project-path C:\ws\Project
```

Set `OALINT_PYTHON` to the Python executable if it is not found on `PATH`.
Only plain-text `.ctl` files are analyzed; compiled `.ctc` files are skipped.

Lizard uses its C/C++-like reader for CTRL. Its results are heuristics, not
CTRL syntax validation or an abstract syntax tree. See the
[parser evaluation decision](https://github.com/winccoa-tools-pack/winccoa-oalint/issues/5)
for the future migration path.

## Defaults

The check retains the existing Quality Gate upper thresholds:

| Metric | Default |
| --- | ---: |
| File NLOC | 600 |
| Functions per file | 100 |
| Average CCN per file | 10 |
| Function NLOC | 80 |
| Constructor NLOC | 20 |
| Function CCN | 15 |
| Parameters per function | 10 |

These are configurable defaults, not universal quality targets. The same
defaults are used for scripts and libraries, but each area can be configured
independently. No score is calculated. Files without reported functions still
contribute file NLOC; the check does not flag short functions.

## Configuration

Use the generic OALint config's `checkOptions`:

```json
{
  "version": 1,
  "checks": ["winccoa.script-library"],
  "checkOptions": {
    "winccoa.script-library": {
      "scripts": {
        "maxFunctionNloc": 80,
        "maxFunctionCcn": 15,
        "maxParameters": 10
      },
      "libraries": {
        "maxFunctionNloc": 100,
        "maxFunctionCcn": 18,
        "maxParameters": 12
      }
    }
  }
}
```

Each area accepts `maxFileNloc`, `maxFunctions`, `maxAverageCcn`,
`maxFunctionNloc`, `maxConstructorNloc`, `maxFunctionCcn` and `maxParameters`.
Values must be non-negative numbers. Unknown options are configuration errors.

## Findings and metrics

- File findings: `file.max-nloc`, `file.max-functions` and
  `file.max-average-ccn`.
- Function findings: `function.max-nloc`, `function.max-ccn` and
  `function.max-parameters`.
- Rule IDs are prefixed with `scripts.` or `libraries.`.
- Metrics report analyzed file count, total NLOC, function count and average
  CCN separately for each area.
- A missing Python runtime or incompatible/missing Lizard fork is reported as
  a missing dependency. Read and analysis errors are execution errors.

## Tests

```powershell
node --import tsx scripts/run-node-tests.ts test/checks/script-library
```

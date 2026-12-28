# Runner contract

OALint runners execute native or package-based tools and normalize their
output into findings, metrics or execution errors.

## Runner types

- `npm`: `npm run <script>` on Windows and Linux
- `node`: `node.exe <script>` or `node <script>`
- `python`: `py -3.14 <script>` or `python3.14 <script>`
- `executable`: a direct executable path
- `shell`: PowerShell on Windows and Bash on Linux
- `batch`: `cmd.exe /d /c <command>` on Windows only
- `winccoa-ctrl`: native WCCOActrl on Windows and Linux
- `docker`: Docker image execution (implemented later)

## Working directory

The CLI passes the selected project or check directory as working directory.
A runner manifest may override this for package-local checks.

## Environment

Runners inherit the current process environment by default. A check manifest
may define additional environment variables for a native process.

## Timeout

The default timeout is 120 seconds. A timeout returns an execution error and
must not be reported as a source finding.

## Native output contract

A native runner may output JSON on stdout:

```json
{
  "findings": [],
  "metrics": []
}
```

Plain text is not interpreted as findings. This keeps executable failures and
source defects separate.

## Exit-code mapping

| Exit code                  | OALint status         |
| -------------------------- | --------------------- |
| `0` with findings          | findings              |
| `0` without findings       | success               |
| `1` with findings          | findings              |
| `1` without findings       | execution error       |
| `2`                        | invalid configuration |
| timeout or missing process | execution error       |

## Windows and Linux examples

### npm on Windows

```powershell
npm run oalint-example
```

### npm on Linux

```bash
npm run oalint-example
```

### Python on Windows

```powershell
py -3.14 check.py --project C:\ws\Project
```

### Python on Linux

```bash
python3.14 check.py --project ./Project
```

### WinCC OA CTRL

The `winccoa-ctrl` runner executes `WCCOActrl` with one script entry point.
The supported command forms are:

```text
WCCOActrl -proj <name> <script> [args]
WCCOActrl -config <path> <script> [args]
```

Do not use `-f` for this runner: pass the script filename directly after the
project/config arguments.

```json
{
  "checkOptions": {
    "winccoa.example": {
      "project": "DPE_monitor_test_3.22",
      "args": ["--mode", "ci"],
      "syntaxOnly": false,
      "winccoaVersion": "3.22"
    }
  }
}
```

`project` and `config` are mutually exclusive. `args` is passed after the CTRL
script filename. `syntaxOnly: true` adds `-syntax`. `winccoaVersion` lets
npm-core resolve the matching installed WCCOActrl. `OALINT_WCCOA_CTRL_PATH`
overrides discovery. Relative script paths resolve against the runner working
directory.

The Python check template requires Python 3.14 or newer. It currently declares
no third-party Python libraries; individual checks must declare and preflight
their own Python packages.

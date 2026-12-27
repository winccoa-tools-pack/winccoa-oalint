# Runner contract

OALint runners execute native or package-based tools and normalize their
output into findings, metrics or execution errors.

## Runner types

| Runner | Windows | Linux | Notes |
| ------ | ------- | ----- | ----- |
| `npm` | `npm run <script>` | `npm run <script>` | Package scripts |
| `node` | `node.exe <script>` | `node <script>` | Node scripts |
| `python` | `py -3.14 <script>` | `python3.14 <script>` | Python scripts |
| `executable` | executable path | executable path | Direct executable |
| `shell` | PowerShell | Bash | Inline shell command |
| `batch` | `cmd.exe /d /c <command>` | unsupported | Windows only |
| `winccoa-ctrl` | project or Docker | project or Docker | Needs WinCC OA |
| `docker` | Docker image | Docker image | Implemented later |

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

| Exit code | OALint status |
| --------- | ------------- |
| `0` with findings | findings |
| `0` without findings | success |
| `1` with findings | findings |
| `1` without findings | execution error |
| `2` | invalid configuration |
| timeout or missing process | execution error |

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

The Python check template requires Python 3.14 or newer. It currently declares
no third-party Python libraries; individual checks must declare and preflight
their own Python packages.

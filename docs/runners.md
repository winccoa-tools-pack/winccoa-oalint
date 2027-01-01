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
- `docker`: Docker CLI execution with a mounted project workspace

## Working directory

The CLI passes the selected project or check directory as working directory.
A check manifest may set `workingDirectory`. Relative paths resolve from the
selected project directory; absolute paths are used as supplied.

## Environment

Runners inherit the current process environment by default. A check manifest
may define additional variables with `env`. Runner options may override those
values; both layers are merged over the inherited environment.

## Timeout

The default timeout is 120 seconds. A timeout returns an execution error and
must not be reported as a source finding. Library callers can pass an
`AbortSignal` through `RunnerOptions.signal` to cancel an active process. The
CLI maps `SIGINT` and `SIGTERM` to that signal. A cancelled run returns an
execution error with code `aborted`, distinct from a timeout.

## Docker

A Docker runner mounts the selected project or check directory at a workspace
path inside the container. Configure the image and mount explicitly:

```json
{
  "runner": "docker",
  "entryPoint": "node /workspace/check.js",
  "docker": {
    "image": "node:26-alpine",
    "workspace": "/workspace",
    "args": ["--network", "none"]
  }
}
```

Set `OALINT_DOCKER_PATH` to an explicit Docker CLI executable when it is not
available on `PATH`. Docker startup failures and missing executables return an
actionable `missing-dependency` execution error. The runner does not require a
WinCC OA display or GUI manager.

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

| Exit code                         | OALint status         |
| --------------------------------- | --------------------- |
| `0` with findings                 | findings              |
| `0` without findings              | success               |
| `1` with findings                 | findings              |
| `1` without findings              | execution error       |
| `2`                               | invalid configuration |
| timeout, abort or missing process | execution error       |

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
      "connectToDataManager": false,
      "winccoaVersion": "3.22"
    }
  }
}
```

`project` and `config` are mutually exclusive. At least one of `project`,
`config`, or project discovery from the CTRL entry-point file is required.
Set `projectFromFile` to `true` to derive the registered project from the
entry-point script, or set it to an explicit file path to use that file for
discovery.

Before static analysis, register a Git checkout as a local WinCC OA project.
Use `projectFromFile: true` to find the registered project from the CTRL
entry-point script, or `projectFromFile: '<file>'` to discover from a specific
file. Explicit `project` or `config` options take precedence.
Use [`@winccoa-tools-pack/npm-winccoa-register-project`](https://github.com/winccoa-tools-pack/npm-winccoa-register-project)
to register the checkout
as non-runnable, then pass its project name with `project` or the config file
with `config`. This avoids requiring a running project. TestFramework integration
can set `connectToDataManager: true` when live Data/Event managers are needed.

`-n` is added by default so static analysis does not connect to Data/Event
Managers. Set `connectToDataManager: true` only for TestFramework or integration
checks that intentionally need a live project. `args` is passed after the CTRL
script filename. `syntaxOnly: true` adds `-syntax`. `winccoaVersion` lets
npm-core resolve the matching installed WCCOActrl. `OALINT_WCCOA_CTRL_PATH`
overrides discovery. Relative script paths resolve against the runner working
directory.

The Python check template requires Python 3.14 or newer. It currently declares
no third-party Python libraries; individual checks must declare and preflight
their own Python packages.

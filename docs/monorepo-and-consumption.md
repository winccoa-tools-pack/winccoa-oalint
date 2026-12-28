# Monorepo and package consumption

## Names and stable contracts

The public core repository is `winccoa-tools-pack/winccoa-oalint`; its npm
package is `@winccoa-tools-pack/oalint`. Install the CLI as a project
development dependency after publishing:

```powershell
npm install --save-dev @winccoa-tools-pack/oalint
```

Before the first public npm release, build this checkout and use `npm link` or
install a locally packed tarball for development. Do not make CI depend on a
personal global installation.

The manifest `id`, rule IDs, entry-point behavior and normalized JSON/SARIF
contracts remain stable across package or repository extraction. A check
module under `src/checks/<check-name>/` owns its manifest, implementation and
README; matching tests and fixtures live under `test/checks/<check-name>/`.
Extraction changes distribution, not those interfaces.

## Public and private checks

Public checks are maintained in public repositories and must not require
ETM-only projects, TFS credentials or private policy. Consumers install the
public CLI and make check manifests discoverable under `checks/`, or pass a
different directory with `--checks-dir`.

Private checks and policy stay in a separately permissioned repository or
package. A consuming developer or CI job checks out that content using its
own access controls and passes the directory to OALint. Keep credentials in
the host's secret store and environment; never put them in a manifest, public
repository, fixture or report. Private policies may wrap public checks, but
must use the same result contract.

The current CLI discovers external manifests recursively; built-in modules
are explicitly registered in `src/checks/index.ts`. It does not install
dependencies, resolve package entry points or load runner plugins. Runner
entry points execute with the selected project as their working directory.
Therefore, check tools must already be installed or available on `PATH`, and
relative entry-point paths are relative to the project. Automatic package
resolution and private adapter loading remain future work.

## Host integrations

The [GitHub Actions example](../examples/github-actions-oalint.yml) assumes
the consuming project has OALint in its lockfile and a `winccoa.markdown`
check is suitable. It uploads SARIF to Code Scanning and requires the
`security-events: write` permission and repository support for Code Scanning.

The [VS Code task example](../examples/vscode-oalint-tasks.json) invokes the
same CLI and writes a SARIF file. It does not map findings to the Problems
view; that behavior belongs to the separate VS Code extension.

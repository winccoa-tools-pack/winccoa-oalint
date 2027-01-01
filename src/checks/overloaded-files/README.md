# Overloaded Files Check

## Purpose and requirements

`winccoa.overloaded-files` finds project files with the same project-relative
path as a file in the installed WinCC OA version or an explicitly supplied
subproject. It checks project files only, not collisions between subprojects.
Findings identify the first matching subproject in the supplied order, or WinCC
OA if no subproject matches. File contents are not compared.

**WinCC OA must be installed.** Specify the version with `--winccoa-version`,
or omit it to read `proj_version` from the project's `config/config`. The
explicit version takes precedence. The check locates that exact installed
version using `@winccoa-tools-pack/npm-winccoa-core`. A missing installation is
reported as a missing dependency, not as a clean result.

## Run

```powershell
oalint run --check winccoa.overloaded-files --project-path C:\ws\Project
```

For a non-runnable project without `config/config`, specify its target version:

```powershell
oalint run --check winccoa.overloaded-files --project-path C:\ws\Subproject `
  --winccoa-version 3.22
```

By default, the project is compared only with its installed WinCC OA version.
Pass `--sub-project-path` once per subproject, in search order:

```powershell
oalint run --check winccoa.overloaded-files --project-path C:\ws\Project `
  --sub-project-path C:\ws\SubprojectA --sub-project-path C:\ws\SubprojectB `
  --format sarif --out .\reports\overloaded.sarif
```

Relative subproject paths are resolved against the project root. Every supplied
path must exist and be a directory. The project root cannot be its own
subproject. Subprojects are not discovered automatically.

The generic JSON config can also supply subproject paths:

```json
{
  "version": 1,
  "checks": ["winccoa.overloaded-files"],
  "checkOptions": {
    "winccoa.overloaded-files": {
      "subProjectPaths": ["../SubprojectA", "../SubprojectB"]
    }
  }
}
```

CLI subproject paths are appended after those in the config. The list of
predefined allowed WinCC OA overrides is fixed and is not configurable.

## Reading project paths from config

The core library reads repeated `proj_path` entries from the project's config.
For a config containing literal paths, an integration can retrieve the paths
and pass the desired subprojects with `--sub-project-path`:

```typescript
import path from 'node:path';
import { ProjEnvProjectConfig } from '@winccoa-tools-pack/npm-winccoa-core/types/project/ProjEnvProjectConfig';

const projectRoot = path.resolve('C:\\ws\\Project');
const config = new ProjEnvProjectConfig(path.join(projectRoot, 'config', 'config'));
const paths = config.getEntryValueList('proj_path') ?? [];
const subProjects = paths
  .map((item) => path.resolve(projectRoot, item))
  .filter((item) => path.relative(projectRoot, item) !== '');

console.log(subProjects);
```

This example does not expand environment variables, resolve included configs,
or recursively discover subprojects. Review the paths and their order before
passing them to OALint. For registered projects, `ProjEnvProject.getSubProjects()`
is another API available in the core library.

## Registered subprojects

The CLI currently accepts paths, not project names. An integration can look up
a registered project using the core library's `findProjectRegistryById()` and
derive its path from the registry entry's `installationDir` and `id`. The
project must first be registered, for example with
[`npm-winccoa-register-project`](https://github.com/winccoa-tools-pack/npm-winccoa-register-project).
The current core registry API emits diagnostic output and starts a watcher;
integrations should account for both and stop the watcher when finished.

## Scope and results

- The check skips `config/`, `log/`, `db/wincc_oa/` and
  `data/AddonInformation.json`, as well as predefined allowed override paths.
- `overloaded-files.overridden` reports a project-relative location and the
  first matching source path. Results are warnings.
- The `project-files-compared` metric counts eligible project files compared.
- Project symbolic links are not followed. Nested subproject and installation
  directories are not scanned as part of the project. Errors reading the
  project, installation or subproject paths are reported rather than silently
  ignored.
- This check does not evaluate whether content is identical or resolve
  subprojects automatically.

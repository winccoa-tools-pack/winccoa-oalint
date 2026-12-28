# Overloaded Files Check

## Purpose and requirements

`winccoa.overloaded-files` finds project files with the same project-relative
path as a file in the installed WinCC OA version or an explicitly supplied
dependency. It checks project files only, not collisions between dependencies.
Findings identify the first matching dependency in the supplied order, or WinCC
OA if no dependency matches. File contents are not compared.

**WinCC OA must be installed.** The check reads `proj_version` from the
project's `config/config` and locates that exact version using
`@winccoa-tools-pack/npm-winccoa-core`. A missing installation is reported as a
missing dependency, not as a clean result.

## Run

```powershell
oalint run --check winccoa.overloaded-files --project C:\ws\Project
```

By default, the project is compared only with its installed WinCC OA version.
Pass `--dependency` once per subproject, in search order:

```powershell
oalint run --check winccoa.overloaded-files --project C:\ws\Project `
  --dependency C:\ws\SubprojectA --dependency C:\ws\SubprojectB `
  --format sarif --out .\reports\overloaded.sarif
```

Relative dependency paths are resolved against the project root. Every supplied
path must exist and be a directory. The project root cannot be its own
dependency. Dependencies are not discovered automatically.

The generic JSON config can also supply dependencies:

```json
{
  "version": 1,
  "checks": ["winccoa.overloaded-files"],
  "checkOptions": {
    "winccoa.overloaded-files": {
      "dependencies": ["../SubprojectA", "../SubprojectB"]
    }
  }
}
```

CLI dependencies are appended after those in the config. The list of
predefined allowed WinCC OA overrides is fixed and is not configurable.

## Reading project paths from config

The core library reads repeated `proj_path` entries from the project's config.
For a config containing literal paths, an integration can retrieve the paths
and pass the desired subprojects with `--dependency`:

```typescript
import path from 'node:path';
import { ProjEnvProjectConfig } from '@winccoa-tools-pack/npm-winccoa-core/types/project/ProjEnvProjectConfig';

const projectRoot = path.resolve('C:\\ws\\Project');
const config = new ProjEnvProjectConfig(path.join(projectRoot, 'config', 'config'));
const paths = config.getEntryValueList('proj_path') ?? [];
const dependencies = paths
  .map((item) => path.resolve(projectRoot, item))
  .filter((item) => path.relative(projectRoot, item) !== '');

console.log(dependencies);
```

This example does not expand environment variables, resolve included configs,
or recursively discover dependencies. Review the paths and their order before
passing them to OALint. For registered projects, `ProjEnvProject.getSubProjects()`
is another API available in the core library.

## Scope and results

- The check skips `config/`, `log/`, `db/wincc_oa/` and
  `data/AddonInformation.json`, as well as predefined allowed override paths.
- `overloaded-files.overridden` reports a project-relative location and the
  first matching source path. Results are warnings.
- The `project-files-compared` metric counts eligible project files compared.
- Project symbolic links are not followed. Nested dependency and installation
  directories are not scanned as part of the project. Errors reading the
  project, installation or dependency paths are reported rather than silently
  ignored.
- This check does not evaluate whether content is identical or resolve
  subproject dependencies automatically.

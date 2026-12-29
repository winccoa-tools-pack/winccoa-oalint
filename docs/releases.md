# Releases

OALint uses the repository Git Flow and Release Planner workflows. The
`Release Planner` workflow runs weekly and can also be started manually from
GitHub Actions. Manual runs default to dry-run; disable `dry_run` to create the
proposed release PRs.

Pull requests targeting `develop` or `main` run formatting, lint, build and
unit-test checks on Ubuntu and Windows. Release and hotfix pull requests to
`main` additionally require a versioned `CHANGELOG.md` entry.

After the release candidate is validated, the `Release` workflow publishes the
stable npm package with the `latest` dist-tag. Both Pre-Release workflows
publish tested packages with the `next` dist-tag. These workflows use the
organization-provided `NPM_TOKEN` secret and publish only from the
`winccoa-tools-pack` repository.

Pre-release versions use the current `package.json` version and a commit
suffix. With the current `0.1.0` baseline, a prerelease looks like
`0.1.0-<shortsha>`; after a planned patch bump it can look like
`0.1.1-<shortsha>`. Both remain below `1.0.0`.

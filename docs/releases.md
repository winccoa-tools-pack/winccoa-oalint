# Releases

OALint uses the repository Git Flow and Release Planner workflows. The
`Release Planner` workflow runs weekly and can also be started manually from
GitHub Actions. Manual runs default to dry-run; disable `dry_run` to create the
proposed release PRs.

Pull requests targeting `develop` or `main` run formatting, lint, build and
unit-test checks on Ubuntu and Windows. Release and hotfix pull requests to
`main` additionally require a versioned `CHANGELOG.md` entry.

After the release candidate is validated, the `Release` workflow publishes the
stable npm package with the `latest` dist-tag. The workflow uses the
organization-provided `NPM_TOKEN` secret and publishes only from the
`winccoa-tools-pack` repository.

The current template configuration does not publish pre-release versions to
npm: both pre-release workflows pass `publish_to_npm: false`. They create
GitHub pre-releases with tested tarballs instead. The Alpha workflow's success
message currently says the package is published to npm with `next`, which does
not match its configuration; do not rely on that npm dist-tag until the
template setting is corrected.

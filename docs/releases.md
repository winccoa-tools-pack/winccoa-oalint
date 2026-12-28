# Releases

The npm package is published only by manually dispatching the GitHub Actions
workflow from a version tag. The workflow runs `npm ci` and `npm test`, verifies
the selected tag matches `package.json`, then publishes the public scoped
package with npm provenance. Pushing a tag alone does not publish.

Before publishing:

1. Update `version` in `package.json` and `package-lock.json` together.
2. Ensure the matching commit is on `main` and its CI checks pass.
3. Configure the repository secret `NPM_TOKEN` with package publish access.
4. Create and push the matching tag, for example `v0.1.0`.
5. Dispatch the workflow from that tag:

   ```powershell
   gh workflow run publish-npm.yml --ref v0.1.0
   ```

The tag must exactly match the package version. A mismatch fails before
publishing. The workflow does not publish on ordinary pushes to `main` or on a
tag push alone.

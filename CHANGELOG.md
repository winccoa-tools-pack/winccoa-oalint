# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.2] - 2027-01-01

### Added

- add Docker native platform support
- add WinCC OA syntax check
- support cancellation and manifest overrides
- add actionable OALint rule help metadata

### Fixed

- use project-path in Docker smoke
- clarify project path and preserve finding guidance
- use syntax check project path option
- treat project as exact directory target
- respect subproject targets in directory check

### Changed

- cover average complexity threshold
- Add CTRL script and library metrics check

## [0.1.1] - 2026-12-29

### Fixed

- enable PR activity workflow (#16)
- resolve katex security advisory (#15)
- allow deploy-pages action updates (#12)

### Changed

- use reusable release branch workflow
- bump actions/deploy-pages from 4 to 5 (#11)
- publish prerelease versions to npm
- bump actions/upload-artifact from 4 to 7 (#9)
- bump actions/configure-pages from 5 to 6 (#10)
- bump crazy-max/ghaction-github-labeler from 6 to 7 (#7)
- bump actions/setup-python from 6 to 7 (#8)

## [0.1.0] - 2026-12-28

### Added

- Initial OALint framework with the CLI, normalized reports, JSON schemas,
  and built-in checks.

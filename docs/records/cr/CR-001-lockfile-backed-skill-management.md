# CR-001: Add lockfile-backed skill management

**Status:** In Review
**Type:** Feature
**Branch:** main
**Base branch:** main
**Base commit:** 0f6839bbc0d4b4c8a1fc34145ef2caaa8f603d32
**Parent CR:** None
**Covers:** #g001, #g001#t01, #g001#t02, #g001#t03, #g001#t04, #g001#t05

## Why

Projects need a deterministic record of skills managed by the local `skillz` registry, exact version checks, and a single command for refreshing managed copies.

## What changed

- Added deterministic project-root `.skillz-lock` creation with exact author, version, and install-path entries.
- Added exact-version installs, npm-style install aliases and `name@version`, registry listing, and lock-driven updates.
- Added a bundled `skillz` guidance skill that is installed and locked with every local installation.
- Normalized author/version metadata across all local registry skills and constrained npm package contents to the CLI and registry.
- Added end-to-end tests for destination selection, lock isolation, version matching, and managed updates.

## Behavior

`skillz <name>` installs the requested package and the `skillz` guidance package into the selected project agent directory, then records only those managed packages in `.skillz-lock`. `skillz update` replaces all locked packages from the current local registry while preserving unlisted directories. Exact version requests succeed only when they match the one version currently present in the local registry. Global installs remain untracked.

## Files changed

| File | Semantic role |
|---|---|
| `src/cli.js` | Skill installation, locking, and update CLI |
| `test/cli.test.js` | End-to-end CLI behavior coverage |
| `README.md` | Installation, usage, and development documentation |
| `skillz/SKILL.md` | Repository-local agent guidance |
| `*/SKILL.md` | Registry package metadata |
| `package.json` | Executable, test command, and publish allowlist |
| `.agents/skills/clips/SKILL.md` | Repository-local clips workflow installed during initialization |
| `.agents/skills/skillz/SKILL.md` | Automatically installed repository-local skillz guidance |
| `.skillz-lock` | Managed-skill lockfile initialized with only the skillz-managed guidance skill |
| `.vscode/settings.json` | Clips initialization editor setting |
| `.gitignore` | Ignores macOS `.DS_Store` files |

## Test plan

- [x] `npm test` — 8 assertions passed
- [x] `node --check src/cli.js`
- [x] `npm pack --dry-run --json` — only allowlisted CLI and registry files included
- [x] Linked `skillz --version` and `skillz list` smoke tests

## Compatibility and operations

Existing shorthand installation and global installation remain supported. Local installs gain a project lockfile and bundled guidance skill. Historical version storage and semver ranges remain out of scope; an exact request must match the current local-registry version.

## Documentation and records

Added the bundled `skillz` guidance skill. No ADR or FDR was needed because the lock format and CLI behavior are contained within this feature and its change record.

## Review

- [x] Changed files inspected
- [x] Regression coverage reviewed
- [x] CR branch and base verified
- [x] Stacked dependency reviewed, if applicable
- [ ] Ready to merge

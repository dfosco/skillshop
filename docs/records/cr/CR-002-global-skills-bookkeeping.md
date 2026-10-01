# CR-002: Track global skill installs and reconcile bookkeeping on every command

**Status:** In Review
**Type:** Feature
**Branch:** main
**Base branch:** main
**Base commit:** 51bb9dd93eb6a56bed6faddfca35f2010cb491f6
**Parent CR:** None
**Covers:** Untracked

## Why

Explicitly global skills were untracked: nothing repaired their frontmatter, nothing cleaned up missing paths, and none of this worked outside Git repositories. Project-local bookkeeping (lockfile normalization, registration, exclusions) only ran during explicit install flows.

## What changed

- Added `~/.skillz/global-skills.json` as the registry for explicit global installs; older global installs are recorded when reinstalled explicitly, and unrelated global skills are never adopted by directory scanning.
- Every command — including help, version queries, and failed commands — reconciles the current project's lockfile, registration, and Git exclusions: normalizes the lockfile, drops missing installation paths, repairs registrations, removes registrations whose lockfile no longer exists, and repairs frontmatter of tracked installed skills while preserving bodies and extra fields.
- Frontmatter repair: names match installation directories; author and version come from the installation record with installed or bundled metadata as fallback; missing descriptions come from the bundled skill; healthy files are left untouched.
- Global removal addresses the configured paths by name; global copies are not migrated when the configured agents change.
- Invalid lockfiles, unsafe paths, and unsupported frontmatter error out instead of being silently discarded; Git index cleanup remains an explicit `skillz migrate` operation.
- Documented in README and `skills-content/skillz/SKILL.md` (frontmatter version bumped to 2026.10.1); the repository's own `.skillz-lock` records the loopz skill install.

## Behavior

Documented in the README "Registry and bookkeeping" additions and the skillz SKILL.md; covered by the added `test/cli.test.js` suites for global install records, reconciliation, frontmatter repair, and failure diagnostics.

## Files changed

| File | Semantic role |
|---|---|
| `src/cli.js` | Global-skills registry, per-command reconciliation, frontmatter repair |
| `test/cli.test.js` | Coverage for the new behavior |
| `README.md` | Registry, bookkeeping, and global-skill documentation |
| `skills-content/skillz/SKILL.md` | Guidance for the installed skillz skill |
| `.skillz-lock` | Repository's own loopz bookkeeping |

## Test plan

- [x] `npm test` — 41 passing at commit time

## Compatibility and operations

- Existing unrecorded global installs stay untracked until explicitly reinstalled; no scanning adoption.
- The repository's Git `.gitignore` is still never modified.

## Documentation and records

- README, SKILL.md; FDR not yet written — defer to the feature's author.

## Review

- [ ] Changed files inspected
- [ ] Regression coverage reviewed
- [ ] CR branch and base verified
- [ ] Stacked dependency reviewed, if applicable
- [ ] Ready to merge

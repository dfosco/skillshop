# CR-003: Rename the CLI to skillshop with skillz compatibility

**Status:** In Review
**Type:** Feature
**Branch:** main
**Base branch:** main
**Base commit:** d56356c2835018e1c8a6722739bba86d55d33287
**Parent CR:** None
**Covers:** Untracked

## Why

The repository has been renamed to `skillshop`, but the checked-in package metadata still exported only the `skillz` executable. Installing `github:dfosco/skillshop` therefore did not create a `skillshop` command. The rename also needs to preserve existing `skillz` installations and their project/home state.

## What changed

- Renamed the package and primary executable to `skillshop`; retain `skillz` as a CLI alias.
- Use `.skillshop-lock`, `~/.skillshop`, and `SKILLSHOP_HOME` for new state. Continue reading `.skillz-lock`, `~/.skillz`, and `SKILLZ_HOME` as legacy state, and write new lockfiles with the new name.
- Rename the bundled management skill to `skillshop`; keep a short `skillz` compatibility skill for existing lockfiles.
- Add the `grilling` skill and ensure it can be installed globally from the registry.
- Extend `skillshop agents` to use the nearest ancestor `AGENTS.md`, apply sibling `*.block.md` files in a managed block, and update all supported global instruction destinations with `--global`.
- Update agent guidance markers, help text, README, tests, and behavior records for the new name and compatibility behavior.

## Behavior

- `npm install --global github:dfosco/skillshop` exports a `skillshop` executable from `package.json`; `skillz` remains available as an alias.
- `skillshop grilling --global` installs the bundled `grilling` skill.
- Existing `.skillz-lock` repositories and `~/.skillz` state remain discoverable; new lock writes and new default state use the `skillshop` names.
- `skillshop agents` uses the nearest `AGENTS.md`, preserves user content around managed blocks, and incorporates adjacent local fragments. `skillshop agents --global` updates Codex, shared `.agents`, and Copilot guidance files.

## Files changed

| File | Semantic role |
|---|---|
| `package.json` | Package name, executable names, release version |
| `src/cli.js` | CLI rename, legacy state compatibility, agents target/fragment integration |
| `src/agents-instructions.js` | Skillshop markers and local-fragment block behavior |
| `skills-content/skillshop/SKILL.md` | Current bundled registry guidance |
| `skills-content/skillz/SKILL.md` | Legacy command compatibility guidance |
| `skills-content/grilling/SKILL.md` | New grilling skill |
| `README.md` | Installation and migration instructions |
| `test/cli.test.js` | Rename, global grilling install, legacy lock, and agents integration coverage |
| `test/fragments.test.js` | Skillshop marker regression coverage |
| `docs/records/fdr/FDR-001-composable-agents-instructions.md` | Updated current agents behavior |
| `docs/records/fdr/FDR-002-skillshop-cli-and-legacy-compatibility.md` | CLI identity and compatibility behavior |

## Test plan

- [x] `npm test` — 73 passing.
- [x] `npm pack --dry-run` includes `skills-content/grilling/SKILL.md` and both bin mappings.
- [x] Installed the packed tarball into an isolated npm prefix; both `skillshop --version` and `skillz --version` returned 1.1.0, and `skillshop grilling --global` installed the skill under the isolated home.
- [ ] Install the release from `github:dfosco/skillshop#v1.1.0` into an isolated npm prefix; verify `skillshop --version` and `skillshop grilling --global`.

## Compatibility and operations

- The old command remains a direct alias. Existing state names are read for migration and compatibility.
- Release by pushing `main` and tag `v1.1.0`; installation uses the GitHub repository, not the npm registry.

## Documentation and records

- README, FDR-001 (agent instruction behavior), FDR-002 (CLI rename/compatibility).

## Review

- [ ] Changed files inspected
- [ ] Regression coverage reviewed
- [ ] CR branch and base verified
- [ ] Stacked dependency reviewed, if applicable
- [ ] Ready to merge

# CR-001: Composable agents instructions with managed refresh

**Status:** In Review
**Type:** Feature
**Branch:** add-agents-content-fragment-system
**Base branch:** main
**Base commit:** 51bb9dd93eb6a56bed6faddfca35f2010cb491f6
**Parent CR:** None
**Covers:** #g001, #g001#t01–#g001#t07

## Why

`skillz agents` appended the whole `agents-content/AGENTS.md` and a package-version marker. The marker blocked refresh at the same version, a new package version appended a duplicate copy, and the single file made the bundled guidance monolithic.

## What changed

- Added `src/agents-instructions.js`: fragment composition (base template + `*.block.md` files), managed-block application (`begin`/`end` markers, unchanged/refreshed/installed), and legacy-marker migration; `src/legacy-agents-content.js` snapshots the 0.3.x-era guidance bytes that identify legacy installations.
- Rewrote `agents-content/AGENTS.md` as the base template and extracted the guidance into `000_communication-writing.block.md` and `001_external-actions.block.md`.
- Rewrote `installAgents` in `src/cli.js` to compose once, plan every target before writing, and log installed/refreshed/unchanged outcomes.
- Documented behavior in README and records (ADR-001, FDR-001); bumped the package to 0.4.0.

## Behavior

See FDR-001; verified by `test/fragments.test.js` (composition, ordering, exclusion, verbatim insertion, failure modes, managed-block lifecycle, migration) and the agents tests in `test/cli.test.js` (end-to-end install, rerun, refresh, legacy migration, abort diagnostics).

## Files changed

| File | Semantic role |
|---|---|
| `src/agents-instructions.js` | Fragment renderer and managed-block application |
| `src/legacy-agents-content.js` | Legacy 0.3.x guidance snapshot for migration |
| `src/cli.js` | Agents install orchestration and error handling |
| `agents-content/AGENTS.md` | Base template with `{{ blocks }}` |
| `agents-content/000_communication-writing.block.md` | Extracted communication fragment |
| `agents-content/001_external-actions.block.md` | Extracted external-actions fragment |
| `package.json` | Version 0.4.0 |
| `test/fragments.test.js` | Renderer and managed-block unit tests |
| `test/cli.test.js` | End-to-end agents install tests |
| `README.md` | Fragment usage and destination documentation |
| `docs/records/adr/ADR-001-knap-syntax-subset-renderer.md` | Knap decision |
| `docs/records/fdr/FDR-001-composable-agents-instructions.md` | Durable behavior record |

## Test plan

- [x] `npm test` — 54 passing (node --test)
- [x] `npm pack --dry-run` lists `agents-content/AGENTS.md` and both `*.block.md` files

## Compatibility and operations

- Node.js floor stays at 18 (ADR-001).
- Existing 0.3.x installations migrate automatically; edited legacy guidance is preserved with a diagnostic instead of being removed.
- Installed guidance shape changes from flat content + version marker to the managed block; rerunning `skillz agents` from 0.3.x performs the migration.

## Documentation and records

- ADR-001 (knap decision), FDR-001 (behavior), README "Agent instructions" section.

## Review

- [ ] Changed files inspected
- [ ] Regression coverage reviewed
- [ ] CR branch and base verified
- [ ] Stacked dependency reviewed, if applicable
- [ ] Ready to merge

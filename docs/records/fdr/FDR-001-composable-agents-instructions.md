# FDR-001: Composable agents instructions with managed refresh

**Status:** Active
**Date:** 2026-10-02
**Behavior commit:** 27723e8360a6b86afcd51e3de887fdc69ec22ffa
**Supersedes:** None

## Overview

`skillz agents` installs the bundled agent guidance as a composed document instead of appending a flat file. The composition comes from `agents-content/AGENTS.md` (the base template) plus every `*.block.md` file directly inside `agents-content/`.

## Behavior

- The base template inserts a named fragment with `{{ fragments["name.block.md"] }}` (double or single quotes) and every unreferenced fragment with `{{ blocks }}`.
- Explicit references are collected across the whole base before rendering, so a fragment referenced after the `{{ blocks }}` placeholder is still excluded from the aggregate.
- Fragment files sort by filename byte order; `000_first.block.md` sorts before `010_later.block.md`, while plain `10_` sorts before `2_`. Zero-pad numeric prefixes.
- Fragment contents are trimmed and inserted literally; a fragment's own `{{ ... }}` text is not interpreted.
- Unknown `{{ ... }}` expressions, missing fragments, and references to non-fragment files fail the command before any target file changes.
- Installed guidance sits between `<!-- skillz agents: begin vX.Y.Z -->` and `<!-- skillz agents: end -->`.
- Rerunning `skillz agents` replaces the managed block when the composed content or package version changed, preserves all surrounding user content, and changes nothing when everything is already current.
- Installations from skillz 0.3.x (flat guidance plus `<!-- skillz agents: AGENTS.md@<version> -->`) are recognized by their exact historical content and migrated to the managed block; repeated legacy copies are consolidated. Edited or unrecognized legacy guidance is left in place and the command fails with the offending line number.
- Project-local installation targets the repository-root `AGENTS.md` and is skipped when it does not exist. Global targets are `~/.agents/AGENTS.md` (Codex) and `~/.copilot/copilot-instructions.md` (Copilot). Both global files are validated before either is written.
- Destination instruction files are installation targets only: skillz does not interpret fragment references inside them. User-authored templates with configurable fragment locations are deferred to a follow-up goal.

## Design decisions

- ADR-001 records why rendering uses an internal Knap-syntax subset rather than the knap dependency (Node 18 vs. Node 20).
- Migration matches legacy content byte-exactly against `src/legacy-agents-content.js`, the snapshot of the only guidance shape ever shipped through 0.3.x; ambiguity always wins over deletion.

## Related

- Goal #g001, CR-001, ADR-001

## Open questions

- None.

# FDR-001: Composable agents instructions with managed refresh

**Status:** Active
**Date:** 2026-10-02
**Behavior commit:** PENDING
**Supersedes:** None

## Overview

`skillshop agents` installs bundled guidance and user-authored fragments into managed blocks instead of appending a flat file. The bundled composition comes from `agents-content/AGENTS.md` plus every `*.block.md` file directly inside `agents-content/`.

## Behavior

- The base template inserts a named fragment with `{{ fragments["name.block.md"] }}` (double or single quotes) and every unreferenced fragment with `{{ blocks }}`.
- Explicit references are collected across the whole base before rendering, so a fragment referenced after the `{{ blocks }}` placeholder is still excluded from the aggregate.
- Fragment files sort by filename byte order; `000_first.block.md` sorts before `010_later.block.md`, while plain `10_` sorts before `2_`. Zero-pad numeric prefixes.
- Fragment contents are trimmed and inserted literally; a fragment's own `{{ ... }}` text is not interpreted.
- Unknown `{{ ... }}` expressions, missing fragments, and references to non-fragment files fail the command before any target file changes.
- Installed guidance sits between `<!-- skillshop agents: begin vX.Y.Z -->` and `<!-- skillshop agents: end -->`.
- Rerunning `skillshop agents` replaces the managed block when the composed content or package version changed, preserves all surrounding user content, and changes nothing when everything is already current. Existing skillz managed markers are recognized and refreshed into the skillshop format.
- Installations from skillz 0.3.x (flat guidance plus `<!-- skillz agents: AGENTS.md@<version> -->`) are recognized by their exact historical content and migrated to the managed block; repeated legacy copies are consolidated. Edited or unrecognized legacy guidance is left in place and the command fails with the offending line number.
- Project-local installation finds the nearest ancestor `AGENTS.md` and is skipped when none exists. Every sibling `*.block.md` file is sorted by filename and rendered inside its own `<!-- skillshop fragments: begin -->` / `<!-- skillshop fragments: end -->` block. Removing all sibling blocks removes that managed fragment block while preserving surrounding user content.
- `skillshop agents --global` targets `~/.codex/AGENTS.md`, `~/.agents/AGENTS.md`, and `~/.copilot/copilot-instructions.md`. All global targets are validated before any are written. Each target uses sibling fragment files in its own directory.
- Destination files do not interpret template references; local fragments are included as an ordered aggregate managed block beside the nearest `AGENTS.md`.

## Design decisions

- ADR-001 records why bundled-template rendering uses an internal Knap-syntax subset rather than the knap dependency (Node 18 vs. Node 20).
- Migration matches legacy content byte-exactly against `src/legacy-agents-content.js`, the snapshot of the only guidance shape ever shipped through 0.3.x; ambiguity always wins over deletion.

## Related

- Goal #g001, CR-001, CR-003, ADR-001, FDR-002

## Open questions

- None.

# FDR-002: Skillshop CLI identity and skillz compatibility

**Status:** Active
**Date:** 2026-10-02
**Behavior commit:** e16ab4c
**Supersedes:** None

## Overview

The project and package are named `skillshop`. New installations use the `skillshop` command and state names. The previous `skillz` command and state names remain supported for existing users.

## Behavior

- The package is named `skillshop` and maps both `skillshop` and the legacy `skillz` executable to the CLI.
- New project installations use `.skillshop-lock`; the CLI reads `.skillz-lock` when the new lockfile is absent and writes the new-format lockfile on the next reconciliation.
- New default user state uses `~/.skillshop`; if it does not exist and `~/.skillz` does, the CLI continues using the old directory. `SKILLSHOP_HOME` is the preferred override; `SKILLZ_HOME` remains an alias.
- New local skill installations include the `skillshop` guidance skill. The small `skillz` skill remains as a compatibility pointer for installations that still request it.
- `skillshop agents` searches the current directory and ancestors for the nearest `AGENTS.md`, then composes bundled instructions and sibling `*.block.md` fragments. `skillshop agents --global` applies the same behavior to `~/.codex/AGENTS.md`, `~/.agents/AGENTS.md`, and `~/.copilot/copilot-instructions.md`.
- `skillshop grilling --global` installs the bundled `grilling` skill using the same global install tracking as other skills.

## Design decisions

- The executable name comes from the package `bin` field, not the GitHub repository slug. Renaming only the repository/package without adding a `skillshop` bin entry leaves users without the expected command.
- Keep `skillz` as an alias and read old state rather than forcing users to migrate before upgrading.

## Related

- CR-003, FDR-001

## Open questions

- None.

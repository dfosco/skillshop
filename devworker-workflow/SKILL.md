---
name: devworker-workflow
description: "Use for Worktop developer worktree lifecycle decisions: starting a change, adopting or preparing a worktree, running the isolated desktop app, accepting, merging, cleaning, or purging a worktree. Keeps devworker as internal enforcement and routes semantic review work to the change-review skill."
---

# Devworker workflow

Use this skill for repository development work, not Worktop product commands or generated user projects. Keep `npm run devworker` out of the product CLI, command palette, Tauri UI, and scaffolded user bundle.

Every repository change, including documentation and skill changes, needs one
repository-owned CR under `.agents/docs/cr/`. Use `$change-review` for semantic
CR content and evidence; commands remain the enforcement mechanism.

## Before acting

- Read `AGENTS.md`, `.agents/docs/GLOSSARY.md`, relevant architecture and ADR/FDR indexes, and related records.
- Inspect `git status`, current worktree/branch, and parent branch before choosing a lifecycle command.
- For every change, ensure a CR exists before editing, including documentation, skills, configuration, tests, and implementation. Use `start` with `--change` when bootstrapping normally; use `npm run change-request -- create "..."` only as the fallback for an existing worktree.

## Choose the command

| Situation | Command | Meaning |
|---|---|---|
| New change from parent worktree | `npm run devworker -- start <name> --change "<description>"` | Create branch/worktree, create or retarget CR, prepare isolated resources, and run app. |
| Existing registered non-main worktree | `npm run devworker -- start <name> --worktree <path> --change "<description>"` | Adopt it in place; never rename or move it. |
| Create Git worktree only | `npm run devworker -- create <name>` | No dependencies, app, commit, or merge. |
| Prepare isolated resources | `npm run devworker -- prepare <name-or-path>` | Idempotent resource/config setup. |
| Run prepared worktree | `npm run devworker -- run <name-or-path>` | Foreground instance-aware desktop runtime. |
| Mark merge-ready | `npm run devworker -- accept <name-or-path>` | Gate only; delegate evidence preparation to `$change-review`. |
| Squash merge accepted work | `npm run devworker -- merge <name-or-path>` | Requires current acceptance and clean parent; rebases onto recorded parent branch, reconciles branch CR numbering, then squash-merges. |
| Remove merged/abandoned worktree | `npm run devworker -- clean <name-or-path>` | Destructive cleanup; confirm scope and state first. |
| Remove stale instance state | `npm run devworker -- purge <name-or-path>` | Recovery only; never removes Git worktree or branch. |

`start` requires a descriptive change title. Do not silently perform a later lifecycle stage. Resolve ambiguous names to an exact path or branch before acting.

`merge` always rebases the accepted branch onto its recorded parent branch before
squashing. It detects branch-owned CRs whose numeric IDs collide with CRs already
on the parent, assigns free numbers, updates CR headers and parent provenance,
and rewrites CR filename references. Mechanical reconciliation is committed on
the change branch before the squash. Rebase conflicts stop the merge for manual
resolution; acceptance content changes remain gated by the existing acceptance
check.

## Runtime rules

Use `npm run dev:tauri` as default desktop launcher. It resolves current worktree, prepares isolated resources, then owns Vite, Tauri, runtime/preview ports, state, logs, and terminal-broker resources. `npm run dev:isolated` remains equivalent compatibility entrypoint. Direct `cargo tauri dev` is low-level escape hatch and is not concurrency-safe. Never stop or purge resources owned by another instance.

## Handoff

After implementation, invoke `$change-review` to inspect the diff, write semantic CR evidence, review sturdy-bit and ADR/FDR impact, run checks, and only then use `accept`. Acceptance is a command-enforced gate, not proof that the explanation is meaningful.

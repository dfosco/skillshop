---
name: workleaf
description: Creates and manages a short-lived child worktree for small atomic changes that will be squash-merged into a parent branch.
metadata:
  author: Daniel Fosco
  version: "2026.8.30"
---

# Workleaf Skill

> Triggered by: "create workleaf", "new workleaf", "spawn workleaf", "merge workleaf", "delete workleaf", "workleaf"

## What This Does

A workleaf is a short-lived Git worktree and branch owned by a parent branch. It is useful for an isolated change that should return as one squash commit. "Workleaf" is a workflow term, not a requirement for a particular product CLI.

## Discover Repository Support

First inspect repository instructions, package scripts, and available commands for an existing workleaf implementation. If one exists, use its documented interface and lifecycle rules. Never assume a binary name, package runner, directory layout, port registry, or development server.

If the repository has no native implementation, use the portable workflow below. Explain that server management and port allocation are not included unless the repository already provides them.

## Portable Create Workflow

1. Resolve the main repository and current branch with `git worktree list --porcelain` and `git branch --show-current`.
2. Refuse creation when the current branch is already a workleaf branch.
3. Require a clean parent worktree so the child starts from an unambiguous commit.
4. Choose a repository-approved worktree parent directory, or default to a visible `workleafs/<parent>/` directory beside the main worktree.
5. Create a branch named `<parent>--workleaf--<slug>` from the parent's current `HEAD`:

```bash
git worktree add -b '<parent>--workleaf--<slug>' '<path>' '<parent-head>'
```

6. Run setup or a development server only when requested, using commands discovered from repository documentation and lockfiles.

Do not nest a workleaf inside another workleaf. Do not claim that a server or port has been registered unless the repository provides that mechanism.

## Portable Merge Workflow

1. Require the workleaf to be clean and its changes committed.
2. Require the parent worktree to be present, on the expected parent branch, and clean.
3. Record the parent and workleaf commit IDs.
4. Check for conflicts without modifying the parent. Prefer `git merge-tree --write-tree '<parent-head>' '<workleaf-head>'` when supported. If a safe preflight is unavailable, tell the user before attempting the merge.
5. In the parent worktree, squash and commit:

```bash
git merge --squash '<workleaf-branch>'
git commit -m '<approved-message>'
```

6. Run relevant validation in the parent.
7. Only after a successful commit and validation, remove the worktree and delete the local child branch:

```bash
git worktree remove '<path>'
git branch -d '<workleaf-branch>'
```

If any step fails, preserve both branches and report their paths and commit IDs. Never force cleanup after a failed merge or validation.

## Delete Without Merging

Show the workleaf path, branch, commits not contained in the parent, and uncommitted changes. Require explicit confirmation before removal. Do not use forced worktree removal or forced branch deletion unless the user explicitly approves discarding the reported work.

## List

Use `git worktree list --porcelain` and identify workleaf branches by the repository's native metadata or the `<parent>--workleaf--<slug>` fallback convention. Do not infer server status without an actual process registry.

## Rules

- Workleaves are local-only unless the user explicitly asks to push one.
- The parent branch and starting commit must be recorded at creation time or reported clearly when inferred later.
- Parent and child worktrees must be clean before merging.
- Use a user-approved squash commit message; do not assume every change is a feature.
- Never delete the workleaf until the squash commit and validation succeed.
- Prefer a repository-native implementation when one exists, but follow its checked-in documentation rather than product-specific examples from another repository.

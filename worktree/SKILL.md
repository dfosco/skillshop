---
name: worktree
description: Creates an isolated Git worktree for a new or existing branch. Use when asked to create a worktree, new worktree, or worktree for a branch.
metadata:
  author: Daniel Fosco
  version: "2026.8.30"
---

# Worktree Skill

> Triggered by: "create worktree", "new worktree", "worktree for", "worktree"

## What This Does

Creates a Git worktree for a branch without assuming a repository-specific directory, package manager, install command, or development server.

## How to Execute

### 1. Inspect the repository

Resolve the main worktree root and inspect existing worktrees before choosing a path:

```bash
git rev-parse --path-format=absolute --git-common-dir
git worktree list --porcelain
git branch --all --list
```

Read repository guidance such as `AGENTS.md`, `CONTRIBUTING.md`, and documented development commands. Use a documented worktree parent directory when one exists. Otherwise default to a visible `worktrees/` directory beside the main worktree.

Do not assume `.worktrees/`, `worktrees/`, or any other convention without checking first. Ensure the selected location is ignored by Git before installing dependencies or generating files inside it.

### 2. Resolve the branch

Use the branch name from the request. If none was provided, derive a short kebab-case name and confirm it with the user.

- Existing local branch: attach the worktree to that branch.
- Existing remote-only branch: create a local tracking branch.
- New branch: create it from the user's requested base, or from the current `HEAD` when no base was specified.
- Branch already checked out in another worktree: report that location instead of forcing another checkout.

### 3. Create the worktree

Use the command matching the resolved branch state:

```bash
git worktree add '<path>' '<existing-branch>'
git worktree add --track -b '<branch>' '<path>' '<remote>/<branch>'
git worktree add -b '<new-branch>' '<path>' '<base-ref>'
```

Quote paths and branch names. Never use `--force` unless the user explicitly requests it after seeing the risk.

### 4. Bootstrap only when justified

Inspect lockfiles and repository documentation to identify the package manager and setup command. Run dependency installation only when the user requested a ready-to-develop worktree or the repository explicitly requires it. Do not blindly run `npm install`.

Start a development server only when requested. Use the repository's documented command, keep it detached when appropriate, and report its URL or log location. Do not assume Vite or a particular script name.

### 5. Report the result

Report the absolute worktree path, checked-out branch, base ref for a new branch, and any bootstrap or server command that ran. Run subsequent work with that worktree as the working directory; a subprocess cannot permanently change the user's shell directory.

## Rules

- Never nest the new worktree inside the current worktree unless the repository explicitly documents that layout.
- Never overwrite an existing directory or reuse a path owned by another worktree.
- If the target worktree already exists, report it and ask before performing additional setup there.
- Preserve uncommitted changes in every existing worktree.
- Prefer repository-native scripts and conventions over the examples in this skill.

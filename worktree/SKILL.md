---
name: worktree
description: Creates a git worktree in worktrees/<branch-name> and switches into it. Use when asked to create a worktree, new worktree, or worktree for a branch.
metadata:
  author: Daniel Fosco
  version: "2026.8.25"
---

# Worktree Skill

> Triggered by: "create worktree", "new worktree", "worktree for", "worktree"

## What This Does

Creates a git worktree for a given branch name inside `worktrees/` and switches into it.

> **⚠️ CRITICAL: The folder is `worktrees/` — NO DOT PREFIX.**
> 
> Do NOT use `.worktrees/`. The folder is gitignored but does NOT have a dot prefix.
> This is intentional — it makes the folder visible in file explorers and IDEs.
> 
> ❌ Wrong: `.worktrees/my-branch`  
> ✅ Correct: `worktrees/my-branch`

---

## How to Execute

When the user asks for a worktree named `<branch-name>`:

1. **Create the worktree** at `.worktrees/<branch-name>` if it doesn't exist — creates the branch **from the current branch** if needed, or checks out an existing local/remote branch
3. **Install dependencies** (`npm install`) in the new worktree
4. **Start the dev server** with `npm run dev:vite` in the new worktree
5. **Print the URL** so the user can open it in a browser

\
- If the user is not at the repository root, the skill should first resolve the repository root and then create the worktree there.
- The branch name comes from the user's request (e.g., "create worktree comments-redo" → branch is `comments-redo`).
- If the worktree already exists, inform the user and ask for confirmation to switch into it instead of creating a new one.

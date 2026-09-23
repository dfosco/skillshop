# Changeset Skill

> Triggered by: "create changeset", "add changeset", "version with changesets", "publish with changesets"

## What This Does

Uses the target repository's checked-in Changesets configuration to create release metadata, version packages, and, only when explicitly requested, publish them. It does not assume npm, a fixed package group, a tag format, a branch, or a CI workflow.

## Before Acting

Confirm that the repository uses `@changesets/cli` by inspecting `.changeset/config.json`, package manifests, lockfiles, scripts, and release documentation. Determine:

- the package manager and command used to invoke Changesets;
- workspace package names and which packages the change affects;
- `fixed`, `linked`, `ignore`, `privatePackages`, `access`, and changelog settings;
- repository scripts for versioning, tagging, validation, and publishing;
- whether publishing is local, tag-driven, or handled by a version PR or CI workflow.

If Changesets is not configured, do not install or initialize it unless the user asks.

## Create A Changeset

Use the repository's Changesets command or create `.changeset/<descriptive-id>.md` directly:

```markdown
---
"<affected-package>": <patch|minor|major>
---

<user-facing summary>
```

List every directly affected package unless `.changeset/config.json` explicitly groups them. Base bump types on compatibility impact, not only commit prefixes:

- `patch`: compatible fixes or small behavior corrections;
- `minor`: compatible features or API additions;
- `major`: breaking API or behavior changes.

Review the file before proceeding. A request to create a changeset does not imply permission to version, commit, tag, push, or publish.

## Version Packages

Only version when requested. Use the repository's documented version script; otherwise invoke `changeset version` through the detected package manager. Then inspect the complete diff and verify:

- expected changesets were consumed;
- only intended package versions changed;
- fixed and linked groups behaved as configured;
- manifests and lockfiles agree;
- generated changelogs contain accurate summaries;
- repository-specific synchronization scripts completed.

Run the repository's required validation. Do not assume versioning creates a commit or Git tag.

## Commit And Tag

Commit only when requested or when the repository's documented release workflow requires it. Stage only generated release files and other intended changes.

Create tags only if the repository process calls for local tag creation. Prefer its script; otherwise inspect existing tags before invoking `changeset tag`. Never assume tags use `vX.Y.Z` or that all packages share one tag.

## Push And Publish

Push or publish only with explicit approval. Follow the discovered release mechanism rather than offering a generic local login as the default:

- For a version-PR workflow, push the expected changeset or version branch and report the resulting PR or workflow.
- For tag-triggered CI, verify and push the exact expected tag separately when necessary.
- For documented local publishing, invoke `changeset publish` through the configured package manager and authentication method.

After publication, verify each public package against its configured registry. For npm, for example:

```bash
npm view '<package-name>' version
```

## Rules

- Never treat "create changeset" as "publish release."
- Never assume npm, `main`, GitHub Actions, a workflow filename, or a credential name.
- Never assume packages use fixed versioning; read `.changeset/config.json`.
- Never use `git add .` when unrelated worktree changes exist.
- Before resuming a failed release, inspect existing commits, tags, registry versions, and CI runs so completed steps are not repeated.

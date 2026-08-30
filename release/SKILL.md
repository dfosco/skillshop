---
name: release
description: Creates a versioned release using the current repository's native versioning, tagging, validation, and publishing workflow.
metadata:
  author: Daniel Fosco
  version: "2026.8.30"
---

# Release Skill

> Triggered by: "release", "cut a release", "publish a release", "release a new version", "ship a release", "do a release"
>
> This skill is always invoked manually. Other skills must not trigger a release automatically.

## What This Does

Orchestrates a release from repository evidence. It does not assume npm, Changesets, fixed package versions, a tag prefix, a workflow filename, or a publishing provider.

## How to Execute

### 1. Establish the release contract

Read repository instructions and release-related files before changing anything:

- `AGENTS.md`, `CONTRIBUTING.md`, release documentation, and package manifests;
- versioning configuration such as `.changeset/config.json`, release-please, semantic-release, Cargo, Go, Python, or other ecosystem files;
- package-manager lockfiles and release scripts;
- CI workflows that publish artifacts or create hosted releases;
- existing changelogs and recent release commits.

Inspect current state:

```bash
git status --short
git branch --show-current
git remote -v
git tag --list --sort=-version:refname
```

Do not release from a dirty tree unless the documented workflow intentionally consumes those exact changes and the user confirms them. Do not assume releases happen from `main` or from a feature branch; enforce the repository's policy.

### 2. Determine scope and previous release

Identify the package or release unit, its tag family, and the latest reachable release tag. In a monorepo, determine whether packages are independently versioned, linked, or fixed from configuration rather than package counts or naming.

Use the relevant tag as the start of the release range and verify it:

```bash
git rev-parse --verify '<last-tag>^{commit}'
git --no-pager log '<last-tag>'..HEAD --oneline --no-merges
```

Handle a first release explicitly when no prior tag exists.

### 3. Propose the release

Derive a suggested semantic bump from actual compatibility impact:

- `major`: breaking public behavior or API;
- `minor`: backward-compatible user-facing functionality;
- `patch`: backward-compatible fixes;
- use the repository's scheme when it is not semantic versioning.

Ask the user to confirm the release unit, target version or bump, channel, and generated summary. Show excluded commits and any ambiguity. Do not treat conventional-commit prefixes as proof of compatibility.

### 4. Run the native versioning workflow

Prefer documented repository scripts. If the repository uses Changesets:

1. Create a changeset listing every affected package required by `.changeset/config.json`.
2. Enter prerelease mode only for a requested prerelease channel.
3. Run the repository's version command, or the package-manager equivalent of `changeset version` when no wrapper exists.
4. Read generated manifests and changelogs to obtain the resulting versions.

For other release systems, use their checked-in configuration and documented commands. Never substitute a familiar tool merely because the repository lacks one.

### 5. Review and validate

Inspect the complete release diff. Confirm that versions, lockfiles, changelogs, generated artifacts, and package relationships changed as intended. Run the repository's required release checks, tests, and builds.

Stop on unexpected package bumps, missing changelog entries, test failures, or generated files unrelated to the release. Do not discard pre-existing changes.

### 6. Confirm irreversible actions

Before committing, tagging, pushing, publishing, or dispatching CI, show the exact planned commands and ask for confirmation unless the user's request already explicitly authorized those actions.

Use the repository's release commit convention. Create tags with its established command or tag format. Verify every tag points at the intended commit before pushing.

Push a branch and tags separately when CI depends on tag events. Trigger a workflow manually only when repository documentation requires it; discover the workflow name and inputs rather than guessing them.

### 7. Verify publication

Verify each expected artifact through the relevant registry, CI system, and hosted release provider. Compare the published version and release notes with the local release commit. Report pending CI as pending, not successful.

If generated changelog text contains inappropriate boilerplate or contributor attribution, preserve the repository's policy and correct the source configuration where practical rather than hard-coding an author's identity.

### 8. Report

Report:

- release unit and version;
- release commit and tags;
- validations run and their outcomes;
- pushed refs and triggered workflows;
- publication URLs or pending jobs;
- any manual follow-up.

## Failure Recovery

Inspect state before retrying. A failed release may already have a version commit, local tag, remote tag, registry artifact, or running workflow. Resume with repository-provided recovery scripts when available. Never recreate, move, or delete a published tag without explicit user approval and a documented recovery plan.

## Rules

1. Never invoke this skill without an explicit release request.
2. Never infer package scope, fixed versioning, tag format, changelog paths, or CI workflow names from this skill.
3. Get confirmation for release scope and version before versioning.
4. Get confirmation before irreversible remote actions unless already explicitly authorized.
5. Treat generated release notes as artifacts to review, not unquestioned source material.
6. Never report success until the expected remote artifacts are verified.

## Relationship to Other Skills

| Skill | Relationship |
|-------|-------------|
| `changeset` | Handles low-level Changesets operations when that tool is configured. |
| `changelog` | Produces or curates release notes using repository conventions. |
| `ship` | Delivers code for review; it must not trigger a release automatically. |
| `worktree` | Provides isolation when the repository's release policy requires it. |

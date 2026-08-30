---
name: changelog
description: Generates changelog entries from commits or release tags while preserving the repository's existing format and conventions.
metadata:
  author: Daniel Fosco
  version: "2026.8.30"
---

# Changelog Skill

> Triggered by: "generate changelog", "create changelog", "changelog since", "changelog between", "what changed since"

## What This Does

Builds a user-facing changelog entry from a Git range. It discovers tag, package, and changelog conventions from the current repository instead of assuming a product name or monorepo layout.

## How to Execute

### 1. Discover repository conventions

Inspect:

```bash
git tag --list --sort=-version:refname
git log -n 30 --format='%h%x09%s'
```

Also read existing changelog files, package manifests, release documentation, and release configuration. Determine:

- whether tags use `v1.2.3`, `package@1.2.3`, or another format;
- whether the repository has one changelog or per-package changelogs;
- whether releases are fixed, linked, or independently versioned;
- the existing heading, category, link, and entry style.

Do not invent a tag pattern. If a bare version maps to multiple packages or tag families, ask which release the user means.

### 2. Resolve the range

- "since `<version-or-tag>`": resolve the start tag and use `HEAD` as the end.
- "between `<start>` and `<end>`": resolve both endpoints.
- "since last release": select the latest reachable release tag matching the relevant package or release line.

Verify both endpoints with `git rev-parse --verify`. For monorepos, filter to the relevant package paths when releases are independent.

### 3. Collect evidence

```bash
git --no-pager log '<start>'..'<end>' --format='%h|%s' --no-merges
git --no-pager diff --stat '<start>'..'<end>'
```

Read important diffs when commit messages are vague. If a GitHub release exists, use it as supporting evidence, not as a substitute for verifying the Git range.

### 4. Categorize changes

Follow the repository's existing categories. If no convention exists, use this order:

| Category | Typical commits |
|----------|-----------------|
| **Breaking Changes** | breaking API or behavior changes |
| **Features** | `feat:` and new user-visible behavior |
| **Bug Fixes** | `fix:` and corrected behavior |
| **Performance** | `perf:` and measurable efficiency work |
| **Documentation** | user-facing documentation changes |
| **Maintenance** | relevant refactors, dependencies, build, and CI changes |

Skip merge commits, release-only version bumps, planning artifacts, and internal churn with no release value. Do not categorize solely by keywords when the diff contradicts the commit message.

### 5. Write the entry

Summarize outcomes rather than implementation activity. Preserve the existing changelog's voice and formatting. When no established format exists, use:

```markdown
## <version-or-unreleased-heading>

<One short paragraph describing the release's main user-visible themes.>

### Features

- **Scope**: Description (`short-sha`)

### Bug Fixes

- Description (`short-sha`)
```

Group related commits into one entry and include multiple SHAs where useful. Call out migrations, deprecations, and breaking changes explicitly.

### 6. Insert or return

If the user requested a file update, insert the entry in the correct changelog file and version order without changing the document title or unrelated entries. Otherwise return the generated Markdown without modifying files.

## Rules

- Never assume the changelog is at the repository root.
- Never assume a package name, tag prefix, top-level heading, or release URL.
- Preserve manually curated release notes unless the user explicitly asks to replace them.
- State the exact Git range used and disclose excluded commits or path filters.
- Do not claim a version is released merely because a matching changelog heading exists.

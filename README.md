# skillz

`skillz` is a local registry and CLI for installing reusable agent skills into a project. It tracks the skills it manages in `.skillz-lock` without adopting or overwriting unrelated skill directories.

Project skill installations are dependencies, not repository source. The CLI adds `.skillz-lock` and only the managed skill directories to a marked block in the repository's local Git `info/exclude`; it does not modify the project's tracked `.gitignore` or hide unrelated skills.

## Requirements

- Node.js 18 or later
- A Git repository for project-local installs

## Install

Install the CLI directly from this repository:

```bash
npm install --global github:dfosco/skillz
```

For development, clone the repository and link the executable:

```bash
npm install
npm link
```

Configure installation destinations the first time you use skillz:

```bash
skillz init
```

The prompt accepts multiple agents. The selection is stored in `~/.skillz/config.json` and can be changed later with `skillz config agents`.

| Agent | Project path | System path |
|---|---|---|
| Copilot | `.github/skills` | `~/.copilot/skills` |
| Claude | `.claude/skills` | `~/.claude/skills` |
| Codex | `.agents/skills` | `~/.agents/skills` |
| OpenCode | `.agents/skills` | `~/.agents/skills` |
| Others | `.agents/skills` | `~/.agents/skills` |

Agents that share a path produce one installed copy in that destination.

## Usage

List the bundled skills and their versions:

```bash
skillz list
```

Install a skill into the current project:

```bash
skillz one-shot
skillz install one-shot
skillz one-shot@2026.8.21
```

The CLI installs into every distinct project path selected by `skillz init`. Each local install also adds the `skillz` guidance skill, refreshes every skill already listed in `.skillz-lock`, and writes exact versions, authors, and install paths back to the lockfile. Changing the agent setting moves managed local copies to the newly configured paths on the next install or update. Existing installations made before initialization retain the previous directory-detection behavior until a configuration is saved.

Every project-local install is registered by absolute path in `~/.skillz/repositories.json`. This central registry drives cross-repository updates; exact installation details remain in each project's `.skillz-lock`.

Update every managed skill, or one named skill, from the bundled registry:

```bash
skillz update
skillz update one-shot
```

Updates replace managed skill directories. Make changes in this registry rather than editing installed copies. Directories absent from `.skillz-lock` are left alone.

Update every registered repository:

```bash
skillz update --push
```

A push update continues through the central registry, updates each repository from its lockfile, and removes registry entries whose lockfile no longer exists. Explicitly global skills in the configured system paths are separate and are not currently tracked for updates.

## Migrate existing installations

Discover existing `.skillz-lock` repositories, register them centrally, and apply their local Git exclusions:

```bash
skillz migrate
skillz migrate ~/workspace ~/src
```

With no roots, migration scans the home directory. Explicit roots constrain discovery while still reconciling repositories already in the central registry. Migration removes `.skillz-lock` and lock-managed skill paths from each Git index with `git rm --cached`; files remain in the working tree. For dependencies that were already committed, this intentionally leaves staged deletions to commit in each affected repository.

Uninstall one managed skill:

```bash
skillz uninstall one-shot
skillz remove one-shot
skillz rm one-shot
```

Local uninstall only removes a directory listed in `.skillz-lock`, then removes that entry from the lockfile. Untracked directories are left alone, and later updates do not restore the uninstalled skill.

To install a skill globally without creating a project lockfile:

```bash
skillz one-shot --global
```

Global skills are written to every distinct system path selected by `skillz init` and are not tracked or updated by project or cross-repository updates.
Remove one explicitly with `skillz uninstall one-shot --global`. Because global copies are untracked, change the configured agents only after removing any global skills that should not remain in the old paths.

## Agent instructions

Install this package's bundled agent guidance into a managed block in an existing repository-root `AGENTS.md`:

```bash
skillz agents
```

Or into the supported global instruction files, optionally selecting a target:

```bash
skillz agents --global
skillz agents --global --codex
skillz agents --global --copilot
```

Global targets are `~/.agents/AGENTS.md` (Codex) and `~/.copilot/copilot-instructions.md` (Copilot). A missing repository-root `AGENTS.md` is never created.

### Bundled fragments

`agents-content/AGENTS.md` is the base template. Installation composes it with every `*.block.md` file directly inside `agents-content/`:

- `{{ fragments["name.block.md"] }}` (double or single quotes) renders that fragment at the reference.
- `{{ blocks }}` renders every fragment that is not referenced by name, in filename order.
- References are collected across the whole base before rendering, so a named fragment is excluded from `{{ blocks }}` even when its reference appears after the aggregate.
- Sort fragments by filename. Prefixes such as `000_first.block.md` and `010_later.block.md` control the order; plain `10_` sorts before `2_`, so zero-pad numeric prefixes.
- Fragment contents are inserted literally; unknown `{{ ... }}` expressions and missing fragments fail installation before any file changes.

### Refresh and migration

Installed guidance sits between `<!-- skillz agents: begin vX.Y.Z -->` and `<!-- skillz agents: end -->`. Rerunning `skillz agents` replaces that block when the composed content or the package version changed and preserves all surrounding content; nothing is written when everything is already current.

Installations made by skillz 0.3.x (flat guidance plus `<!-- skillz agents: AGENTS.md@<version> -->`) are migrated to the managed block automatically, and repeated legacy copies are consolidated. Edited or unrecognized legacy guidance is left in place and the command exits with a diagnostic naming the marker line.

Destination instruction files are installation targets only: skillz does not interpret fragment references inside them. Using your own `AGENTS.md` as a fragment template is future work.

## Version behavior

The registry contains one current version of each skill. An exact version is a compatibility check, not a request for a historical release: installation fails when the requested version does not match the bundled version.

## Development

Run the test suite:

```bash
npm test
```

Every registry directory under `skills-content/` must contain a `SKILL.md` with `metadata.author` and `metadata.version` in its YAML front matter. The complete `skills-content/` directory is published through the `files` array in `package.json`.

# skillshop

`skillshop` is a registry and CLI for installing reusable agent skills into a project. Registry skills may live locally in `skills-content/` or be imported as package-backed skill descriptors, similar to importing components from a library. It tracks the skills it manages in `.skillshop-lock` without adopting or overwriting unrelated skill directories.

The registry is hand-maintained. `metadata.author` records the original author, not an installer or ownership boundary. Canonical external skills are composed in `skills-content/imports.js`; Skillshop currently imports `clips` and `loopz` from `@dfosco/clips/skills` instead of duplicating their `SKILL.md` source. You can adapt the registry and installed copies to your needs. Explicit installs and updates replace installed copies, including local edits.

Other skill installers can use the same directories. skillshop does not inspect their lockfiles or manage their updates. Name collisions are yours to resolve: local installs refuse an existing unlisted destination, while explicit global installs replace the same name in the configured paths.

Project skill installations are dependencies, not repository source. The CLI adds `.skillshop-lock` and only the managed skill directories to a marked block in the repository's local Git `info/exclude`; it does not modify the project's tracked `.gitignore` or hide unrelated skills.

## Requirements

- Node.js 18 or later
- A Git repository for project-local installs

## Install

Install the CLI directly from this repository:

```bash
npm install --global github:dfosco/skillshop
```

For development, clone the repository and link the executable:

```bash
npm install
npm link
```

Configure installation destinations the first time you use skillshop:

```bash
skillshop init
```

The prompt accepts multiple agents. The selection is stored in `~/.skillshop/config.json` and can be changed later with `skillshop config agents`.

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
skillshop list
```

Install a skill into the current project:

```bash
skillshop one-shot
skillshop install one-shot
skillshop one-shot@2026.8.21
```

The CLI installs into every distinct project path selected by `skillshop init`. Each local install also adds the `skillshop` guidance skill, refreshes every skill already listed in `.skillshop-lock`, and writes exact versions, authors, and install paths back to the lockfile. Changing the agent setting moves managed local copies to the newly configured paths on the next install or update. Existing installations made before initialization retain the previous directory-detection behavior until a configuration is saved.

Every project-local install is registered by absolute path in `~/.skillshop/repositories.json`. This central registry drives cross-repository updates; exact installation details remain in each project's `.skillshop-lock`.

Every command, including help and version queries, reconciles skillshop bookkeeping for the current project. It normalizes the lockfile, drops missing installation paths, repairs registration and Git exclusions, and removes registrations whose lockfile no longer exists. It repairs the frontmatter of tracked installed skills while preserving their bodies and extra fields. Names match their installation directories; author and version come from the installation record, with installed or bundled metadata as a fallback when the record is incomplete. Missing descriptions come from the bundled skill. Healthy files are left untouched. Invalid lockfiles, unsafe paths, and unsupported frontmatter produce an error rather than being silently discarded. Git index cleanup remains an explicit `skillshop migrate` operation.

Update every managed skill, or one named skill, from the bundled registry:

```bash
skillshop update
skillshop update one-shot
```

Updates replace managed skill directories. Keep edits in this registry if they should survive an update. Directories absent from `.skillshop-lock` are left alone.

Update every registered repository:

```bash
skillshop update --push
```

A push update continues through the central registry, updates each repository from its lockfile, and removes registry entries whose lockfile no longer exists. Explicitly global skills in the configured system paths are separate and are not currently tracked for updates.

## Migrate existing installations

Discover existing `.skillshop-lock` repositories, register them centrally, and apply their local Git exclusions:

```bash
skillshop migrate
skillshop migrate ~/workspace ~/src
```

With no roots, migration scans the home directory. Explicit roots constrain discovery while still reconciling repositories already in the central registry. Migration removes `.skillshop-lock` and lock-managed skill paths from each Git index with `git rm --cached`; files remain in the working tree. For dependencies that were already committed, this intentionally leaves staged deletions to commit in each affected repository.

Uninstall one managed skill:

```bash
skillshop uninstall one-shot
skillshop remove one-shot
skillshop rm one-shot
```

Local uninstall only removes a directory listed in `.skillshop-lock`, then removes that entry from the lockfile. Untracked directories are left alone, and later updates do not restore the uninstalled skill.

To install a skill globally without creating a project lockfile:

```bash
skillshop one-shot --global
```

Global skills are written to every distinct system path selected by `skillshop init`. skillshop records these installs in `~/.skillshop/global-skills.json` for frontmatter repair and missing-path cleanup on every command, even outside Git. They are not updated by project or cross-repository updates. Older global installs are recorded when you explicitly reinstall them; unrelated global skills are never adopted by directory scanning.
Remove one explicitly with `skillshop uninstall one-shot --global`. Global copies are not migrated when the configured agents change, so remove any unwanted copies in the old paths before reconfiguration. Explicit global removal addresses the configured paths by name.

## Agent instructions

Run from any directory inside a repository, or any directory beneath an `AGENTS.md`:

```bash
skillshop agents
```

The command finds the nearest `AGENTS.md` in the current directory or its ancestors. It refreshes the bundled guidance and processes every `*.block.md` file directly beside that `AGENTS.md`, in filename order. Local fragments are placed in a separate `<!-- skillshop fragments: begin -->` / `<!-- skillshop fragments: end -->` block. Edit the fragment files, then rerun the command. Text outside the managed blocks is preserved. A missing `AGENTS.md` is not created.

For global instructions, use only `--global`:

```bash
skillshop agents --global
```

This updates `~/.codex/AGENTS.md`, `~/.agents/AGENTS.md`, and `~/.copilot/copilot-instructions.md`. It can run outside a Git repository. Sibling `*.block.md` files beside each global target are processed the same way as local fragments.

The package's own bundled guidance is composed from `agents-content/AGENTS.md` and its sibling `*.block.md` files. The base accepts `{{ fragments["name.block.md"] }}` for a named block and `{{ blocks }}` for all unreferenced blocks. Unknown references and missing files fail before any target is changed.

Existing `<!-- skillz agents: ... -->` blocks are recognized and replaced with skillshop markers. Legacy flat guidance from skillz 0.3.x is migrated when its content matches the historical release.

## Rename compatibility

`skillshop` is the default command and package name. `skillz` remains a CLI alias. New projects use `.skillshop-lock` and new installations use `~/.skillshop`. Existing `.skillz-lock` files are read and rewritten to the new lockfile name. When `~/.skillshop` does not exist, the CLI continues using existing `~/.skillz` state. `SKILLSHOP_HOME` selects a state directory; `SKILLZ_HOME` remains an environment variable alias. The old `skillz` guidance skill remains available for existing locks, while new project installs add `skillshop`.

## Imported skill libraries

Skill libraries can export descriptors instead of asking Skillshop to vendor their Markdown.

For example, Clips exposes:

```js
import { clipsSkill, loopzSkill } from '@dfosco/clips/skills';
```

Each descriptor points at the canonical packaged skill directory. `skills-content/imports.js`
is the composition root that imports those library components; the generic
`src/skill-registry.js` combines them with the local `skills-content/` registry. Installation, metadata repair, global installs,
and project updates then use the same source abstraction regardless of where the
skill originated.

An imported and local skill may not use the same name; duplicate definitions
fail instead of silently choosing one. This keeps the package import analogous to
a component import: the library owns the implementation, and Skillshop owns how
that component is installed.

## Version behavior

The registry contains one current version of each skill. An exact version is a compatibility check, not a request for a historical release: installation fails when the requested version does not match the bundled version.

## Development

Run the test suite:

```bash
npm test
```

Every local registry directory under `skills-content/` must contain a `SKILL.md` with `metadata.author` and `metadata.version` in its YAML front matter. Imported skills expose the same directory contract through a package descriptor (`name`, `sourceDir`, and `manifestPath`) and are merged into the same registry at runtime. The complete local `skills-content/` directory and registry code are published through `package.json`.

---
name: skillz
description: Manage repository-local agent skills from the installed skillz registry. Use when a repository has a .skillz-lock or the user asks to install, uninstall, pin, list, or update local skills with skillz.
metadata:
  author: Daniel Fosco
  version: "2026.10.1"
---

# Skillz — Local Skill Registry

Use the `skillz` CLI to manage skills in this repository. The project-root `.skillz-lock` is the source of truth for which skill directories are managed by skillz; directories absent from the lock belong to the project or another installer.

This registry is hand-maintained. `metadata.author` is original-author attribution, not ownership. The user can adapt skills locally. skillz does not read other installers' state or update their skills; the user resolves name collisions.

Every invocation, including help, version, and failed commands, reconciles the current project's lockfile, registration, and Git exclusions. It removes missing installation paths and stale repository registrations. Tracked installed frontmatter is repaired without replacing bodies or extra fields: names match directory names, author/version use the installation record, and missing descriptions use the bundled skill. Incomplete records fall back to installed or bundled metadata. Valid files are not rewritten. Invalid lockfiles, unsafe paths, and unsupported frontmatter must be reported, not discarded. Do not silently untrack Git files; that remains an explicit migration operation.

## Configure agents

```bash
skillz init
skillz config agents
```

The first `skillz init` prompts for one or more agents and stores the system-wide selection in `~/.skillz/config.json`. `skillz config agents` replaces that selection. Copilot uses `.github/skills` locally and `~/.copilot/skills` globally; Claude uses `.claude/skills` in both scopes; Codex, OpenCode, and Others use `.agents/skills` in both scopes. Shared paths are deduplicated.

## Install a skill

Run commands from anywhere inside the repository:

```bash
skillz <name>
skillz install <name>
skillz i <name>
skillz add <name>
```

The CLI installs the full skill package into every configured project path, refreshes every skill already listed in `.skillz-lock`, and updates the lockfile. Changing the configured agents migrates managed local copies on the next install or update. Local installs are recorded in `~/.skillz/repositories.json`; `.skillz-lock` and its managed skill paths are added to the repository's Git `info/exclude`.

To require the exact version currently available from the local registry:

```bash
skillz <name> --version <version>
skillz <name>@<version>
skillz install <name> --version <version>
skillz <name> --global
```

`--global` (or `-g`) installs into every configured system skill path without a project lockfile. Installs are recorded in `~/.skillz/global-skills.json` so every command can repair their frontmatter and prune missing paths. Older installs are recorded on explicit reinstall; do not adopt other global skills. Global copies are not migrated when the agent setting changes, so remove unwanted global skills before reconfiguration. The local registry contains one current version per skill. `--version` (or `-v`) is an exact compatibility check; do not claim that an unavailable historical version can be resolved.

## Update managed skills

```bash
skillz update
skillz up
skillz update <name>
skillz up <name>
skillz update --push
skillz up --push
```

`update` with no name replaces every skill listed in the current repository's `.skillz-lock` and updates its locked metadata. A name updates only that managed skill. `--push` updates every centrally registered repository and cannot be combined with a skill name. Updates and installs replace local edits; keep edits in the registry if they should survive these operations. Global installs cannot be updated with this command; reinstall them by name with `--global`.

## Migrate existing repositories

```bash
skillz migrate
skillz migrate ~/workspace
skillz migrate ~/workspace ~/src
```

With no roots, migration scans the home directory. One or more roots constrain discovery. Migration discovers existing lockfiles, registers their repositories, reconciles Git `info/exclude`, and removes managed dependencies from the Git index without deleting their working-tree files. Already committed dependencies appear as staged deletions that must be committed.

## Uninstall a skill

```bash
skillz uninstall <name>
skillz remove <name>
skillz rm <name>
skillz uninstall <name> --global
```

Local uninstall removes every managed copy of the named directory only when it is listed in `.skillz-lock`, then removes its lock entry. It must leave unlisted directories alone. Later updates honor the remaining lock entries and do not restore an uninstalled skill. Use `--global` to explicitly remove the same name from the configured system paths and clear corresponding global records.

## Inspect the registry and CLI

```bash
skillz list
skillz ls
skillz --version
skillz -v
skillz --help
skillz -h
```

`list` prints every available skill with its exact version and author. `--version` prints the CLI package version when used alone; when paired with an install it requires that exact skill version. With no arguments, `skillz` prints help and the available skill names.

## Boundaries

- Do not manually add unrelated skills to `.skillz-lock`.
- Do not remove or overwrite unlisted skill directories.
- Installed copies can be edited, but installs and updates replace them. Preserve durable edits in the registry.
- Do not add lock-managed skill directories or `.skillz-lock` to Git; they are locally excluded dependencies.
- Global installation with `skillz <name> --global` writes to the configured system paths and records only skillz's own installs in `~/.skillz/global-skills.json`.
- Use `skillz list` to inspect available local-registry names, versions, and authors.

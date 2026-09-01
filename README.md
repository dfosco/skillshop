# skillz

`skillz` is a local registry and CLI for installing reusable agent skills into a project. It tracks the skills it manages in `.skillz-lock` without adopting or overwriting unrelated skill directories.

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

The CLI installs into the first existing agent directory in this order:

1. `.agents`
2. `.github`
3. `.codex`

If none exists, it creates `.agents` at the Git repository root. Each local install also adds the `skillz` guidance skill, refreshes every skill already listed in `.skillz-lock`, and writes exact versions, authors, and install paths back to the lockfile.

Update every managed skill, or one named skill, from the bundled registry:

```bash
skillz update
skillz update one-shot
```

Updates replace managed skill directories. Make changes in this registry rather than editing installed copies. Directories absent from `.skillz-lock` are left alone.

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

Global skills are written to `~/.agents/skills` and are not tracked or updated by `skillz update`.
Remove one explicitly with `skillz uninstall one-shot --global`.

## Version behavior

The registry contains one current version of each skill. An exact version is a compatibility check, not a request for a historical release: installation fails when the requested version does not match the bundled version.

## Development

Run the test suite:

```bash
npm test
```

Every registry directory must contain a `SKILL.md` with `metadata.author` and `metadata.version` in its YAML front matter. Add new publishable skill directories to the `files` array in `package.json`.

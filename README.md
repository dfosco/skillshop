# Skillshop

Skillshop installs and manages agent skills. Its CLI includes a bundled skill registry, with the same named install, update, and agent configuration commands as the earlier `skillz` CLI. It also lets project owners export skills from their own npm packages. A skill is a directory containing `SKILL.md` and any supporting files.

The command is `skillshop`; `sk` runs the same CLI. The previous `skillz` command is no longer an executable alias. Existing `.skillz-lock` and `~/.skillz` state remain readable.

## For users: manage skills

### Install and configure Skillshop

```bash
npm install --global skillshop
skillshop init
```

`init` asks which agents you use and saves their destinations in `~/.skillshop/config.json`. Change the selection later with `skillshop config agents`. Codex and OpenCode use `.agents/skills` inside projects and `~/.agents/skills` for user-level installs. Copilot and Claude use their own skill directories. Shared destinations get one copy.

### Install a named skill

List the skills bundled with Skillshop, then install one:

```bash
skillshop list
skillshop one-shot
# Equivalent: skillshop install one-shot
```

Run a project install inside a Git repository. Skillshop copies the skill into each configured project destination and records managed copies in `.skillshop-lock`. It also installs the `skillshop` guidance skill. The lockfile and managed skill directories go into the repository's local Git exclude file, leaving unrelated skill directories alone.

To install a named skill for your user account instead:

```bash
skillshop one-shot --global
# Equivalent: sk install one-shot --global
```

For Codex or OpenCode, this writes `~/.agents/skills/one-shot`. A global install replaces an existing skill directory with that name, including local edits and extra files. Global installs use `~/.skillshop/global-skills.json` for bookkeeping. Each CLI run reconciles recorded installations; it does not install the entire bundled registry.

### Update or remove skills

```bash
skillshop update
skillshop update one-shot
skillshop update --push
skillshop uninstall one-shot
skillshop uninstall one-shot --global
```

`update` replaces skills managed in the current project's lockfile. `update --push` updates registered projects. Neither command updates global copies; reinstall a global skill by name with `--global`. Project uninstall removes only a skill recorded in `.skillshop-lock`. Global uninstall removes the named skill from configured user directories.

An exact version such as `skillshop one-shot@2026.8.21` checks the currently bundled version. It does not fetch a historical release. Use `skillshop migrate` to discover older lockfiles and register their repositories.

### Manage agent instructions

```bash
skillshop agents
skillshop agents --global
```

The local command updates a managed block in the nearest existing `AGENTS.md`. The global command updates the supported user instruction files. Sibling `*.block.md` fragments are composed in filename order. Text outside Skillshop's managed blocks is preserved.

### Use skills from another package

A distributor can declare which exported skills a global npm install should place in your user skill directory:

```bash
npm install --global @example/skill-library
```

Those declared skills are copied during the package's install script. This package installer targets `~/.agents/skills` by default, independently of the agents selected with `skillshop init`. Updating the package replaces the same named user skills. If scripts are disabled, run `skillshop install-user /path/to/installed-package` manually.

To copy one exported skill into a project instead:

```bash
npm install @example/skill-library skillshop
npx skillshop import @example/skill-library:review
```

The `library:skill` argument names an installed package and one skill it exports. The command copies the skill to `.agents/skills/review` in the current project. Use `--to` for another destination or `--global` to copy it to `~/.agents/skills/review`. This is a snapshot. Reimport with `--force` to replace an existing project copy. `skillshop resolve @example/skill-library:review` reports its source location without copying it.

### Example: one user, two scopes

Suppose you use Codex and work in `~/work/sample-app`, which is already a Git repository. Select Codex when `skillshop init` prompts, then install one bundled skill for every project and another only for this app:

```bash
skillshop init
skillshop one-shot --global
cd ~/work/sample-app
skillshop changelog
```

The global command writes `~/.agents/skills/one-shot/SKILL.md`. The project command writes `.agents/skills/changelog/SKILL.md` and `.agents/skills/skillshop/SKILL.md` inside `sample-app`, then records both managed skills in `.skillshop-lock`. It does not copy `one-shot` into the project. Running `skillshop update` in `sample-app` refreshes the locked project skills; run `skillshop one-shot --global` again to replace the global copy.

Package imports are separate from this lockfile workflow. `import` copies a snapshot from another package; `skillshop update` does not refresh that snapshot. `export` names a skill for consumers of a package and does not install it anywhere.

## For project owners: distribute skills

### 1. Export the skills

In an npm package, put each skill in a directory with a `SKILL.md`. For example:

```text
my-library/
  package.json
  .agents/skills/review/SKILL.md
  .agents/skills/triage/SKILL.md
```

For example, `.agents/skills/review/SKILL.md` could contain:

```markdown
---
name: review
description: Review a proposed code change
---

# Review

Read the diff, identify concrete defects, and cite the affected files.
```

Keep any references or scripts needed by the skill beside its `SKILL.md`; Skillshop copies the whole directory.

Add Skillshop, initialize the export list, and name the skill you want to publish:

```bash
npm install skillshop
npx skillshop library init
npx skillshop export skill:review ./.agents/skills/review
npx skillshop export skill:triage ./.agents/skills/triage
```

This writes `skillshop.library.json`:

```json
{
  "schemaVersion": 1,
  "exports": {
    "skill:review": "./.agents/skills/review",
    "skill:triage": "./.agents/skills/triage"
  }
}
```

The `exports` map is an explicit allowlist. Skillshop does not scan your repository for other skills. `skillshop export` also builds the library; run `skillshop build` after editing the JSON by hand. The build generates `skillshop.manifest.mjs`, adds the package's `./skillshop` export, and includes declared local skill directories in `package.json#files` when that field exists. Commit the resulting package files with your source.

### 2. Declare user-level installation, if needed

To copy selected skills during a global npm install, add `skillshop.userInstall` and the generic lifecycle command to the distributor's `package.json`:

```json
{
  "name": "@example/skill-library",
  "version": "1.0.0",
  "dependencies": {
    "skillshop": "^2.1.0"
  },
  "files": [],
  "scripts": {
    "prepack": "skillshop build",
    "postinstall": "skillshop install-user . --if-global"
  },
  "skillshop": {
    "userInstall": ["skill:review"]
  }
}
```

Every `userInstall` entry must be unique and appear in `skillshop.library.json`. In this example, `skill:review` installs for the user on a global npm install. `skill:triage` remains available for explicit project imports. The runtime dependency makes the `skillshop` command available to npm's `postinstall` script. `--if-global` skips the user copy on a project-local install. npm's `--ignore-scripts` skips `postinstall` entirely.

An install replaces each declared destination directory. If a later release removes a name from `userInstall`, Skillshop does not delete a copy previously installed in a user's directory.

### 3. Check and pack the package

```bash
npx skillshop library list
npx skillshop validate
npx skillshop build
npm pack --dry-run
```

Check that the npm package contains `skillshop.manifest.mjs`, every exported `SKILL.md`, and any assets those skills need. The export list controls what Skillshop can resolve; it does not prevent your own broad `files` patterns from publishing other files. A real `npm pack` and global install from its tarball are useful checks before a release.

After checking the tarball, publish the package with `npm publish`. Use `npm publish --access public` for a public scoped package.

### Example: what happens after publication

With the two-skill package above published as `@example/skill-library`, a global install copies only the declared `skill:review` to the user's skill directory:

```bash
npm install --global @example/skill-library
# ~/.agents/skills/review/SKILL.md now comes from the package
```

An application that needs `skill:triage` can install the package locally and copy that exported skill into its own repository:

```bash
cd ~/work/sample-app
npm install @example/skill-library skillshop
npx skillshop import @example/skill-library:triage
```

After the distributor publishes an update, reinstalling the package globally replaces the user's `review` directory. The application's `triage` snapshot stays as it was until the application updates the package and imports again with `--force`. The two installation paths are independent.

### Re-export a skill from another library

A package can expose a selected upstream skill under its own name:

```bash
npm install @example/upstream
npx skillshop export skill:review --from @example/upstream --skill skill:review
```

The resulting export in `skillshop.library.json` is:

```json
{
  "skill:review": {
    "from": "@example/upstream",
    "skill": "skill:review"
  }
}
```

That object is one entry inside the manifest's `exports` map. The upstream package must be a runtime dependency or a non-optional peer dependency. Re-exporting is explicit; depending on another library does not expose all of its skills.

## CLI and JavaScript API

```text
skillshop init
skillshop config agents
skillshop list
skillshop <name> [--global]
skillshop install <name> [--global]
skillshop update [name]
skillshop update --push
skillshop uninstall <name> [--global]
skillshop agents [--global]
skillshop migrate [root ...]
skillshop library init
skillshop library list
skillshop export skill:<name> <directory>
skillshop export skill:<name> --from <package> [--skill skill:<source-name>]
skillshop unexport skill:<name>
skillshop validate
skillshop build
skillshop resolve <library>:<skill>
skillshop import <library>:<skill> [--global] [--to <directory>] [--force]
skillshop install-user [package-dir] [--if-global] [--to <skills-dir>]
```

`init` and `list` keep their bundled-registry meanings. `library init`, `library list`, `validate`, and `build` operate on the package library in the current directory. In a `library:skill` reference, `library` can be an installed package name or a local package directory. `import` defaults to `.agents/skills/<skill>`; `--global` replaces `~/.agents/skills/<skill>`. `unexport` changes the package's public skill list; it does not delete the source directory. Remove a skill from `userInstall` before unexporting it.

Applications can use the same operations without invoking the CLI:

```js
import { exportSkill, reexportSkill, buildSkillLibrary } from 'skillshop/export';
import { resolveSkill, importSkill } from 'skillshop/import';
import { installDeclaredUserSkills } from 'skillshop/user-install';
```

For example, an application can read an exported skill directly from an installed package, or copy it into a workspace it manages:

```js
import { readFile } from 'node:fs/promises';
import { resolveSkill, importSkill } from 'skillshop/import';

const reference = '@example/skill-library:triage';
const { manifestPath } = await resolveSkill({ reference });
const instructions = await readFile(manifestPath, 'utf8');
// Pass instructions to your agent runtime.

await importSkill({
  reference,
  overwrite: true,
});
```

`resolveSkill` leaves the skill inside the installed package. `importSkill` copies its complete directory, including files alongside `SKILL.md`. Set `overwrite: true` only when the application intends to replace an existing destination.

`importSkill({ overwrite: true })` replaces a destination. Its optional `merge: true` mode overlays packaged files and preserves unrelated destination files. User-level installation always uses replacement, even when called through `installDeclaredUserSkills`.

# Package library compatibility

This guide documents the existing npm package export/import APIs. It is retained for consumers of those published APIs. It is not required for personal folder libraries or GitHub skill sharing.

### Package API compatibility: export skills from npm packages

The npm export/import API remains supported for existing package-based libraries. It is not required for personal skill authoring.

#### 1. Export the skills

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

An install records package ownership in `.skillshop-lock` inside the destination skills directory. It replaces only copies already owned by the same package and rejects unmanaged or foreign-owned destinations. A later install removes copies owned by that package when their names are removed from `userInstall`; other owners remain untouched. Package names identify owners across versions and installation paths. Applications can explicitly remove an owned skill with `uninstallUserSkill` from `skillshop/user-install`.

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
skillshop agents init [--project <directory>]
skillshop agents [--project <directory>] [--check]
skillshop agents --global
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

`init` and `list` keep their bundled-registry meanings. `library init`, `library list`, `validate`, and `build` operate on the package library in the current directory. In a `library:skill` reference, `library` can be an installed package name or a local package directory. `import` defaults to `.agents/skills/<skill>`; `--global` targets `~/.agents/skills/<skill>` and replaces only a matching package-import-owned copy. `unexport` changes the package's public skill list; it does not delete the source directory. Remove a skill from `userInstall` before unexporting it.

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

`importSkill({ overwrite: true })` replaces a destination only when that copy is already owned by the same package-import source; it does not authorize taking ownership of unrelated content. Its optional `merge: true` mode overlays packaged files and preserves unrelated destination files. User-level installation always uses replacement of matching package-owned copies, even when called through `installDeclaredUserSkills`. Merge mode also requires matching ownership for existing targets.

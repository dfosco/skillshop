# Skillshop

Skillshop is infrastructure for **building and consuming skill libraries**. It is not a bundled personal skill catalog.

A skill is addressed by a portable component specifier:

```text
skill:review
skill:planning
skill:design-review
```

The library owns where its `SKILL.md` lives. Consumers only depend on the `skill:*` name.

## The model

A producer package keeps a source manifest:

```json
{
  "schemaVersion": 1,
  "exports": {
    "skill:review": "./.agents/skills/review",
    "skill:planning": "./.agents/skills/planning"
  }
}
```

`skillshop build` validates each directory and generates a package-facing `skillshop.manifest.mjs`. It also adds the standard `./skillshop` package export and, when `package.json#files` is present, ensures the exported skill directories are shipped.

This makes a skill library behave like a component package: producers export named components; applications resolve or materialize only the components they choose.

## Explicit export boundary

`skillshop.library.json` is the **only** skill export definition. The `exports` map is an allowlist, not a directory scan. In particular, `.agents/skills/` is just a possible source/install location: a repository can contain any number of valid `SKILL.md` files there without publishing any of them.

- `skillshop init` creates an empty `exports: {}` map; it does not discover or publish skills.
- `skillshop build` requires that source manifest and generates entries only for explicitly named local exports and re-exports. Missing manifests fail validation; empty manifests publish zero skills.
- `skillshop resolve` and `skillshop import` reject unlisted `skill:*` names, even when their files are present on disk.
- `skillshop export` and `skillshop unexport` explicitly change that public surface. Removing an export does not delete the repository's local skill files.
- Aggregators must also explicitly list every upstream skill they re-export; importing a dependency does not re-export its entire library.

Skillshop only adds **declared local skill directories** to its managed `package.json#files` entries. Its export allowlist governs the Skillshop API, not arbitrary physical file access: if your own package `files` patterns include other private skills, npm may still publish those files. Keep such paths out of broad package globs if they must not ship.

A library can also re-export another library's skill without copying its source:

```json
{
  "schemaVersion": 1,
  "exports": {
    "skill:review": {
      "from": "@example/skill-library",
      "skill": "skill:review"
    }
  }
}
```

The upstream package must be a runtime dependency or a non-optional peer dependency so the generated manifest can safely load its standard `<package>/skillshop` export.

## CLI

Packages can declare user-level components in `package.json` and use one
Skillshop lifecycle command to install them during a global npm install:

```json
{
  "skillshop": { "userInstall": ["skill:review"] },
  "scripts": { "postinstall": "skillshop install-user . --if-global" }
}
```

`userInstall` accepts only skills exported by that package. The command copies
them to `~/.agents/skills/<name>`; `--if-global` skips local npm installs. Run
`skillshop install-user .` directly to install declared skills from a checkout.
`--to <skills-dir>` selects another destination. Each installation replaces the
entire skill directory, including local edits and files that are no longer in
the package. npm's `--ignore-scripts` bypasses the lifecycle command; run it
directly in that case.

Initialize a library:

```bash
skillshop init
```

Export skills:

```bash
skillshop export skill:review ./.agents/skills/review
skillshop export skill:planning ./.agents/skills/planning
skillshop export skill:review --from @example/skill-library
skillshop list
skillshop validate
skillshop build
```

Consume a skill from an installed package or a local package directory:

```bash
skillshop resolve @example/skill-library skill:review
skillshop import @example/skill-library skill:review --to .agents/skills/review
```

`--force` replaces an existing import target. Without `--force`, the CLI does not overwrite an existing skill directory.

**Imports are snapshots:** `importSkill` copies the complete skill directory to the destination. Imported files do not depend on the source package afterward and are never changed or deleted by a later `unexport`. To apply an updated source, the consumer must import it again explicitly.

For applications that update only files owned by a skill while preserving local additions, the SDK also supports `merge: true`:

```js
const result = await importSkill({
  library: '/path/to/a/skill-library',
  specifier: 'skill:review',
  targetDir: '.agents/skills/review',
  merge: true,
});
// result.installed and result.updated indicate newly copied or changed files.
```

The merge mode overlays source files and leaves unrelated destination files untouched. It is opt-in; the normal import still refuses an existing destination unless `overwrite: true` is set.

## SDK

Skillshop exports the builder and consumer capabilities as normal application modules:

```js
import { exportSkill, reexportSkill, buildSkillLibrary } from 'skillshop/export';
import { resolveSkill, importSkill } from 'skillshop/import';
import { installDeclaredUserSkills } from 'skillshop/user-install';
```

Build a library programmatically:

```js
exportSkill({
  root: process.cwd(),
  specifier: 'skill:review',
  source: './.agents/skills/review',
});

reexportSkill({
  root: process.cwd(),
  specifier: 'skill:planning',
  from: '@example/skill-library',
});

buildSkillLibrary(process.cwd());
```

Install a package's declared user skills programmatically:

```js
await installDeclaredUserSkills({ library: '/path/to/a/skill-library' });
```

Resolve without copying when an application only needs the skill path:

```js
const review = await resolveSkill({
  library: '@example/skill-library',
  specifier: 'skill:review',
});

console.log(review.manifestPath);
```

Or materialize the complete skill component:

```js
await importSkill({
  library: '@example/skill-library',
  specifier: 'skill:planning',
  targetDir: '.agents/skills/planning',
});
```

## Package contract

Published libraries expose one standard package subpath:

```text
<package>/skillshop
```

Skillshop generates that manifest. Consumers therefore do not need package-specific JS exports such as `reviewSkill` or `planningSkill`.

The producer package, a personal library, and an application are separate concerns:

- **Skillshop** defines the protocol and tooling.
- **A producer package** can export `skill:review` and `skill:planning`.
- **An aggregator** can re-export selected `skill:*` components from other packages.
- **An application** can resolve or copy the components it chooses.

# Skillshop

Skillshop is infrastructure for **building and consuming skill libraries**. It is not a bundled personal skill catalog.

A skill is addressed by a portable component specifier:

```text
skill:clips
skill:loopz
skill:design-review
```

The library owns where its `SKILL.md` lives. Consumers only depend on the `skill:*` name.

## The model

A producer package keeps a source manifest:

```json
{
  "schemaVersion": 1,
  "exports": {
    "skill:clips": "./.agents/skills/clips",
    "skill:loopz": "./.agents/skills/loopz"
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
    "skill:clips": {
      "from": "@dfosco/clips",
      "skill": "skill:clips"
    }
  }
}
```

The upstream package must be a runtime dependency or a non-optional peer dependency so the generated manifest can safely load its standard `<package>/skillshop` export.

## CLI

Initialize a library:

```bash
skillshop init
```

Export skills:

```bash
skillshop export skill:clips ./.agents/skills/clips
skillshop export skill:loopz ./.agents/skills/loopz
skillshop export skill:clips --from @dfosco/clips
skillshop list
skillshop validate
skillshop build
```

Consume a skill from an installed package or a local package directory:

```bash
skillshop resolve @dfosco/clips skill:clips
skillshop import @dfosco/clips skill:clips --to .agents/skills/clips
```

`--force` replaces an existing import target. Without `--force`, the CLI does not overwrite an existing skill directory.

**Imports are snapshots:** `importSkill` copies the complete skill directory to the destination. Imported files do not depend on the source package afterward and are never changed or deleted by a later `unexport`. To apply an updated source, the consumer must import it again explicitly.

For applications that update only files owned by a skill while preserving local additions, the SDK also supports `merge: true`:

```js
const result = await importSkill({
  library: '/path/to/a/skill-library',
  specifier: 'skill:clips',
  targetDir: '.agents/skills/clips',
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
```

Build a library programmatically:

```js
exportSkill({
  root: process.cwd(),
  specifier: 'skill:clips',
  source: './.agents/skills/clips',
});

reexportSkill({
  root: process.cwd(),
  specifier: 'skill:loopz',
  from: '@dfosco/clips',
});

buildSkillLibrary(process.cwd());
```

Resolve without copying, which is useful for applications such as Hypercanvas:

```js
const clips = await resolveSkill({
  library: '@dfosco/clips',
  specifier: 'skill:clips',
});

console.log(clips.manifestPath);
```

Or materialize the complete skill component:

```js
await importSkill({
  library: '@dfosco/clips',
  specifier: 'skill:loopz',
  targetDir: '.agents/skills/loopz',
});
```

## Package contract

Published libraries expose one standard package subpath:

```text
<package>/skillshop
```

Skillshop generates that manifest. Consumers therefore do not need package-specific JS exports such as `clipsSkill` or `loopzSkill`.

The producer package, a personal library, and an application are separate concerns:

- **Skillshop** defines the protocol and tooling.
- **Clips** can export `skill:clips` and `skill:loopz`.
- **A personal library** can aggregate local skills and re-export `skill:*` components from packages such as Clips without vendoring them.
- **Hypercanvas** can optionally resolve/import Clips workflow skills for Squads.

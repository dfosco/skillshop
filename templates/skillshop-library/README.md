# Skillshop personal library template

This is a forkable, plain-folder library for user-authored skills. No `package.json`, build step, or npm metadata is required. Create a GitHub repository named `skillshop-library` under your account to share skills with `skillshop download @owner/skill`.

The repository uses `skillshop-library.json` to name its source directory. The default is `skills/`:

```json
{
  "schemaVersion": 1,
  "skillsDirectory": "skills"
}
```

Add one directory under `skills/` per skill. Each needs a `SKILL.md` with front matter containing `name` and `description`. Author/version metadata is optional. References, scripts, hidden files, binary assets, nested files, and executable modes stay beside the manifest and are copied as part of the complete directory.

## Use the library

```bash
skillshop library init [directory]     # select or adopt a local source folder (no migration)
skillshop library list
skillshop download @alice/review       # add source only
skillshop install @alice/review        # download if absent, then install locally
skillshop install @alice/review --global
skillshop install review               # install an existing selected source
skillshop sync                         # update recorded local and global copies
```

`library init` defaults to the visible `~/skillshop-library` directory. It can also create or select an existing folder with this layout. Existing skill sources and valid config are retained. Add skills by copying their directories into the configured source folder.

`download @owner/skill` reads `https://github.com/owner/skillshop-library.git` and adds the selected skill to the personal library without installing it. The `@` is CLI syntax and is stripped from the GitHub owner. Unprefixed `owner/skill` inputs are rejected. A same-name authored or different-origin source fails safely. Use `download @owner/skill --force` only when you intend to replace that library source.

`install @owner/skill` downloads when the source is absent and then installs from the personal library. If a same-origin source already exists, local edits are reused without fetching. `install name` uses the selected local source. `--global` selects configured user skill directories.

`sync` propagates full-tree changes from the library roots recorded with installed copies. It includes file additions, edits, deletions, binary/reference assets, and mode changes. It replaces content inside those Skillshop-owned directories, repairs divergent installed edits, and removes stale extras. An unchanged copy is left in place. It does not fetch GitHub. Switching the active library does not redirect older installs.

`sync` is also the explicit migration step for tracked copies made by older bundled Skillshop installs; `library init` never migrates. A source already in the selected library wins and updates the tracked copies. If the source is missing, Skillshop imports it only when every surviving tracked project and global copy agrees in paths, file bytes, and modes. Conflicts, unknown source kinds, malformed ownership state, unmanaged directories, and package-import snapshots are preserved and reported. Missing recorded destinations are pruned, never recreated.

The `skillsDirectory` field can name another safe relative directory inside this library. Set it to `.` to use skill folders directly in the library root.

Installation ownership is recorded in `.skillshop-lock` inside each destination skills directory. Project dependency declarations (`skillshop.json`) and their reproducibility lock (`skillshop-lock.json`) are a separate opt-in workflow.

## Agent instructions

Add `agents-content/AGENTS.md` (or `agents/AGENTS.md`) and sibling `*.block.md`
files to define your shared instructions. Use `{{ blocks }}` in the template
to include the fragments. After selecting this library, run
`skillshop agents --global` for user-level files or `skillshop agents` for an
uninitialized project. Project-owned `.agents/instructions/` templates stay
independent. If both library directories exist, `agents-content/` wins.
If neither exists, the bundled template is used. Invalid or symlinked sources
are rejected rather than silently replaced with bundled content.


## Optional skills gallery

Use `skillshop library init [directory] --site` to include an Astro, Base UI and Tailwind gallery in `site/` with client-side full-text search, skill detail pages and copyable install commands. Interactive initialization offers the same choice; use `--no-site` to skip it. Noninteractive initialization stays plain by default. You can add the gallery to an existing library without changing its skills or config.

In `site/`, run `npm ci` and `npm run dev` (Node.js 22.12+). See `site/README.md` for customizing the gallery and deploying it. For public GitHub repositories, select **GitHub Actions** in Settings → Pages once, then the included workflow automatically builds and publishes the gallery on default-branch pushes. Private repositories are excluded from deployment.

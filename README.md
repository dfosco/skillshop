# Skillshop

Skillshop installs and manages agent skills. For user-authored skills, a plain folder library is the source of truth. Download individual skills from GitHub, install them into project or global destinations, and sync later source edits across recorded copies. The bundled registry and npm package-library APIs remain available for compatibility. A skill is a directory containing `SKILL.md` and any supporting files.

The command is `skillshop`; `sk` runs the same CLI. The previous `skillz` command is no longer an executable alias. Existing `.skillz-lock` and `~/.skillz` state remain readable.

## Install with a coding agent

Give your coding agent this prompt.

> Install skillshop from dfosco/skillshop on GitHub

### Instructions for the agent

1. Check that Node.js 18 or later and npm are available. Install the published CLI with `npm install --global skillshop@latest` and verify it with `skillshop --version`. No repository checkout is needed.
2. Ask **“Would you like to start your skill library in `~/user/skillshop` or use another folder?”** If a library is already selected, offer to keep it. Wait for the user's choice before creating or switching libraries.
3. For the suggested folder, run `skillshop library init "$HOME/user/skillshop"`. For another folder, expand a leading `~/` and pass the chosen absolute path as a single quoted argument to `skillshop library init`. Always supply the path explicitly. The CLI has a different default when the path is omitted.
4. Run `skillshop library list` and verify the selected folder. Report the installed version, library path and where to add skills. If initialization fails, show the error and preserve existing files.

Users can run `skillshop init` separately to choose which agents receive installed skills. This is optional and independent of library setup.

## For users: manage skills

### Install and configure Skillshop

```bash
npm install --global skillshop
skillshop init
```

`skillshop init` asks which agents you use and saves their destinations in `~/.skillshop/config.json`. It is optional for project skill installs: without saved agent selection, Skillshop uses the nearest existing `.agents`, `.github`, or `.codex` directory and falls back to project-root `.agents/skills`. Run `skillshop init` to choose system-wide defaults; change that selection later with `skillshop config agents`. Codex and OpenCode use `.agents/skills` inside projects and `~/.agents/skills` for user-level installs. Copilot and Claude use their own skill directories. Shared destinations get one copy.

### Use a personal folder library

```bash
skillshop library init                 # selects ~/skillshop-library
skillshop library init ./my-skills     # selects or adopts an existing folder
skillshop library list
skillshop download @alice/review       # adds source only
skillshop install @alice/review        # downloads if absent, then installs locally
skillshop install @alice/review --global
skillshop install review               # installs an existing selected source
skillshop sync                         # updates all recorded project and global copies
```

`library init` can create a missing folder or select an existing library. It preserves existing skill directories and config; no `package.json`, npm metadata, or version field is required. Without an explicit directory it selects the visible `~/skillshop-library` folder. The library config is `skillshop-library.json`; the default source directory is `skills/`. A skill can contain any regular files and nested folders, including hidden references and executable scripts.

`download @owner/skill` reads `https://github.com/owner/skillshop-library.git` and copies only `skills/skill` into the selected personal library. The `@` marks a remote owner/skill reference; it is not part of the GitHub owner or repository URL. Download does not install the skill. `install @owner/skill` downloads when that source is absent, then installs from the library. If the same repository source is already present, local edits are reused without an upstream fetch. `install name` installs a matching skill from the selected library. Once a library is selected, named installs and `skillshop list` use that library; they do not fall back to bundled skills or add bundled guidance. Add `--global` to install into configured user directories. Unprefixed `owner/skill` inputs are rejected; use `@owner/skill` for remote references.

The same commands work for private GitHub libraries when your Git credentials can read the repository. Skillshop uses your configured Git credential helper or SSH URL rewrite. If you already signed in with GitHub CLI, run `gh auth setup-git --hostname github.com` once to make those credentials available to Git.

`download @owner/skill --force` explicitly replaces the personal source directory after validation. A same-name authored or different-source skill otherwise fails safely. `skillshop sync` copies the current full directory from each recorded personal source to its Skillshop-managed project and global copies. It includes file additions, edits, removals, hidden files, binary contents, and modes; stale extras inside those owned copies are removed. Sync never fetches GitHub and changing the selected library does not redirect existing copies.

`sync` is also the explicit migration step for older tracked bundled installs. `library init` does not migrate them. If a selected library already has a skill, that source wins and tracked bundle copies are synchronized from it. Otherwise, Skillshop imports a missing source only when every surviving tracked project and global copy agrees across full paths, bytes, and modes. Divergent copies and unreadable ownership state are reported. Unknown source kinds, unmanaged directories, and imported snapshots are left untouched; if they prevent a complete consensus decision, sync reports that conflict. Missing recorded destinations are pruned, never recreated. Keep durable edits in the personal source; sync intentionally replaces local edits inside an owned installed copy.

### Installation ownership and project dependencies

Every installed skills directory has its own `.skillshop-lock`. This is a local ownership manifest, not a project dependency lockfile. It records which installer owns each named directory and its source. Personal-library, bundled, package, package-import, and dependency workflows preserve one another's entries. An existing unmanaged or foreign-owned directory is never implicitly adopted, including with package import `--force`.

For reproducible project requirements, opt into a separate dependency workflow:

```bash
skillshop dependency add @alice/review@v1.2.0
skillshop dependency add @alice/triage@0123456789abcdef0123456789abcdef01234567
skillshop install                        # restore declared dependencies
skillshop ci                             # restore with a frozen lock
skillshop dependency remove review
```

`dependency add` writes `skillshop.json` and `skillshop-lock.json` at the project root and installs the skill. Commit both files. A reference can select a Git tag, branch, or full commit; omitting it resolves the current default branch. The lock records the exact resolved Git commit and SHA-256 integrity of the complete skill tree. It never follows a moved tag or branch during restore. These refs select repository revisions, not semver ranges or the version field in `SKILL.md`.

The project manifest declares `skillsDirectory` (default `.agents/skills`), independently of personal agent settings. Dependency installs use upstream sources directly; they do not create or modify your personal library. `skillshop sync`, ordinary named updates, and Skillshop upgrades leave dependency-owned content alone. Use `skillshop dependency update [name]` to re-resolve upstream refs, or add a different ref; ordinary installs reuse matching lock entries. `skillshop ci` or `skillshop install --frozen-lockfile` fails before installation if the dependency declaration and lock disagree.

Use `skillshop dependency install` as an explicit alias for restore. For skills distributed through npm application packages, continue using npm's dependency declarations and package lock to pin the package; the destination `.skillshop-lock` records installation ownership only.

`skillshop upgrade` automatically migrates legacy project-root `.skillshop-lock` / `.skillz-lock` files and `~/.skillshop/global-skills.json` (or the legacy state home) within its upgrade scope. Replacements are validated and saved before old records are removed, even when skill versions have not changed. Invalid/conflicting ownership or unsafe paths are preserved and reported as an incomplete migration. Unregistered repositories can be discovered with `skillshop migrate ~/workspace`. Installing the CLI directly with npm does not run migration hooks; use `skillshop migrate` or subsequent ownership-reconciling commands.

See [installation and dependency state](docs/installation-and-dependency-state.md) for schemas, migration boundaries, and ownership rules.

### Alias an installed skill

```bash
skillshop alias review-pr review
skillshop alias review-pr review --global  # select the global target if both are installed
skillshop uninstall review-pr          # add --global for a global alias
```

Pass the alias name first and the installed skill name second. Skillshop installs the alias beside its target and uses that target's scope. If the skill is installed in both scopes, pass `--local` or `--global` to choose which installation to alias. The alias opens the target's current instructions with the original request and arguments. Choose an unused name and point it directly at a skill.

Aliases live in agent install directories. Skillshop keeps them out of source libraries, galleries, and package exports. Project aliases are ignored by Git.

### Install a bundled registry skill (compatibility mode)

When no personal library is selected, the bundled registry remains available:

```bash
skillshop list
skillshop one-shot
# Equivalent: skillshop install one-shot
skillshop one-shot --global
```

Run project installs inside a Git repository. Skillshop records ownership in `.skillshop-lock` inside each destination skills directory, for example `.agents/skills/.skillshop-lock`. It adds its local manifests and managed skill paths to the repository's local Git exclude file. In this compatibility mode it also installs bundled `skillshop` guidance. Global installs use the same directory-local format, for example `~/.agents/skills/.skillshop-lock`.

In bundled compatibility mode, most ordinary commands reconcile recorded bundled installations. When a personal library is selected, `list` and named installs join library, download, qualified install, sync, upgrade, and agent instruction commands in bypassing that legacy reconciliation. Upgrade refreshes changed-version bundled copies from the newly installed package in a fresh process. Same-version bundled copies keep local edits; a changed-version replacement overwrites edits in that managed copy. To keep durable local changes, initialize a personal library, use `skillshop sync` to adopt tracked bundled copies where their contents agree, edit the library source, then sync it to owned copies. Personal-library copies are excluded from bundled refresh.

### Update or remove skills

```bash
skillshop update
skillshop update one-shot
skillshop update --push
skillshop uninstall one-shot
skillshop uninstall one-shot --global
```

`update` refreshes Skillshop-owned personal or bundled skills in the current project from their recorded source. `update --push` updates registered projects. Use `skillshop sync` to propagate personal-library changes to recorded local and global copies. Project and global uninstall remove only Skillshop CLI-owned copies recorded in the destination manifests. They refuse unmanaged skills and copies owned by packages or project dependencies.

### Upgrade Skillshop

```bash
skillshop upgrade
```

The command upgrades the npm installation that supplied the invoked CLI. A project-local installation updates Skillshop in the owning npm project and preserves the dependency section where it is already declared. It refreshes only that project's recorded Skillshop-managed skill copies. A global installation updates its npm prefix, then refreshes recorded global copies and copies in registered projects; it does not update those projects' package manifests. Running from a source checkout keeps the historical global-install behavior and does not edit the checkout's package manifest.

After npm succeeds, the newly installed CLI runs in a fresh process. It migrates legacy ownership records, then refreshes only existing CLI-owned copies whose bundled skill version changed. Same-version copies retain local edits. A changed-version replacement overwrites local edits in that managed copy. For durable local changes, initialize a personal library, explicitly sync to adopt tracked bundled copies when their surviving copies agree, then edit the library source and sync. Deleted paths are pruned from ownership records instead of recreated. Unmanaged directories and package-import snapshots are not adopted. An npm install failure stops before copy refresh; a later refresh failure reports that Skillshop was upgraded and gives a nonzero result with the partial-refresh summary.

`skillshop init` is optional. It configures agent destinations and is not required to upgrade Skillshop. The upgrade command never initializes, renders, or rewrites project `AGENTS.md` files or instruction templates.

An exact version such as `skillshop one-shot@2026.8.21` checks the currently bundled version. It does not fetch a historical release. Use `skillshop migrate` to discover older lockfiles and register their repositories.

### Manage agent instructions

```bash
skillshop agents
skillshop agents init
skillshop agents --check
skillshop agents --global
```

There are two local modes. Plain `skillshop agents` keeps the bounded legacy behavior for an uninitialized project: it updates the nearest existing `AGENTS.md` within the selected boundary, or creates one at the boundary root if none exists. After project sources are initialized, plain `skillshop agents` renders them instead. The global command remains separate and updates the supported user instruction files.

Initialize project-owned instructions with `skillshop agents init`. The neutral starter template is `.agents/instructions/AGENTS.template.md`; put source blocks beside it as `*.block.md`. Skillshop renders these sources into a distinct managed region in the project-root `AGENTS.md`. Existing user text and prior Skillshop managed guidance are preserved. Edit the template and source blocks, not the generated region. Repeated `skillshop agents init` leaves existing sources alone. If an initialized project's template is removed, `skillshop agents` reports an error rather than restoring bundled personal guidance. Symlinked source, template, block, or output path components are rejected, including dangling links.

For `skillshop agents --global` and uninitialized project instructions, the selected personal library supplies the template from `agents-content/AGENTS.md` or `agents/AGENTS.md`, with sibling `*.block.md` fragments. If both directories exist, `agents-content/` takes precedence. Edit these library sources and rerun the command to refresh managed instructions while preserving surrounding text and destination-local fragments. If neither directory exists, or no library is selected, Skillshop uses its bundled template. An existing but invalid source directory reports an error instead of falling back; symlinked directories, templates, and fragments are rejected.

The default boundary is the nearest Git repository or worktree root. Outside Git, the current working directory is the boundary. Use `--project <directory>` to choose another boundary; a relative path is resolved from the command's current directory. This is required when a nested project inside a larger repository should own its own output. Put all three explicit-boundary scripts in `packages/app/package.json` so init, rendering, and checking stay in that package:

```json
{
  "scripts": {
    "agents": "skillshop agents --project .",
    "agents:init": "skillshop agents init --project .",
    "agents:check": "skillshop agents --check --project ."
  }
}
```

For a local project dependency, add Skillshop as a development dependency and opt into rendering through explicit scripts:

```bash
npm install --save-dev skillshop
```

```json
{
  "scripts": {
    "agents": "skillshop agents",
    "agents:init": "skillshop agents init",
    "agents:check": "skillshop agents --check"
  }
}
```

Run `npm run agents:init` once, edit the project sources, then run `npm run agents`. `npm run agents:check` exits successfully when the generated region in the working tree matches the current sources; it does not inspect Git's index or commit. CI can run `npm ci` followed by `npm run agents:check`. Commit the npm manifest and lockfile, `.agents/instructions/AGENTS.template.md`, its source blocks, and the rendered root `AGENTS.md`. There is no install hook: initialization and rendering happen only when the scripts are run.

Project and bundled source templates support explicit includes:

```markdown
{{ include "020_testing.block.md" }}

{{ blocks }}
```

Use `{{ include "020_testing.block.md" }}` or `{{ include '020_testing.block.md' }}` for named blocks. The older `{{ fragments["020_testing.block.md"] }}` and single-quoted lookup forms remain supported. `{{ blocks }}` inserts the remaining fragments in filename order, excluding every explicitly included file even when its include appears later in the template. Repeated includes render at each position. Fragment contents are inserted literally; placeholder-looking text inside a block is not evaluated recursively. Invalid expressions and missing fragments fail before generated output is written.

These expressions apply to source templates only. Skillshop does not interpret them in destination instruction files or sibling fragments.

### Use skills from another package

A distributor can declare which exported skills a global npm install should place in your user skill directory:

```bash
npm install --global @example/skill-library
```

Those declared skills are copied during the package's install script. This package installer targets `~/.agents/skills` by default, independently of the agents selected with `skillshop init`. Updating the package replaces its own recorded user skills, refuses unmanaged or foreign-owned collisions, and removes its own copies when their declarations are removed. If scripts are disabled, run `skillshop install-user /path/to/installed-package` manually.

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

The global command writes `~/.agents/skills/one-shot/SKILL.md`. The project command writes `.agents/skills/changelog/SKILL.md` and `.agents/skills/skillshop/SKILL.md` inside `sample-app`, then records both managed skills in `.agents/skills/.skillshop-lock`. It does not copy `one-shot` into the project. Running `skillshop update` in `sample-app` refreshes the locked project skills; run `skillshop one-shot --global` again to replace the global copy.

Package imports record package-import ownership in the destination manifest and remain separate from personal-library sync and project dependency locking. `import` copies a snapshot from another package; `skillshop update` does not refresh that snapshot. `export` names a skill for consumers of a package and does not install it anywhere.

## For project owners: distribute skills

### Personal skills: share a folder through GitHub

The recommended authoring format is a normal folder. Fork the bundled template at [`templates/skillshop-library`](templates/skillshop-library) or create the same layout in a GitHub repository named `skillshop-library`:

```text
skillshop-library/
  skillshop-library.json
  skills/
    review/
      SKILL.md
      references/
      scripts/
```

The config declares the relative source directory. Each skill needs a standard `SKILL.md` with `name` and `description`; author/version metadata is optional. Put references, scripts, and other assets beside it. Skillshop downloads the complete directory and preserves executable modes.

```bash
skillshop download @alice/review
skillshop install @alice/review
skillshop install @alice/review --global
skillshop sync
```

`download @owner/skill` adds a source to the personal folder library without installing it. `install @owner/skill` downloads if needed and installs from that source; subsequent local edits are reused. `install name` uses a bare name for an existing library source. `sync` updates recorded local and global copies from the saved source roots. It never fetches upstream. See [the forkable library template](templates/skillshop-library/README.md) for its full layout and command details.

### Existing package API compatibility

The published npm export/import APIs remain supported for existing consumers. Their authoring, lifecycle, and JavaScript API guide is in [Package library compatibility](docs/package-library-compatibility.md). New user-authored libraries can use the folder and GitHub workflow above without npm packaging.


## Optional skills gallery

Use `skillshop library init [directory] --site` to include an Astro, Base UI and Tailwind gallery in `site/` with client-side full-text search, skill detail pages and copyable install commands. Interactive initialization offers the same choice; use `--no-site` to skip it. Noninteractive initialization stays plain by default. You can add the gallery to an existing library without changing its skills or config.

In `site/`, run `npm ci` and `npm run dev` (Node.js 22.12+). See `site/README.md` for customizing the gallery and deploying it. For public GitHub repositories, select **GitHub Actions** in Settings → Pages once, then the included workflow automatically builds and publishes the gallery on default-branch pushes. Private repositories are excluded from deployment.

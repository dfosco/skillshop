---
name: shadow-clone
description: Analyzes a source repository and generates planning documents for re-implementing it in any language or stack. Use when asked to shadow clone, port, or replicate a repo.
metadata:
  author: Daniel Fosco
  version: "2026.8.25"
---

# Shadow Clone

Shadow Clone analyzes a source repository and generates planning documents that enable a complete (or partial) re-implementation — in any language, on any stack.

## When to Use

Use this skill when asked to "shadow clone", "clone the architecture of", "re-implement", "port", or "replicate" a repository or a specific aspect of one.

## Inputs

| Input | Required | Description |
|-------|----------|-------------|
| **Source** | Yes | One of: a GitHub URL, a local directory path, or pasted README / documentation content. |
| **Focus prompt** | No | Natural-language direction on *what* to clone. E.g. "just the UI component library", "only the API layer", "the auth system and data models". When omitted, the entire repo is in scope. |
| **Target language / stack** | No | If the user specifies a target language or framework, tailor technical plans to that stack. Otherwise keep plans language-agnostic. |
| **Output folder** | No | Explicit directory where documents should be saved. When omitted, the skill auto-detects (see Output Location below). |

## Outputs

Shadow Clone produces **two kinds** of planning documents:

1. **Conceptual Plan** (`shadow-clone-concept.md`) — one document.
2. **Technical Plans** (`shadow-clone-tech-*.md`) — one or more documents, one per major module or domain area.

These documents should be detailed enough that a developer (or an AI agent) can re-implement the system without access to the original source code.

### Output Location

Documents are always saved as Markdown files to a subfolder named after the source project (e.g. `my-project/`). The parent folder is determined by the following priority:

1. **User-specified folder** — if the user explicitly requests a location, use it exactly.
2. **`.github/plans/{project}/`** — if a `.github` directory exists in the current working directory.
3. **`plans/{project}/`** — if a `plans` or `plan` directory exists in the current working directory.
4. **`{project}/`** — fallback: create the subfolder at the repository root.

Where `{project}` is the source project's directory or repository name (e.g. `gh-alerts-ui`).

Before writing documents, check which parent folder applies (in order) and create the `{project}` subfolder if it doesn't exist.

---

## Procedure

### Phase 1 — Discovery

Goal: build a mental model of the source repo's scope, structure, and stack.

**If the source is a local directory:**

1. Run the repo scanner to get a structural overview:
   ```bash
   node .github/skills/shadow-clone/scan-repo.mjs <directory>
   ```
   If the user provided a focus area, use the `--focus` flag:
   ```bash
   node .github/skills/shadow-clone/scan-repo.mjs <directory> --focus "src/components/**"
   ```

2. Run the signature extractor to map the public API surface:
   ```bash
   node .github/skills/shadow-clone/extract-signatures.mjs <directory>
   ```
   Optionally filter by extension:
   ```bash
   node .github/skills/shadow-clone/extract-signatures.mjs <directory> --ext .ts,.tsx
   ```

3. Read the README and any key manifest files identified by the scanner (package.json, Cargo.toml, go.mod, etc).

**If the source is a GitHub URL:**

1. Use GitHub MCP tools (`get_file_contents`) to fetch the README.
2. Use `get_file_contents` on the root directory to see the file tree.
3. Fetch key manifest files to understand dependencies and scripts.
4. Fetch source files as needed for deeper analysis (prioritize entry points and public API).

**If the source is pasted README / docs:**

1. Parse the provided content directly.
2. If a URL is discoverable in the content, optionally fetch additional context.
3. Work with what's available — the plans will note gaps and assumptions.

### Phase 2 — Deep Analysis

Goal: understand architecture, patterns, data flow, and key implementation details.

Using the discovery output:

1. **Identify architecture style** — monolith, microservices, serverless, CLI tool, library, etc.
2. **Map the module graph** — which modules depend on which, what are the boundaries.
3. **Identify core patterns** — state management, routing, data access, error handling, auth, pub/sub, etc.
4. **Catalog data models** — schemas, types, interfaces, database models.
5. **Map external interfaces** — APIs (REST, GraphQL, gRPC), webhooks, CLI commands, UI routes.
6. **Note configuration & environment** — env vars, config files, feature flags.

Read source files as needed. Prioritize:
- Entry points and bootstrapping code
- Router / controller definitions
- Data model definitions
- Core business logic modules
- Configuration and middleware
- Key utility / helper modules

If the user specified a focus area, concentrate the analysis there but still note enough surrounding context to understand boundaries and dependencies.

### Phase 3 — Write Conceptual Plan

Determine the output folder (see **Output Location** above) and create `shadow-clone-concept.md` there with the following structure:

```markdown
# Shadow Clone: Conceptual Plan — {Project Name}

> Source: {url or path}
> Focus: {focus prompt or "Full repository"}
> Generated: {date}

## 1. Purpose & Overview
What this project does, who it's for, what problem it solves.

## 2. Architecture Overview
High-level architecture style, major subsystems, how they connect.
Include an ASCII diagram if it helps.

## 3. Core Concepts & Domain Model
Key domain entities, their relationships, core vocabulary.

## 4. Key Design Decisions
Important architectural choices and their rationale (inferred from the codebase).
- Why this state management approach?
- Why this data access pattern?
- Why this auth strategy?

## 5. Features & Behavior
User-facing features and behaviors that must be replicated.
Organized by area / module.

## 6. External Interfaces
- API endpoints (with methods, paths, request/response shapes)
- CLI commands
- UI routes / pages
- Webhooks / events
- Database schema (if discoverable)

## 7. Cross-Cutting Concerns
Error handling, logging, auth, validation, i18n, accessibility, testing strategy.

## 8. Dependencies & Rationale
Key dependencies, why they're used, and what they'd map to in another stack.

## 9. Assumptions & Gaps
Things that couldn't be determined from the source and need clarification.
```

### Phase 4 — Write Technical Plans

Create one or more `shadow-clone-tech-{area}.md` files in the same output folder. Each covers a specific module, layer, or feature area. The number of technical plans depends on the project's complexity:

- Small project / focused clone → 1 technical plan may suffice
- Medium project → 2–4 technical plans (e.g., `data-model`, `api`, `ui`, `auth`)
- Large project → as many as needed to cover the scope

Each technical plan follows this structure:

```markdown
# Shadow Clone: Technical Plan — {Area Name}

> Part of: {Project Name} shadow clone
> Focus: {what this plan covers}

## 1. Module Overview
What this module does, its responsibility boundaries.

## 2. File / Module Structure
Recommended directory layout and file organization for the re-implementation.

## 3. Interfaces & Contracts
Detailed type definitions, function signatures, API contracts.
Use the target language if specified, otherwise use TypeScript-style pseudocode.

## 4. Data Models
Schemas, types, and their validation rules.

## 5. Core Logic
Step-by-step description of algorithms, state machines, data transformations.
Enough detail to implement without guessing.

## 6. Integration Points
How this module connects to other modules. Expected inputs/outputs at boundaries.

## 7. Configuration
Environment variables, config values, feature flags this module uses.

## 8. Error Handling
Expected error cases and how they should be handled.

## 9. Testing Strategy
What to test, key test cases, edge cases to cover.

## 10. Implementation Order
Suggested sequence for building this module, starting from the foundation.
```

### Phase 5 — Summary

After writing all documents, provide a brief summary to the user listing:
- What documents were created
- What areas are covered
- Any notable gaps or assumptions
- Suggested next steps for implementation

---

## Guidelines

- **Be specific, not vague.** Plans should contain concrete details: actual route paths, actual field names, actual algorithm steps. A developer should be able to implement from the plan without guessing.
- **Infer rationale.** When you can see *why* a design decision was made, explain it. This helps the re-implementer make equivalent (not necessarily identical) choices in their target stack.
- **Note alternatives.** When a design choice is stack-specific (e.g., Redux for state management), note what the general pattern is (centralized state store with actions and reducers) so it can be mapped to other ecosystems.
- **Respect the focus.** If the user asked to clone only the UI layer, don't write detailed technical plans for the backend. Do note the backend interfaces the UI depends on.
- **Use deterministic tools first.** Run `scan-repo.mjs` and `extract-signatures.mjs` before reading individual files — they give a complete structural picture cheaply.
- **Keep plans self-contained.** Each technical plan should be readable on its own, with enough context to understand the module without reading other plans (cross-reference where needed).

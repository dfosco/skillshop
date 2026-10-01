# ADR-001: Render agent instruction fragments with a Knap-syntax subset instead of the knap dependency

**Status:** Accepted
**Date:** 2026-10-02
**Decision basis:** 27723e8360a6b86afcd51e3de887fdc69ec22ffa
**Supersedes:** None

## Context

Goal #g001 adds a fragment system to `agents-content`: a base `AGENTS.md` template that inserts individual `*.block.md` fragments at declared positions and aggregates the remaining fragments. Knap (https://knap.md) was proposed so skillz would not have to build a templating engine.

Knap's evaluation, from `npm view knap version engines` (knap 0.6.0, `engines: { node: ">=20" }`) and the documentation at knap.md/api and knap.md/variables:

- Knap resolves `{{ ... }}` variable expressions, including string-key access such as `{{ fragments["name.block.md"] }}`.
- Knap requires Node.js 20 or later; skillz currently supports Node.js 18 or later (`engines.node: ">=18"` in package.json).
- Even with Knap, skillz would still own fragment discovery, alphabetical ordering, exclusion of explicitly referenced fragments from the aggregate, and failure semantics for missing fragments and invalid templates.

## Decision

Implement the renderer in `src/agents-instructions.js` with no templating dependency, using a Knap-compatible syntax subset:

- `{{ fragments["name.block.md"] }}` (double or single quotes) inserts a named fragment.
- `{{ blocks }}` inserts every fragment not referenced by name, in filename order.
- Unknown `{{ ... }}` expressions, missing fragments, and references to non-block files are errors.

## Consequences

- skillz keeps its Node 18 floor; adopting knap later would require raising it to Node 20.
- The renderer is roughly a hundred lines covering exactly the two expressions the bundled template uses, rather than a general template engine.
- The syntax stays Knap-shaped, so migrating to knap in the future remains a drop-in option once Node 20 is acceptable.
- Discovery, ordering, exclusion, and failure semantics remain skillz-owned in either case; the custom code those parts need is unchanged by this decision.

## Related

- Goal #g001 (task #g001#t01)
- CR-001, FDR-001

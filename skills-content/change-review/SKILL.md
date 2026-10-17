---
name: change-review
description: "Use when creating, updating, reviewing, or accepting a Worktop Change Request, including merge-readiness, test evidence, sturdy-bit risk, and ADR/FDR impact. Produces semantic review judgment while repository commands enforce CR structure and identity."
metadata:
  author: Daniel Fosco
  version: "2026.8.25"
---

# Change review

Use this skill for every Worktop repository change, including documentation, skills, configuration, tests, and implementation. A CR under `.agents/docs/cr/` is the durable review artifact; it is not an ADR, FDR, plan, or substitute for the actual diff.

## Establish evidence

1. Read `AGENTS.md`, `.agents/docs/GLOSSARY.md`, relevant architecture/ADR/FDR indexes, and the current CR.
2. Inspect the changed-file list first, then the diff and affected tests. Treat Space/config filesystem, canvas events, command contracts, runtime/proxy contracts, terminal broker protocol, publish output, and desktop IPC as sturdy bits; review their compatibility and ownership deeply.
3. Determine actual branch and parent commit with Git. The CR must identify both exactly. Do not infer readiness from a stale CR or a different worktree.

## Write meaningful CR content

Keep these sections current and specific:

- `Why`: problem and intended outcome.
- `What changed`: semantic design and important invariants, not a file-by-file diff dump.
- `Behavior`: observable before/after behavior, including failure paths and gates.
- `Files changed`: each meaningful file and its semantic role.
- `Test plan`: exact commands, results, and manual/runtime validation; distinguish not-run from passed.
- `Compatibility and operations`: migration, security, runtime, concurrency, and rollback risks; state `None` only when justified.
- `Documentation and records`: ADR/FDR, glossary, architecture, user docs, or skill/agent-rule changes, including why no update is needed.
- `Review`: check changed files, regression coverage, sturdy-bit impact, and merge readiness only after evidence exists.

Use `In Review` or `Accepted` only after review evidence is present. The command validator checks presence and structure; it does not judge semantic quality.

## Validate

Run narrow relevant tests first, then repository checks appropriate to the change. At minimum:

```sh
npm run check:change-requests
```

For documentation, ADR/FDR, or skill changes also run:

```sh
npm run check:docs
```

Run `npm test`, `npm run test:app`, build checks, and instance-aware manual validation when the changed surface requires them. Record commands and outcomes in the CR. Review changed sturdy-bit contracts against their owning ADR/FDR before declaring ready.

## Acceptance gate

Before acceptance, verify the worktree is clean, the CR is the sole active request matching current branch and parent head, tests/checks are recorded, and no unresolved architectural or compatibility question remains. Then run:

```sh
npm run devworker -- accept <exact-worktree-path-or-name>
```

If it fails, treat the deterministic error as an unresolved gate and fix the underlying state or CR. `accept` records merge readiness; it does not commit, push, merge, or replace human review. Use `$devworker-workflow` for subsequent merge/clean lifecycle decisions.

## Documentation review

ADR and FDR records pin `main` commit, branch, and review date. Run
`npm run check:docs` for documentation, ADR/FDR, or skill changes. Treat these
findings as review signals:

- source commit differs from current `main`;
- review date exceeds 90 days;
- provenance metadata is missing;
- a record is absent from its active or archive index.

Review stale records against source before relying on them. Update behavior or
decision text only when source supports it, then update source commit, review
date, and index metadata together. Never delete ADRs or FDRs. For retirement or
supersession, set status, add replacement or retirement rationale, move the
record to `.agents/archive/adr/` or `.agents/archive/fdr/`, update both indexes,
and rerun `npm run check:docs`.

---
name: loopz
description: Continue one or more clips goals autonomously in the current task by repeatedly reassessing remaining work, doing the next actionable item, and stopping only after the scoped goals and internal tasks are verified complete or genuinely blocked. Use when the user asks to loop, keep going, babysit, or work continuously on clips goals. Do not use for unrelated recurring reports or monitoring.
metadata:
  author: Daniel Fosco
  version: "2026.8.31"
---

# Loopz

`loopz` is the autonomous continuation layer for `clips`. Use `clips` for goal, task, and repository-record semantics. Keep reasoning and using tools in the current task until the completion contract is satisfied or a genuine blocker is reached.

This skill controls execution behavior in the current task. It does not create background jobs or promise future execution.

## Establish the completion contract

Before continuing, read the `clips` skill and resolve the loop scope:

1. Inspect the current task context for clips goal refs, named goals, acceptance criteria, and explicit implementation-plan items.
2. Run `clips view all`, then `clips view <goal>` for likely matches.
3. Select goals in this order:
   - explicit goal refs from the user or current task;
   - existing goals whose title or description clearly matches the user's wording;
   - goals already identified as in scope earlier in the current task.
4. Do not include every open goal merely because it is open. If two or more goals match and the context does not disambiguate them, ask one concise question before starting the loop.
5. Treat explicit non-clips checklist items from the user or the current implementation plan as internal tasks. Include only work required by the scoped outcomes; do not invent adjacent improvements.

If the user describes a goal that does not exist in clips, use the normal `clips` goal-creation workflow first. Start the loop only after the resulting goal ref and scope are known.

Summarize the completion contract with the selected goal refs, their acceptance criteria, and any internal tasks. Invoking `loopz` authorizes continued execution within that contract, including moving from one scoped clips task to the next without asking for confirmation each time. It does not grant permission for destructive operations, new external side effects, production changes, purchases, or scope expansion.

## Continuation workflow

1. Re-run `clips view` for the scoped goals. Inspect relevant repository state, recent commits, test results, and user steering received since the previous iteration.
2. Reconcile the completion contract and working checklist with current reality. A user correction to scope takes precedence.
3. Choose the next dependency-ready clips task or internal task. Prefer finishing `in_progress` work before opening another item.
4. Mark a clips task `in_progress` when work actually begins. Implement it, maintain the required CR/ADR/FDR records from `clips`, and run verification proportional to the change.
5. Mark a task `closed` only after its stated outcome is present and verified. Do not convert a failed check or partial implementation into completion.
6. After each tool result, implementation step, verification check, or completed task, reason internally over the unfinished contract and immediately begin the next actionable item.
7. Keep the working checklist current so completed work is not repeated.

Do not return a status-only response, ask for per-task confirmation, or stop merely because one task finished while dependency-ready work remains.

## Completion and blockers

A loop is complete only when all of the following are true:

- every scoped clips task is `closed`;
- every scoped goal acceptance criterion has been checked against the actual result;
- every explicit internal task is complete;
- relevant verification passes, or the user explicitly accepts a documented exception;
- each scoped goal is `closed`.

`not_planned` and `duplicate` are terminal clips states but do not count as completed unless the user explicitly accepts them for this loop.

When completion is proven, close any remaining eligible clips goals and send one final summary with verification evidence.

For a transient external wait, continue other dependency-ready work and retry when useful. If nothing actionable remains, report the wait without claiming that work will resume on its own.

If work requires user input, approval, credentials, or authority that the loop does not have, ask once with the exact blocker and the smallest decision needed.

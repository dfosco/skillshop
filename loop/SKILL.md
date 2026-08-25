---
name: loop
description: Continue one or more clips goals autonomously with a three-minute heartbeat in the current Codex task, rechecking goal and task state, doing actionable work, and stopping after the scoped goals and internal tasks are verified complete. Use when the user asks to loop, keep going, babysit, or work continuously on clips goals. Do not use for unrelated recurring reports or monitoring.
metadata:
  author: Daniel Fosco
  version: "2026.8.25"
---

# Loop

`loop` is the persistence layer for `clips`. Use `clips` for goal, task, and repository-record semantics; use a Codex heartbeat to return to the current task every three minutes and continue the work.

Do not simulate persistence with `sleep`, a long-running shell process, an OS scheduler, or a standalone scheduled job. A normal agent turn cannot promise to wake itself later.

## Establish the completion contract

Before scheduling, read the `clips` skill and resolve the loop scope:

1. Inspect the current task context for clips goal refs, named goals, acceptance criteria, and explicit implementation-plan items.
2. Run `clips view all`, then `clips view <goal>` for likely matches.
3. Select goals in this order:
   - explicit goal refs from the user or current task;
   - existing goals whose title or description clearly matches the user's wording;
   - goals already identified as in scope earlier in the current task.
4. Do not include every open goal merely because it is open. If two or more goals match and the context does not disambiguate them, ask one concise question before scheduling.
5. Treat explicit non-clips checklist items from the user or the current implementation plan as internal tasks. Include only work required by the scoped outcomes; do not invent adjacent improvements.

If the user describes a goal that does not exist in clips, use the normal `clips` goal-creation workflow first. Schedule the loop only after the resulting goal ref and scope are known.

Summarize the completion contract with the selected goal refs, their acceptance criteria, and any internal tasks. Invoking `loop` authorizes continued execution within that contract, including moving from one scoped clips task to the next without asking for confirmation each time. It does not grant permission for destructive operations, new external side effects, production changes, purchases, or scope expansion.

## Create the heartbeat

Search for the Codex scheduled-task or automation update capability and create one heartbeat with these properties:

- attach it to the current task so later runs retain the conversation context;
- run every three minutes;
- keep it active until the completion contract is satisfied or a genuine user-input blocker requires pausing;
- give it a specific name containing the clips goal refs when practical;
- put the resolved goal refs, acceptance criteria, internal tasks, stop conditions, and the per-run workflow below in its durable prompt;
- explicitly invoke `$loop` and `$clips` in the prompt when the runtime supports skill invocation.

Use a task heartbeat, not a standalone cron automation or a new task per run, unless the user explicitly requests isolation. Do not create duplicate heartbeats: inspect existing automations and update the matching active loop when its name or prompt covers the same goal set.

If the automation capability is unavailable, stop and explain that the loop cannot persist in the current client. Do not claim that a schedule was created.

## Durable heartbeat prompt

The saved prompt must be self-contained. Use this shape, replacing every placeholder with resolved data:

```text
Use $loop and $clips to continue the scoped work in this current task.

Scoped clips goals: <refs and titles>
Acceptance criteria: <criteria by goal>
Internal tasks: <explicit checklist, or None>
Heartbeat name: <exact automation name>

On every run, re-read clips state, choose the next actionable scoped task, make meaningful progress, verify the result, and update clips statuses only when evidence supports the change. Preserve unrelated working-tree changes and do not expand scope. Continue without requesting per-task confirmation; ask only when new authority or indispensable user input is required.

When every scoped goal, clips task, acceptance criterion, and internal task is verified complete, close any remaining eligible clips goals, pause this exact heartbeat, and report one final completion summary. Do not continue producing empty status checks after completion.
```

## Workflow on every wake

1. Re-run `clips view` for the scoped goals. Inspect relevant repository state, recent commits, test results, and user steering received since the previous run.
2. Reconcile the durable checklist with current reality. A user correction to scope takes precedence and should be written back into the heartbeat prompt.
3. Choose the next dependency-ready clips task or internal task. Prefer finishing `in_progress` work before opening another item.
4. Mark a clips task `in_progress` when work actually begins. Implement it, maintain the required CR/ADR/FDR records from `clips`, and run verification proportional to the change.
5. Mark a task `closed` only after its stated outcome is present and verified. Do not convert a failed check or partial implementation into completion.
6. Use the remaining turn for useful work. The heartbeat is a recovery and continuation mechanism, not a reason to stop after a status poll.
7. When internal-task status, scope, or the next step changes, update this heartbeat's durable prompt before ending the run so a later wake does not repeat completed work.

Scheduled invocations may arrive later than exactly three minutes or wait for an active run to finish. Never start overlapping work or create extra heartbeats to compensate.

## Completion and blockers

A loop is complete only when all of the following are true:

- every scoped clips task is `closed`;
- every scoped goal acceptance criterion has been checked against the actual result;
- every explicit internal task is complete;
- relevant verification passes, or the user explicitly accepts a documented exception;
- each scoped goal is `closed`.

`not_planned` and `duplicate` are terminal clips states but do not count as completed unless the user explicitly accepts them for this loop.

When completion is proven, resolve this heartbeat by exact automation name and current-task identity, pause it, and send a single final summary with verification evidence. If its identifier is not available in runtime metadata, inspect the Codex automation records and match both name and prompt before updating it.

For a transient external wait, leave the heartbeat active and recheck on the next wake. If work requires user input, approval, credentials, or authority that the loop does not have, pause the heartbeat and ask once with the exact blocker and the smallest decision needed. Do not wake every three minutes to repeat the same request.

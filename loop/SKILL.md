---
name: loop
description: Continue one or more clips goals autonomously, using a three-minute task heartbeat only in the Codex harness and internal reasoning in every other harness. Recheck goal and task state, do actionable work, and stop after the scoped goals and internal tasks are verified complete. Use when the user asks to loop, keep going, babysit, or work continuously on clips goals. Do not use for unrelated recurring reports or monitoring.
metadata:
  author: Daniel Fosco
  version: "2026.8.30"
---

# Loop

`loop` is the autonomous continuation layer for `clips`. Use `clips` for goal, task, and repository-record semantics. Select the continuation mechanism from the current harness before doing any scheduling:

- In the Codex harness, use a Codex task heartbeat to return to the current task every three minutes.
- In every other harness, including when the harness is unknown, do not search for, create, or update a Codex heartbeat. Keep reasoning and using tools in the current turn until the completion contract is satisfied or a genuine blocker is reached.

An OpenAI model, a `.codex` directory, or a generic scheduling tool does not by itself prove that the harness is Codex. Use the Codex path only when the runtime explicitly identifies the current harness as Codex.

Do not simulate persistence with `sleep`, a long-running shell process, an OS scheduler, or a standalone scheduled job. Internal continuation means continuing work now; it does not promise that a non-Codex harness can wake itself later.

## Establish the completion contract

Before scheduling or continuing, read the `clips` skill and resolve the loop scope:

1. Inspect the current task context for clips goal refs, named goals, acceptance criteria, and explicit implementation-plan items.
2. Run `clips view all`, then `clips view <goal>` for likely matches.
3. Select goals in this order:
   - explicit goal refs from the user or current task;
   - existing goals whose title or description clearly matches the user's wording;
   - goals already identified as in scope earlier in the current task.
4. Do not include every open goal merely because it is open. If two or more goals match and the context does not disambiguate them, ask one concise question before starting the loop.
5. Treat explicit non-clips checklist items from the user or the current implementation plan as internal tasks. Include only work required by the scoped outcomes; do not invent adjacent improvements.

If the user describes a goal that does not exist in clips, use the normal `clips` goal-creation workflow first. Start the loop only after the resulting goal ref and scope are known.

Summarize the completion contract with the selected goal refs, their acceptance criteria, and any internal tasks. Invoking `loop` authorizes continued execution within that contract, including moving from one scoped clips task to the next without asking for confirmation each time. It does not grant permission for destructive operations, new external side effects, production changes, purchases, or scope expansion.

## Select the execution mode

### Codex harness: create the heartbeat

Search for the Codex scheduled-task or automation update capability and create one heartbeat with these properties:

- attach it to the current task so later runs retain the conversation context;
- run every three minutes;
- keep it active until the completion contract is satisfied or a genuine user-input blocker requires pausing;
- give it a specific name containing the clips goal refs when practical;
- put the resolved goal refs, acceptance criteria, internal tasks, stop conditions, and the per-run workflow below in its durable prompt;
- explicitly invoke `$loop` and `$clips` in the prompt when the runtime supports skill invocation.

Use a task heartbeat, not a standalone cron automation or a new task per run, unless the user explicitly requests isolation. Do not create duplicate heartbeats: inspect existing automations and update the matching active loop when its name or prompt covers the same goal set.

If the current harness is Codex but the automation capability is unavailable, explain that no persistent wake was created and fall back to internal continuation for the current turn. Do not stop while actionable scoped work remains, and do not claim that a schedule was created.

### Other harnesses: continue internally

Do not inspect or modify Codex automations. Keep the completion contract in working context, then repeatedly run the continuation workflow below. After each tool result, implementation step, verification check, or completed task, internally reassess what remains and immediately choose the next actionable item. Do not return a status-only response or ask for per-task confirmation while dependency-ready work remains.

This mode has no timer or future wake. If the harness ends the turn, do not imply that execution was scheduled to resume.

## Durable heartbeat prompt for Codex

In the Codex harness, the saved prompt must be self-contained. Use this shape, replacing every placeholder with resolved data:

```text
Use $loop and $clips to continue the scoped work in this current task.

Scoped clips goals: <refs and titles>
Acceptance criteria: <criteria by goal>
Internal tasks: <explicit checklist, or None>
Heartbeat name: <exact automation name>

On every run, re-read clips state, choose the next actionable scoped task, make meaningful progress, verify the result, and update clips statuses only when evidence supports the change. Preserve unrelated working-tree changes and do not expand scope. Continue without requesting per-task confirmation; ask only when new authority or indispensable user input is required.

When every scoped goal, clips task, acceptance criterion, and internal task is verified complete, close any remaining eligible clips goals, pause this exact heartbeat, and report one final completion summary. Do not continue producing empty status checks after completion.
```

## Continuation workflow

1. On each Codex wake or non-Codex internal iteration, re-run `clips view` for the scoped goals. Inspect relevant repository state, recent commits, test results, and user steering received since the previous iteration.
2. Reconcile the completion contract with current reality. A user correction to scope takes precedence. In Codex, write it back into the heartbeat prompt; in every other harness, update the working checklist.
3. Choose the next dependency-ready clips task or internal task. Prefer finishing `in_progress` work before opening another item.
4. Mark a clips task `in_progress` when work actually begins. Implement it, maintain the required CR/ADR/FDR records from `clips`, and run verification proportional to the change.
5. Mark a task `closed` only after its stated outcome is present and verified. Do not convert a failed check or partial implementation into completion.
6. Use the remaining turn for useful work. After each action, reason internally over the unfinished contract and continue immediately when another action is available.
7. In Codex, update the heartbeat's durable prompt when internal-task status, scope, or the next step changes so a later wake does not repeat completed work. In every other harness, keep the working checklist current and continue the next iteration in the same turn.

In Codex, scheduled invocations may arrive later than exactly three minutes or wait for an active run to finish. Never start overlapping work or create extra heartbeats to compensate.

## Completion and blockers

A loop is complete only when all of the following are true:

- every scoped clips task is `closed`;
- every scoped goal acceptance criterion has been checked against the actual result;
- every explicit internal task is complete;
- relevant verification passes, or the user explicitly accepts a documented exception;
- each scoped goal is `closed`.

`not_planned` and `duplicate` are terminal clips states but do not count as completed unless the user explicitly accepts them for this loop.

When completion is proven in Codex, resolve the heartbeat by exact automation name and current-task identity, pause it, and send a single final summary with verification evidence. If its identifier is not available in runtime metadata, inspect the Codex automation records and match both name and prompt before updating it. In every other harness, send the final summary directly; there is no heartbeat to resolve.

For a transient external wait in Codex, leave the heartbeat active and recheck on the next wake. In every other harness, continue other dependency-ready work and retry within the current turn when useful; if nothing actionable remains, report the wait without claiming a future wake.

If work requires user input, approval, credentials, or authority that the loop does not have, pause the Codex heartbeat if one exists and ask once with the exact blocker and the smallest decision needed. Do not wake every three minutes to repeat the same request.

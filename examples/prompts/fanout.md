---
description: Split the goal into independent tasks and give them to worker agents at the same time
argument-hint: "<goal>"
---
Goal: $@

Use worker agents for this goal.

1. Read only what you need to split the goal into tasks that do not depend on each other. Two tasks must not change the same file.
2. If there are two or more such tasks, call the subagent tool one time in parallel mode: one entry in "tasks" for each task, each with the agent "worker". The limit is 8 tasks in one call.
3. Write each task text so that it stands alone, because a worker does not see this conversation: the files to change, what the result must do, and the command that checks it.
4. Do the parts that depend on each other yourself, in order. If the goal is one task only, do it yourself.
5. When the workers are done, read their reports. Run the checks of the full goal yourself, and correct what failed.
6. Report: each task, the agent that did it, and the result of the final checks.

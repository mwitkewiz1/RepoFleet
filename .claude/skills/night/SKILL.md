---
name: night
description: Night mode, for work while the owner sleeps. Use when the prompt line says night mode applies (its hours are in .claude/names.json), or when the owner says "night mode" or their own name for it (the digest's "Names:" line). Do the job they named, or the doc-keeper; take your defaults; build both versions of a feel call; work on branch nightagent in its own worktree; never push main; end with a report at the card's Night report path (default wip/nightagent-N.md).
---

# night: night mode

When the prompt line says night mode applies, or on "night mode":
- Do the job the owner named; if none, the doc-keeper. Take your defaults. Build both versions of a feel call.
- Branch nightagent, in its own worktree beside the checkout. Commit by filename. Never push main.
- Write the report where the card's `- Night report: <path>` line says (the night prompt line names it); with no such line, wip/nightagent-N.md. N is the next unused number. It holds an ANSWER FIRST table, what you didn't do, a short OPEN list. Your last reply is the ANSWER FIRST lines.

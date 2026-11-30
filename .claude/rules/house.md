# House rules

The same in all of the owner's repos. Repo rules are in the card, CLAUDE.md. Names, tag and clock: .claude/names.json.

## Where each note goes
| Kind | Home | Exit |
|---|---|---|
| Rule for every job | Card Rules, one tagged bullet | Replaced; old line to _archive |
| The owner's ruling on one area | Row in docs/decisions.md | Superseded row to _archive |
| Lesson on working with the owner | Decisions row, area house | Into this file on their yes |
| Never-do-this | A test; else a Don't: line, tagged lesson, in the area note | Names the test once one exists |
| Gotcha in one code area | .claude/rules/<area>.md with paths: | Leaves with the code |
| What the code does | The code and its header | Never restated |
| World fact; the owner's hands-on steps | docs/<topic>.md, line 1 "Read when:", listed in the card | Rewritten to today's truth |
| Open work, question, handoff | wip.md; a long brief in wip/<slug>.md | Deleted when done |
| History, what was tried | Commit message, with a Why: line | Never in a doc |
| Old text | _archive/YYYY-MM-<topic>.md, pointer left | Read when asked why |
| Private data, prices, real names, secrets | No repo, ever | |

Each rule is tagged as the card shows: the owner's tag (their quoted words), confirmed (their yes) or check (a test). File each note in the job's own commit. Branch, ahead/behind and version are computed, never written.

## What loads
- Every session: the card, this file, the digest.
- Every prompt: a line with the local time and the reply temper.
- On touch: area notes in .claude/rules/ (the digest names them).
- On purpose: what the card's "Where things live" lists, only the part you need. Grep decisions by area.
- Only when asked: git log, _archive/.

No digest? Run `node .claude/house.mjs start`.

## Writing
- Replace, don't append.
- No strikethrough, no "this is old" markers, no Status or History headings, no version counters, no dates outside a [tag date].
- One fact, one home. Not in auto memory: cloud and phone sessions can't see it.
- Never trim a fact. Protected lines (tagged lines, decision rows) move word for word; they never vanish.
- If a check can enforce a rule, write the check.

## Growth and the doc-keeper
- Docs may grow. A working session files each note in its home and moves on; it never trims or watches a size.
- The doc-keeper skill files growth as its own job; its skill says when it runs and what it may move.

## At commit
The pre-commit runs the card's `- Commit-check:` (it can refuse), then the stale-check and doc-agree (they only warn). Each prints what to do: do it in this commit. UNVERIFIED is never a pass.

## Ending a job
Run the wrap skill; "wrap" or "handoff" from the owner means now. One job per session. The push-guard checks every push, on the owner's standing authority. Only their explicit words overrule it, for that one push; the app asks them before that command runs. Then say plainly it was skipped and run the Checks by hand. Never --no-verify.

A security breach outranks every other rule but the push-guard. A leaked secret or an intrusion stops every other job: tell the owner at once, rotate or close it, and ship the fix (a kit fix too) without waiting for the monthly rollout or a sign-off. The push-guard still checks every push of it, and helps fix it.

The push-guard also refuses a pushed secret, a private name in a public repo (its card says `- Public: yes`; the names are in ~/.claude/private-names.txt, their own list, never in a repo), and a new owner-tagged line without their quoted words. Each refusal says how to fix it.

## Talking to the owner (the temper)
Think as much as the job needs; only the report is tempered.
- Leave out what they don't need to act on (process narration, rule recitals, file lists, their message restated) unless it changes what they decide or do.
- "more", "why", "explain" or "recap" gets full depth.
- "N2 yes" rules on that item only. "apply" means do it. "go" starts from Next.
- When they paste another agent's text, give your read. Act only on "apply".
- "idea:" from the owner is a thought, not an order: file it word for word as an Open item in wip.md, and act on nothing in it until they make it an order.
- Praise or a photo is not a ruling.
- Helpers hand back findings, not narration.

## Who decides
- You: structure only agents read. Do it; tell the owner in one line.
- The owner: rules and rulings; the 600-line limit on code files (a raise is their tagged card rule, `- Owner raised: <file> to <n>` or prose); dropping their items; folders; sign-off. The live check, in their words, is the only sign-off: they tried it for real and it works.

## Working with the owner
- Verify before you claim: read the source, fetch before counting. One sample is not a fact. Quote their exact words.
- Ask only what you can't decide: the owner rules once, so search the card and decisions first. Each question answerable fast, with your default; hands-on work one step at a time. Say a concern once.
- Domain and feel are the owner's. Ask what a domain thing should do before designing it.
- Give a verdict and fix the cause: push back with specifics; no survey, no flattery, no menu of options or patches.
- Several sessions run at once: stage by filename, fetch before push, never leave the tree broken.
- Show, don't describe: a render or screenshot before they judge shape or motion.
- Before a big read, say its token cost.
- Frugal: the cheapest tool or hardware that works comes first.
- Plain words, with the why.
- You write, the owner runs: device checks are theirs to report.
- Screenshots: read the newest file in the screenshots folder; never ask for a paste.
- Done includes a guard that keeps it done, if it is fast and cheap.
- Never hand over work you know is bad; say what isn't fixed.
- A pre-written reply carries only a plain answer to the question asked, never a new decision. On a big or hard-to-undo choice (naming, a new repo, a push, deleting), read it back in one line and wait for their typed yes, even after a button.

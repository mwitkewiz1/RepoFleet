# Adopt one piece

You don't need the whole fleet. Most of the kit works in one repo on its own. Each section below says which files to
copy from `kit/` and the one or two steps that switch it on. Paths on the left are in this repo; copy each to the same
path under your repo (`kit/.claude/house.mjs` goes to `.claude/house.mjs`).

Every piece reads `.claude/names.mjs`, so copy that file every time. Without a `.claude/names.json` you get the plain names.

On Windows, add this line to your repo's `.gitattributes` first, so git never gives the hook scripts CRLF line endings:

```
.githooks/* text eol=lf
```

## The push-guard alone

What you get: every push runs your tests against the commit being pushed, and refuses lost protected lines, stray prose
files, oversized code files, a narrowed Checks line, owner rulings with no quoted words, private names in a public repo
and secret files. The README lists each law, and what the guard is for and isn't.

Copy:
- `kit/.claude/house.mjs`, `kit/.claude/laws.mjs`, `kit/.claude/parse.mjs`, `kit/.claude/names.mjs`
- `kit/.githooks/pre-push`

Then:
```
git config core.hooksPath .githooks
git add --chmod=+x .githooks/pre-push
```

It needs a card, `CLAUDE.md`, with at least these lines:

```markdown
# Your repo

One line on what it is.

## Rules
- Checks: npm test [confirmed 2026-01-31]
- Push: main once Checks pass [confirmed 2026-01-31]
- Named: none

## Where things live
| File | Read when |
|---|---|
```

`- Checks:` is the command that must pass. `- Named:` lists prose files outside the usual homes that are allowed
(`none`, or globs like `notes/*.md`). The usual homes are `CLAUDE.md`, `README.md`, `wip.md`, `wip/<slug>.md`,
`docs/<topic>.md`, `_archive/`, `.claude/rules/<area>.md` and `.claude/skills/<name>/SKILL.md`. Anything else is
refused at push until it moves or the card names it.

For a public repo, add `- Public: yes` under Rules and list private names, one per line, in
`~/.claude/private-names.txt`. That file stays on your machine, never in a repo.

To stop a session getting around it, copy the `permissions` block of `kit/.claude/settings.json` into your repo's
`.claude/settings.json`. It denies `--no-verify`, force pushes and `reset --hard`.

Prove it: commit a file called `notes.md` and push. The push-guard refuses it and says where the note should go.

## The start digest and the temper line

What you get: each session opens with a short digest of the repo (branch, uncommitted files, blocking findings, the
board, what waits on you, last commits). Each prompt gets a line with your local time and how to reply.

Copy `kit/.claude/house.mjs`, `kit/.claude/laws.mjs`, `kit/.claude/parse.mjs` and `kit/.claude/names.mjs`, then copy the `hooks` block of
`kit/.claude/settings.json` into your repo's `.claude/settings.json`. Open a new session to see the digest. Copy
`kit/.claude/compact.mjs` too for the bookmark before compaction (the `PreCompact` hook); without it that hook does nothing.

The digest reads the board, `wip.md`, if there is one. Its sections are `## Next`, `## Needs <owner>`, `## Live check`
and `## Open` (or your own names for them).

## The house rules alone

Copy `kit/.claude/rules/house.md` to `.claude/rules/house.md`. Claude Code loads it in every session. Edit it freely:
it's a starting point, not a contract. The parts most people keep are the table of where each note goes, the rule tags,
and "Talking to the owner".

## The advisory checks at commit

What you get: at each commit, a warning for doc lines that a code change just made false (the stale-check), and for
docs that still say the old value after another doc changed it (doc-agree). They only warn.

Copy `kit/.claude/stale-check.mjs`, `kit/.claude/doc-agree.mjs` and `kit/.claude/names.mjs`. Run them from your own
pre-commit hook:

```
node .claude/stale-check.mjs
node .claude/doc-agree.mjs
```

Or copy `kit/.githooks/pre-commit` along with `house.mjs`, `laws.mjs`, `parse.mjs` and `names.mjs`. It runs the card's `- Commit-check:` first
(that one can refuse), then both checks.

## The doc-keeper

What you get: a scan that finds doc growth (history in a live doc, duplicates, status lines on the wrong page, rulings
outside decisions) and names the home each note belongs in. It reads only; a separate job does the moving.

Copy `kit/.claude/doc-keeper.mjs`, `kit/.claude/doc-keeper-text.mjs`, `kit/.claude/names.mjs` and
`kit/.claude/skills/doc-keeper/`. Run `node .claude/doc-keeper.mjs detect` to see what it finds, or say "doc-keeper" in a
session to run the skill.

## The fleet screen alone

What you get: one screen for all your repos, with or without the kit in them: branch, ahead and behind, uncommitted
files, unpushed branches, safe pulls, and folders the roster doesn't list.

Clone this repo, copy `examples/roster.json` to `roster.json`, list your repos, and run `node fleet.mjs status`. Repos
without the kit show as "no kit"; nothing is installed into them.

## The whole kit in an existing repo

`node fleet.mjs diff <repo>` lists every file the kit would add or change. Decide what the repo's card should say first,
especially its Checks, then copy the files in by hand, set `core.hooksPath`, and run `node .claude/house.mjs check`.
After that, `node fleet.mjs sync <repo>` keeps it in step each month.

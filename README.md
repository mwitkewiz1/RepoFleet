# RepoFleet

A way of working with Claude Code across many repos, by one person who directs the work and doesn't write the code.
It is shared to help, not to show off: take the whole thing, take one piece, or take only the ideas.

It has two parts:

- **The kit** (`kit/`): the same rules and checks in every repo, so each new session starts knowing them and can't
  quietly break them.
- **The fleet tool** (`fleet.mjs`): one screen for every repo you have, and the way the kit gets from here into each
  repo (a pull request you merge, once a month).

Needs Node 24 and git, nothing else. Built on Windows; tested on Linux and Windows on every push.

The kit has run since 14 October 2026 across nine of my own repos. This repo is where it was cut out to share, so
its own history only starts in late November 2026.

## Why it exists

AI sessions forget. Each new session starts cold, and the notes it leaves behind pile up, drift and contradict each
other. Rules get lost in old chat. A session can say a test passed when it didn't, or quietly undo a ruling you made
last week. With one repo you can watch for that. With ten you can't.

Every piece here came from a real miss. Each one moves something that used to depend on a session remembering into a
file, a check or a hook that doesn't forget.

## The ideas

These are worth more than the code. If you take nothing else, take these.

**One home for each kind of note.** A rule lives in the card (`CLAUDE.md`). Your ruling on one area is a row in
`docs/decisions.md`. Open work lives on the board (`wip.md`). History goes in commit messages, never in a doc. Old text
goes to `_archive/` with a pointer left behind. Private data never goes in a repo at all. The full table is in
`kit/.claude/rules/house.md`. When every note has one home, a session knows where to look and where to write, and two
docs can't disagree about the same fact.

**Rules are tagged by where they came from.** `[owner 2026-03-04]` means you said it, and your quoted words are on
record. `[confirmed 2026-03-04]` means you said yes to it. `[check]` means a test enforces it. The push-guard refuses
a new owner-tagged line that comes with no quoted words, so a session doesn't make up a ruling by accident. It can't
tell your words from words a session typed, though, and it takes a `[confirmed]` tag as written.

**Protected lines move word for word.** Tagged rules and decision rows can be moved to a better home or to the archive,
but they can't be reworded away or dropped. The push-guard compares every protected line at the base against the push.

**The reply temper.** A line goes into every prompt with your local time and how to answer: lead with the answer, size
the reply to the question, leave out what you don't need to act on. Long jobs get a one-line plan and a one-line note
at each break. People driving AI get frustrated, and a reply that buries the answer makes it worse.

**The push-guard checks every push, on your standing authority.** It runs the card's Checks against the commit being
pushed, in a tree of its own, so it judges what is leaving and not what happens to be in the folder. It refuses:

- a protected line that vanished
- a commit made on the branch while the push was being checked, which no check has seen
- a prose file outside the card's named set, so stray notes don't pile up
- an area note without `paths:` frontmatter, which would load in every session
- two script lines of the same kind in the card
- a name from your private-names list in a public repo
- a code file pushed past 600 lines, unless a card rule tagged as yours raises it
- a Checks line made narrower or swapped out (the test files it runs are judged as pushed, so an edited test runs
  edited)
- a new owner-tagged line with no quoted words, in the line or in a pushed commit's message
- a signing key, certificate or env file

Each refusal says how to fix it. Only your own explicit words skip it, for one push. The kit's settings deny
`--no-verify`, force pushes and `reset --hard`.

**What the guard is for, and what it isn't.** It catches drift and honest mistakes: a session that forgets a rule, drops
a protected line or narrows the Checks. It doesn't stop a session set on getting past it. A session you sign in with
your own GitHub login, in auto mode, runs as you, so it can edit the guard's own files or the tests it runs. Nobody has
to work that way. If you're there to approve each step, or your repo is small, you don't need it, and a small repo runs
fine on one `.md` file of notes until it outgrows it; that is where this kit started. I sign sessions in and run them in
auto mode, through resumed sessions and night runs, because it's the fastest way to move a large system, and the
bigger it gets the faster it can fall. That's why the checks are here. Leaving that gap open is my choice for now, not
an oversight. Signing an agent in to my account is my consent to the work it does in my name. The safeguard I
wanted is that I read the words and type my yes, instead of clicking OK on a prompt I skimmed. A sign-off key or a
separate approval account would close the gap, but I'd find a way to make it tedious and click through it, which is
the habit this is meant to break. If you want a hard stop, that's where to build it: an approval only you can give,
checked by GitHub rather than by your laptop.

**Bring your own law checker.** The kit's laws are general. A repo with laws of its own runs its own checker through
the card's `- Checks:` line at push and `- Commit-check:` at commit, and the push-guard never lets those lines get
weaker.

**Advisory checks at commit.** The stale-check names doc lines that a code change just made false. The doc-agree check
names docs that still say the old value when one doc changes it. Both only warn, and each warning says what to do.

**The doc-keeper files growth as its own job.** Working sessions file a note and move on; they never trim. When the
start digest shows growth, a separate job moves each note to its home and keeps every fact.

**One kit, rolled out once a month.** The kit changes in one place (`kit/` here). On the 1st, `node fleet.mjs sync
<repo>` opens a pull request in each repo, and you merge it; nothing is pushed to any repo's main. Betas and hotfixes go
out only on your word.

**A bookmark before compaction.** When a long session compacts, a hook tells the summary what to keep (the job, its
next step, your rulings in your own words, open questions) and saves a bookmark of the branch, the uncommitted files
and your last prompts. The session reads it straight after; it is never committed.

**Sign-off is a real-world check.** The board has a section for work waiting on you to try it for real. Only you saying
it works counts as done. The self tests prove the code; only you can prove it does what you wanted.

**Night mode.** After your night hours start, a session takes its own defaults, works on its own branch in its own
worktree, never pushes main, and leaves a morning report that leads with the answers.

**A seen-to-fail self test.** `node kit/.claude/house.mjs prove` plants one break per law and per detector in a temp repo
and checks each is caught, and that clean work passes. `node fleet.mjs prove` does the same for the fleet tool. Neither
touches your real repos.

## Your own names

Everything installs with plain names: fleet, kit, push-guard, doc-keeper, stale-check, doc-agree, hooks, night mode,
Live check. Your first job is picking your own, if you want to. Open a session in this folder and say **"name my
fleet"**: the `name-your-fleet` skill walks you through it and writes `names.json`. Every message, heading and tag reads
your names from there. File names and commands stay plain, so a kit update never fights your names.

The names I use, and where each came from, are in [docs/where-my-names-came-from.md](docs/where-my-names-came-from.md),
as ideas.

## Install

1. Clone this repo next to your other repos, for example `C:\Dev\RepoFleet`.
2. Copy `examples/roster.json` to `roster.json` and list your repos. Paths are relative to the roster file.
3. Open Claude Code in this folder and say "name my fleet" (or skip it and keep the plain names).
4. `node fleet.mjs status` shows the whole fleet.
5. `node fleet.mjs prove` and `node kit/.claude/house.mjs prove` show the tools work on your machine.
6. `node fleet.mjs skill` copies the `/fleet` skill into your personal skills, so any session can check the fleet.
7. Optional: the user-level hooks, so a session started outside any repo still gets the fleet and the temper line.
   In `~/.claude/settings.json`:

   ```json
   "hooks": {
     "SessionStart": [{ "hooks": [{ "type": "command", "command": "node \"C:/Dev/RepoFleet/fleet.mjs\" bridge", "timeout": 30 }] }],
     "UserPromptSubmit": [{ "hooks": [{ "type": "command", "command": "node \"C:/Dev/RepoFleet/fleet.mjs\" prompt", "timeout": 30 }] }]
   }
   ```

`node fleet.mjs sync` opens its pull request with the GitHub CLI (`gh`) if you have it; without it, sync pushes the
branch and prints a link to open the PR yourself.

A brand-new repo gets the kit at birth: `node fleet.mjs new <Name> --role "what it is"`. An existing repo's first install
is its own job, with your rulings first: look at what `node fleet.mjs diff <repo>` would change, decide what its card
should say, then install.

Don't want all of it? [docs/adopt-one-piece.md](docs/adopt-one-piece.md) shows how to take the push-guard, the
digest or the house rules on their own.

## What's where

| Path | What it is |
|---|---|
| `kit/.claude/house.mjs` | the kit's core: start digest, prompt line, pre-commit, push-guard, check, prove |
| `kit/.claude/laws.mjs` | the push-guard's laws, each one a function house.mjs runs |
| `kit/.claude/parse.mjs` | the readers house.mjs and laws.mjs share: git, trees, units, the card |
| `kit/.claude/doc-keeper.mjs` | finds doc growth and names each note's home |
| `kit/.claude/compact.mjs` | the bookmark before compaction, saved by house.mjs compact |
| `kit/.claude/stale-check.mjs`, `doc-agree.mjs` | the advisory checks at commit |
| `kit/.claude/names.mjs` | reads `names.json`; the plain defaults |
| `kit/.claude/rules/house.md` | the house rules every session reads |
| `kit/.claude/skills/` | wrap, handoff, doc-keeper, night |
| `kit/.githooks/` | pre-commit and pre-push, both one line into house.mjs |
| `fleet.mjs` and `fleet-*.mjs` | the fleet tool; its header lists every mode |
| `skills/fleet/` | the `/fleet` skill |
| `.claude/skills/name-your-fleet/` | the first-task skill |
| `examples/` | a roster, a card and two names files |

## Who made it

Matthew W and [Claude Code](https://claude.com/claude-code), together. I'm not a programmer. I direct, and Claude
writes and runs the code. The design came out of that back and forth, and so did every check in it. The same way of
working took one of my apps from a Windows Unity project to iOS and onto the App Store:
[BoltSense](https://mwitkewiz1.github.io/boltsense-site/).

MIT license.

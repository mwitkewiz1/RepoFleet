# RepoFleet

A way of working with Claude Code across many repos, by one person who directs the work and doesn't write the code.
It is shared to help, not to show off: take the whole thing, take one piece, or take only the ideas.

It has two parts:

- **The kit** (`kit/`): the same rules, hooks and checks in every repo. A start digest when a session opens, a pre-commit
  check, a pre-push guard, a doc-keeper, and a short house rulebook every session reads.
- **The fleet tool** (`fleet.mjs`): one screen for every repo you have, and the way the kit gets from here into each
  repo (a pull request you merge, once a month).

Node 24 and git. No dependencies, nothing to install from npm. The GitHub CLI (`gh`) is optional: `node fleet.mjs sync`
uses it to open that pull request; without it, sync pushes the branch and prints a link to open the PR yourself. Built
and run on Windows; the self tests run on Linux and Windows on every push (.github/workflows/checks.yml).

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
record. `[confirmed 2026-03-04]` means you said yes to it. `[check]` means a test enforces it. A session can't invent
a ruling: the push-guard refuses a new owner-tagged line unless the owner's quoted words come with it.

**Protected lines move word for word.** Tagged rules and decision rows can be moved to a better home or to the archive,
but they can't be reworded away or dropped. The push-guard compares every protected line at the base against the push.

**The reply temper.** A line goes into every prompt with your local time and how to answer: lead with the answer, size
the reply to the question, leave out what you don't need to act on. Long jobs get a one-line plan and a one-line note
at each break. People driving AI get frustrated, and a reply that buries the answer makes it worse.

**The push-guard checks every push, on your standing authority.** It runs the card's Checks against the commit being
pushed, in a tree of its own, so it judges what is leaving and not what happens to be in the folder. It refuses:

- a protected line that vanished (B5)
- a prose file outside the card's named set, so stray notes don't pile up (B3)
- an area note without `paths:` frontmatter, which would load in every session (B4)
- two script lines of the same kind in the card (B6)
- a name from your private-names list in a public repo (B7)
- a code file pushed past 600 lines, unless the card raises it in your words (B8)
- a Checks line made narrower, so a session can't weaken the tests to get a push through (B9)
- a new owner-tagged line without the owner's words (B10)
- a signing key, certificate or env file (B11)

Each refusal says how to fix it. Only your own explicit words skip it, for one push. The kit's settings deny
`--no-verify`, force pushes and `reset --hard`.

**Bring your own law checker.** The kit's laws are general. A repo with laws of its own runs its own checker through
the card's `- Checks:` line at push and `- Commit-check:` at commit, and the push-guard never lets those lines get
weaker. Mine is Dredd, which checks one app's own law. Several of the push-guard's laws, and both checks at commit,
started as lessons from it.

**Advisory checks at commit.** The stale-check names doc lines that a code change just made false. The doc-agree check
names docs that still say the old value when one doc changes it. Both only warn, and each warning says what to do.

**The doc-keeper files growth as its own job.** Working sessions file a note and move on; they never trim. When the
start digest shows growth, a separate job moves each note to its home and keeps every fact.

**One kit, rolled out once a month.** The kit changes in one place (`kit/` here). On the 1st, `node fleet.mjs sync
<repo>` opens a pull request in each repo, and you merge it. Before the 1st, a pre-release goes to one repo at a time as a
beta, on your word. A bug between rollouts goes out as a hotfix only when you sign it off. Nothing is pushed to any
repo's main.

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

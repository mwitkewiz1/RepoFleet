---
name: name-your-fleet
description: Pick the owner's own names for the fleet's pieces and write names.json. Use when the owner says "name my fleet", "name your fleet", /name-your-fleet, "rename the pieces", or asks how to use their own names for the fleet, the kit, the push-guard or the doc-keeper. It's meant as the first task after install. Asks one question at a time, each with a default, reads the whole set back, writes names.json beside fleet.mjs only on their typed yes, then proves the tools under the new names.
---

# name-your-fleet: your names for the pieces

The kit installs with plain names. This job gives every piece the owner's own name, if they want one. Names change
words only: every message, heading, tag and digest line. File names, commands, modes and folders stay plain, so a kit
update never fights them.

1. **See what's there.** Read `names.json` beside `fleet.mjs` if it exists (these are the current names), and the
   `DEFAULTS` in `kit/.claude/names.mjs` (the keys and plain names). Have `docs/where-my-names-came-from.md` ready: it is
   one person's set with where each came from, as ideas. Offer it; don't push it.

2. **Ask one question at a time**, each with your default, so a plain "yes" or "default" keeps it moving. "Plain for
   the rest" ends the questions and keeps every remaining default.
   - **owner**: how sessions name them ("Needs Sam", "Reply temper for Sam"). Default: Owner.
   - **tag**: the tag on rules in their own quoted words, `[sam 2026-01-31]`. Default: the owner's name in lower case.
     Say plainly: pick it once. Tagged lines are protected, so they can't be reworded later; a new tag would leave every
     old rule reading as untagged.
   - **timezone**: an IANA zone. Default: this machine's, from
     `node -e "console.log(Intl.DateTimeFormat().resolvedOptions().timeZone)"`.
   - **city**: the label printed with the time. Default: the zone's last part.
   - **nightFrom / nightTo**: night-mode hours on that clock. Default: 23 to 5.
   - **pieces**, one at a time, with the plain name, what it does, and the reference idea:
     fleet (the fleet tool), kit (the shared rules and checks), pushGuard (the pre-push check), docKeeper (files doc
     growth), staleCheck (doc lines a code change made false), docAgree (docs that disagree on a value), hooks (the
     user-level hooks), night (unattended work), liveCheck (the board section for the owner's real-world check).
   Names that start with "the" read well mid-sentence ("the Cooler is off"); the kit capitalizes them at a sentence
   start. Two pieces can't share a name. The owner's name and liveCheck become board headings (`## Needs Sam`,
   `## Field test`).

3. **Read the whole set back in one line** and wait for their typed yes. A button is not enough: naming is theirs.

4. **Write `names.json`** beside `fleet.mjs`, in the shape of `examples/names-matthew.json`. Leave out keys that keep
   their plain name.

5. **Prove it.** `node kit/.claude/house.mjs prove --names names.json` and `node fleet.mjs prove --names names.json`.
   Both must pass. If one fails, show the failing lines, fix the names (an odd character, a clash), and run both again.

6. **Say where the names reach**, in two lines:
   - A new repo gets them at birth (`node fleet.mjs new`). A kit repo without its own `.claude/names.json` gets them on
     its next sync.
   - A repo with its own `.claude/names.json` keeps it. To bring it the new names, copy the file in and rename its board
     headings to match, on the owner's yes, in that repo's own job.

Don't commit or push here unless the owner asks. If this folder is a public repo, `names.json` goes public with it:
check that no name in it is private.

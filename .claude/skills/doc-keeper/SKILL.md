---
name: doc-keeper
description: File the docs' growth in this repo, one note to one home. Use when the owner says "doc-keeper", "tidy the docs", /doc-keeper, or the owner's own name for it (the start digest's "Names:" line maps it, e.g. "the Borg = doc-keeper"); as the night job when night mode is on and no other job was named; or in a session with no job named when the digest shows doc-keeper work. Never inside another job, never after a wrap. Moves each note to its one home, keeps every fact, runs the checks, commits "doc-keeper: ...", and replies in the house temper.
---

# doc-keeper: file the growth

Docs grow while work happens; that is fine. This job puts the growth where it belongs.
It is its own job, never run inside another. Every fact stays; only its place changes.
It files: history to git or _archive word for word, duplicates to one home, status to the board, rulings to decisions, gotchas to area notes, stale names fixed or asked, broad files split by topic. Protected lines move, never vanish.
A card line `Skip: <folder/> <file>` keeps data folders and the owner's own files out of its reach. `- Board: sections` keeps a board in its own shape: the digest lists its headings, and neither the checks nor the doc-keeper reshape it.

1. **Find the work.** `node .claude/doc-keeper.mjs detect --deep`. Each note names a file, a line and
   its home. Nothing found: say so in a line and stop. Check `git status` too: a file another
   session has uncommitted changes in is theirs; leave it.

2. **Take one bite at a time.** Biggest file first, one file or one kind of note per pass, one
   commit each. Whatever is left waits for the next run.

3. **Move each note to its home**, per the table in house.md. The kinds the table doesn't name:
   - history (a log section, a done mark, a dated event, a was/now line, struck words): delete
     the marker, the date or the struck words, never the fact it sits on, since git keeps them;
     if it's worth keeping, move it word for word to `_archive/YYYY-MM-<topic>.md` and leave a
     pointer;
   - a line with the owner's words or attribution is a ruling, never history: it goes to a
     decisions row word for word;
   - the board: a done item goes (the owner's words in it go to decisions first); a done step
     inside an open item goes and the item stays;
   - a duplicate: keep the copy in its home, a pointer everywhere else;
   - a dead name: check the code and `git log`, then fix it, or ask the owner once;
   - a split: the named section or topic becomes its own docs/ file, listed in the card's
     "Where things live".
   Never touch a file the card lists under `Skip:`.

4. **Keep every fact.** Never delete a live fact. Never change what an owner-tagged or
   [confirmed] line means; protected lines move word for word and never vanish.

5. **Ask only what only the owner can rule on** (a ruling, a feel call, dropping their item).
   Each question answerable fast, with your default; it goes in the board's Needs section. A
   note about many board items is one question, never one per item. Decide everything else yourself.

6. **Check.** Run the card's `Checks:` command, then `node .claude/house.mjs check`. Fix what
   this job caused. Run detect again to see what's left.

7. **Commit by filename.** Subject starts `doc-keeper: filed <what>`, then a `Why:` line and
   the attribution line the session gives you. If nothing needed moving, still mark the review:
   `git commit --allow-empty` with the subject `doc-keeper: reviewed growth, nothing to move` and a
   `Why:` line, so growth counts from here. Push as the card's `Push:` line says; night mode
   follows the night skill and never pushes main.

8. **Reply in the temper** (house.md): what moved where, and anything that needs the owner.

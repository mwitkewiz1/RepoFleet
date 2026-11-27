---
name: fleet
description: Fleet check across every repo in the roster, from any folder on this machine. Use when the owner types /fleet or says "fleet check", "how's the fleet", their own name for the fleet tool, or asks what's waiting on them across their repos. Runs node {{FLEET}}/fleet.mjs status, names each repo's Needs items, and answers in the house temper. It reads; sync, new, pulls and deletes run only on the owner's word.
---

# fleet: the fleet check

What waits on the owner across the fleet, in a few lines. This job reads; it changes nothing on its own.
The tool lives in {{FLEET}} (`node fleet.mjs skill` wrote the real folder here). Its names.json holds the
owner's name and their names for each piece; the status prints them, so use the words it prints.

1. **Run the status.** `node {{FLEET}}/fleet.mjs status`. It fetches every repo, so it can take
   half a minute. If the owner wants it fast, add `--no-fetch` and say it wasn't fetched. If node or the file
   is missing, say so in a line and stop.

2. **Gather what needs the owner.** Two places:
   - the **Needs you** list at the bottom: fleet facts the tool computed (commits on no remote, kits behind
     the source, safe pulls, copies at risk, folders not in the roster);
   - each repo line's **Needs <owner>: N**: items on that repo's own board. For each repo with N above 0,
     read only that section of its `wip.md` (the path is in {{FLEET}}/roster.json) so you can name each
     item by its id and what it asks.

3. **Reply in the temper** ({{FLEET}}/kit/.claude/rules/house.md, "Talking to the owner", if it isn't
   loaded). Lead with the answer: how many things wait on the owner and how many are ready on their word, or
   "Nothing needs you." If they asked about a time ("tonight", "before bed"), answer that too. Then three
   groups, one line per item, plain words; leave out a group with nothing in it:
   - **Waiting on you**: what only the owner can answer. Keep-or-drop calls on work that lives in one place
     only (commits on no remote, a file only in a copy, uncommitted files in a disposable worktree) come first,
     since that work is lost if a folder goes; then each repo's Needs items. Each line ends with your default.
   - **Ready on your word**: what you'd do on their yes: safe pulls (say what each brings in, step 5), kit
     syncs (a pull request the owner merges), roster entries for folders not in the roster. Each line gives the command.
   - **On hold**: frozen repos, one line each that says why, and folders not on this machine.
   Several lines for one repo go together. No repo table, no file list, no rule recital: the full screen is for "more".

4. **Act only on the owner's word**, one line at a time:
   - a safe pull: `git -C <path> pull --ff-only`;
   - a kit sync: `node {{FLEET}}/fleet.mjs sync <repo>` opens a pull request; merging it is the owner's;
   - deleting a folder, dropping a branch or making a new repo: the read-back in house.md ("A pre-written reply...").
   Never sync or install into a repo the status calls frozen, public or personal. Never push to any repo's main.

5. **One repo asked about:** give its line from the status, and if its kit is off,
   `node {{FLEET}}/fleet.mjs diff <repo>`. For a pull, say what it brings in: read
   `git -C <path> log --oneline HEAD..@{u}` and tell the owner in plain words what the commits change, not their hashes.

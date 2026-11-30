# RepoFleet

A house kit for Claude Code repos (kit/) and a fleet tool that keeps every repo in step with it (fleet*.mjs), shared
publicly under MIT. This repo runs its own kit: .claude/ and .githooks/ are a copy of kit/.
Matthew directs; Claude writes and runs it.

## Rules
- Public: yes
- The kit changes only in kit/. .claude/ and .githooks/ are a copy of it: a change to kit/ is copied in, in the same
  commit. Starfleet's orders/ never come here. [confirmed 2026-11-26]
- Checks: node fleet.mjs prove && node kit/.claude/house.mjs prove [confirmed 2026-11-26]
- Push: main once Checks pass [confirmed 2026-11-26]
- Named: kit/**, skills/fleet/SKILL.md, examples/CLAUDE.md
- Skip: kit/

## Where things live
| File | Read when |
|---|---|
| README.md | you need what RepoFleet is and how to install it, as a reader sees it |
| kit/ | you change the kit: .claude/ (house.mjs, laws.mjs, parse.mjs, compact.mjs, doc-keeper.mjs, prove.mjs, rules/house.md, skills/, settings.json), .githooks/, gitattributes; then copy each changed file into this repo's .claude/ and .githooks/ |
| fleet.mjs | you run or change the fleet tool; its header lists the modes, fleet-sync.mjs holds sync, fleet-new.mjs new, fleet-bridge.mjs the user-level hooks, fleet-trial.mjs the trial, fleet-prove.mjs the self test |
| skills/fleet/ | you change /fleet, the fleet check a user copies into their personal skills |
| .claude/skills/name-your-fleet/ | you change the job that picks a user's own names for the pieces |
| examples/ | you change the sample card, the sample roster or a names set |
| docs/adopt-one-piece.md | a reader wants one piece of the kit without the fleet |
| docs/where-my-names-came-from.md | you change the names page |
| docs/security.md | you change how a security hole is reported (GitHub reads it as the repo's security policy) |

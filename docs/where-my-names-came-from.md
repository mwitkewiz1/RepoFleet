# Where my names came from

The kit installs with plain names. These are the ones I use in my own fleet, offered as ideas. In my words: "i would
like to encourage people to use names they can easily identify. this is an important part of consitently working with
ai." Copy mine or pick your own: say "name my fleet" in a session here. Mine are in `examples/names-matthew.json`.

| Plain name | My name | Where it came from, in my words |
|---|---|---|
| fleet | Starfleet | Star Trek. It was born in one message (2026-10-14): "I think we need something of an assimilation. We have a python dredd, a python historian.. do we need a python Borg or Starfleet Command? Or both. Right now it's a kobyashi maru and I'm James Kirk". The next night: "who would have thought borg and starfleet could get along? seven of nine excluded lol." |
| kit | orders | "the bridge and orders do come from star trek - or rather starfleet command structure - it is expected outcome from asking for a starfleet style infrastructure imo. totally intentional." |
| hooks | the bridge | "the bridge and orders do come from star trek - or rather starfleet command structure - it is expected outcome from asking for a starfleet style infrastructure imo. totally intentional." |
| push-guard | the Cooler | "homage to patrick swayze's roadhouse" |
| doc-keeper | the Borg | "assimilate". Resistance is futile. |
| your repo's own law checker | Dredd | "judge dredd, "i am the law"" |
| stale-check | the Historian | "the historian keeps file history from going stale, it is counterpart to the librarian that organizes and keeps the files that is counterpart with dredd essentially. their names are more boring but it is better than a default name." |
| doc-agree | the Librarian | "the librarian is a name of my own invention, nothing inspired it but me.. the end." |
| the reply line in every prompt | the temper | "the temper is because ai is often frustrating and needs some level of adaptability for the emotional people driving it." Where it started, the same day as Starfleet: "sometimes Claude tends to overwhelm my human capacity to ingest information.. so more importantly than a word limit perhaps a "temper" on how much I'm really asking for and limiting or omitting the obligatory information it has to follow unless completely relevant. I don't want to limit thought capacity of an ai, I do want to limit the amount of feedback to a digestible format." |
| night mode | night mode | "night mode was spawned from the "Night Agent" series on Netflix. I always started sessions with "you are the night agent, xxx is your mission" and it was fun to see what could be uncovered in sandbox mode." |
| Live check | On the floor | "works on the floor = glass pass = same thing, its a rea life live verification of your end goals." |
| roster | roster | "roster holds no special purpose its a roster." |
| card | card | "the card is also something i didn't pick but its been used for forever now i forget its origin." |

## Dredd: the idea, in BoltSense and in the fleet

In my words: "dredd has been elite and geniune, but also dredged up the need for the historian."

**The idea.** A rule nobody enforces is only a suggestion. So every rule a project's documents state as law gets a
check that can fail, run on its own every time, and nobody can quietly switch off.

**In BoltSense**, Dredd is that check for one app's law. It's a Python script that reads the project's law documents and
checks the repo against them, read-only. It reports three kinds of finding:
- VIOLATION: the law is broken right now. The run fails.
- GATE: debt I approved, with a named due date. Fine today, wrong at launch.
- DRIFT: the law is right but a doc's claim about the repo is wrong. Agents trusting a wrong doc cost me days, so this
  class matters most.

It runs at every commit from a git hook and again at every push. A check that can't run says the commit is
"unverified", never that it passed. Changing Dredd is a constitutional amendment, numbered, and made only on my word. A
separate falsifier plants one break per check and shows each one is caught. That's how you know the checker itself works.

**In the fleet**, Dredd's seat is every repo's own law checker, and the push-guard holds the door for it:
- The card's `- Checks:` line runs at every push, against the commit being pushed. `- Commit-check:` runs at every
  commit. A repo with its own Dredd puts it on those lines, which is exactly how BoltSense's Dredd runs under the kit.
- The push-guard refuses any push that makes `- Checks:` weaker (B9), so the law can't be quietly unloaded.
- Several of Dredd's own laws became push-guard laws for every repo. The owner-words law (B10) started as Dredd's P6.
  Exemptions print every run, and the record says who last changed the checker.
- The kit's self test plants one break per law, the way Dredd's falsifier does, and `node fleet.mjs trial <repo>` does it
  on a real repo's tree.
- The Historian (stale-check) and the Librarian (doc-agree) came from what Dredd couldn't see: a doc line left false by
  a code change, and two docs that disagree.

If you have a law checker of your own, that is its seat.

Your names go in `names.json`. File names, commands and folders stay plain, so a kit update never fights your names.

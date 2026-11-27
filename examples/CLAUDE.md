# Bakery

A web app for a made-up bakery: customers order ahead, the counter sees the queue. Plain HTML and JavaScript, no build.
The owner directs; Claude writes and runs it.

## Rules
- Prices are never hard-coded; they come from prices.json, which the owner edits by hand. "the counter changes prices
  every week and I don't want a code change for that" [owner 2026-01-12]
- An order once paid is never deleted, only marked refunded. [confirmed 2026-01-20]
- Every page works on a phone at 375 pixels wide. [check tests/phone-width.test.mjs]
- Ask before adding any library. [confirmed 2026-02-03]
- Checks: node --test tests/ [confirmed 2026-01-12]
- Push: main once Checks pass [confirmed 2026-01-12]
- Named: none
- Skip: data/

## Where things live
| File | Read when |
|---|---|
| wip.md | the digest shows its Next, Needs and Open; open it to work an item |
| wip/ | an item's long brief |
| docs/decisions.md | you need the owner's rulings on an area: grep by area |
| docs/counter-setup.md | you set up the counter tablet, or the owner asks how |
| app/ | you change the app; each area's gotchas load by themselves when you touch it |
| _archive/ | the owner asks why a rule used to read differently |

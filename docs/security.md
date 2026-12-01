# Security

RepoFleet's kit is made of guards: a pre-commit check, a pre-push guard and session hooks that refuse work which breaks
a repo's rules. A way to get past one of them without being refused counts as a security hole here, the same as a way
to make the fleet tool run something or touch a repo it shouldn't. The limits the README names under "What the guard
is for, and what it isn't" are known and chosen, so they aren't holes: a session with your login editing the guard or
the tests it runs.

## Reporting a hole

Please report it privately, not in a public issue: use **Report a vulnerability** under this repo's
[Security tab](https://github.com/mwitkewiz1/RepoFleet/security/advisories/new). Say which guard or command it is,
what you ran, and what got through.

This is one person's project, so there is no fixed response time, but a report on a guard is read before anything
else. A fix goes into `kit/` and reaches other repos through the next `node fleet.mjs sync`.

## Supported versions

Only the latest commit on `main`. An older copy of the kit in one of your repos is fixed by syncing it to the latest.

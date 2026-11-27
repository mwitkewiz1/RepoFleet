// fleet-new.mjs: node fleet.mjs new <Name> --role "<one line>" [--path <dir>] [--github owner/name] [--public].
// Gives a brand-new repo the kit at birth and adds its roster entry, so no new repo depends on a session remembering.
// It writes the source's kit (and the fleet's names.json), a starter card and board, turns the push-guard on, and makes
// one local commit there; it never pushes. Then it adds the entry to roster.json and commits that file alone. A repo with
// a card, a board, a kit or a first commit older than a week is not brand-new: its first install is a migration job,
// with the owner's rulings first.
import fs from 'node:fs';
import path from 'node:path';
import { FL, HERE, N, PG, applyPlan, clip, git, lf, now, sourceKit, plan, run, samePath, verOf } from './fleet.mjs';

const say = s => console.log(s);
const stop = (s, code = 1) => { say(`new: ${s}`); return code; };
const NEW_DAYS = 7;
const github = url => { const m = /github\.com[:/]+([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(url || ''); return m ? `${m[1]}/${m[2]}` : null; };

export function starterCard(name, role, date, pub) {
  return [`# ${name}`, '', role, `${N.owner} directs; Claude writes it.`, '', '## Rules',
    `- Checks: node .claude/house.mjs check [proposed ${date}]`, `- Push: main once Checks pass [proposed ${date}]`, '- Named: none',
    ...(pub ? ['- Public: yes'] : []), '',
    '## Where things live', '| File | Read when |', '|---|---|', '| wip.md | the digest shows its Next, Needs and Open; open it to work an item |', ''].join('\n');
}
export function starterBoard(date) {
  return ['# wip.md — the board', '', 'Open work only. Done items are deleted (git keeps them).', '', '## Next', '',
    `## ${N.needs}`,
    `- N1 Card rules: the starter rules in CLAUDE.md are tagged [proposed]; say "N1 yes" (or what to change) → [confirmed] tags — default: none confirmed until you say [${date}]`,
    '', `## ${N.pieces.liveCheck}`, '', '## Open', ''].join('\n');
}

export function born(roster, name, o = {}) {
  if (!name || !/^[A-Za-z0-9][\w.-]*$/.test(name)) return stop('usage: node fleet.mjs new <Name> --role "<one line>" [--path <dir>] [--github owner/name] [--public]', 2);
  if (!o.role?.trim()) return stop(`name what ${name} is: --role "<one line>" (it goes in the roster and the card).`, 2);
  if (roster.find(name)) return stop(`refused: ${name} is already in the roster (${roster.file}).`);
  const home = roster.fleet.find(e => samePath(e.path, HERE));
  const dir = path.resolve(o.path ?? path.join(path.dirname(home ? home.path : HERE), name));
  if (roster.fleet.some(e => samePath(e.path, dir))) return stop(`refused: ${dir} is already in the roster.`);
  const kit = sourceKit(), ver = verOf(kit), date = now().split(' ')[1];
  if (!ver) return stop('kit/.claude/house.mjs has no KIT line with a version.');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  if (git(dir, 'rev-parse', '--show-toplevel') == null || !samePath(git(dir, 'rev-parse', '--show-toplevel'), dir)) {
    if (fs.readdirSync(dir).length) return stop(`refused: ${dir} has files but is not a git repo of its own; git init it (or empty it) first.`);
    const i = run('git', ['init', '-q', '--initial-branch=main'], dir);
    if (!i.ok) return stop(`git init failed: ${clip(lf(i.err).trim(), 200)}`);
  }
  const first = git(dir, 'log', '--max-parents=0', '--format=%ct', '-1');
  const have = ['CLAUDE.md', 'wip.md', '.claude/house.mjs'].filter(f => fs.existsSync(path.join(dir, f)));
  const migrate = `A first install into an existing repo is its own migration job, with ${N.owner}'s rulings first.`;
  if (have.length) return stop(`refused: ${name} already has ${have.join(', ')}, so it is not brand-new. ${migrate}`);
  if (first && Date.now() / 1000 - +first > NEW_DAYS * 86400) return stop(`refused: ${name}'s first commit is over ${NEW_DAYS} days old, so it is not brand-new. ${migrate}`);

  // git commit takes the whole index, so anything already staged would ride into the kit commit.
  const staged = git(dir, 'diff', '--cached', '--name-only');
  if (staged) return stop(`refused: ${dir} has staged changes (${clip(staged.split('\n').join(', '), 120)}); commit or unstage them first. Nothing was written.`);
  const todo = plan(dir);
  applyPlan(dir, todo);
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), starterCard(name, o.role.trim(), date, !!o.public));
  fs.writeFileSync(path.join(dir, 'wip.md'), starterBoard(date));
  const files = [...new Set([...todo.map(t => t.rel), 'CLAUDE.md', 'wip.md'])];
  for (const t of todo) say(`  ${t.rel} ${t.why}`);
  say('  CLAUDE.md the starter card; wip.md the starter board');
  if (git(dir, 'config', 'core.hooksPath', '.githooks') === null) return stop(`could not set core.hooksPath in ${dir}; the files are written, nothing committed.`);
  const h = run(process.execPath, [path.join('.claude', 'house.mjs'), 'check'], dir);
  if (!h.ok) return stop(`house check found blocking lines in the new repo; the files are written, nothing committed:\n${lf(h.out + h.err).trim()}`);
  let add = run('git', ['add', '--', ...files], dir);
  for (const t of todo.filter(t => t.exec)) if (add.ok) add = run('git', ['add', '--chmod=+x', '--', t.rel], dir);
  if (!add.ok) return stop(`git add failed: ${clip(lf(add.err).trim(), 300)}`);
  const why = `Why: every repo in the fleet carries the kit from its first day; node fleet.mjs new gives it, so no new repo depends on a session remembering.`;
  const cm = run('git', ['commit', '-q', '-F', '-'], dir, { input: `house ${ver}: the kit at birth\n\nFiles: ${files.join(', ')}.\n\n${why}\n` });
  if (!cm.ok) return stop(`git commit failed in ${dir}: ${clip(lf(cm.out + cm.err).trim(), 300)}`);
  say(`new: ${name} has ${kit}, ${PG} is on, and one local commit holds it (not pushed).`);

  const gh = o.github ?? github(git(dir, 'remote', 'get-url', 'origin'));
  const entry = { name, path: dir.replace(/\\/g, '/'), github: gh ?? null, kind: 'repo', role: o.role.trim(), state: 'active', kit: true, ...(o.public ? { public: true } : {}) };
  const j = JSON.parse(lf(fs.readFileSync(roster.file, 'utf8')).replace(/^﻿/, ''));
  const rosterDir = path.dirname(roster.file), top = git(rosterDir, 'rev-parse', '--show-toplevel');
  const clean = top && run('git', ['diff', '--quiet', 'HEAD', '--', roster.file], rosterDir).ok;
  j.fleet.push(entry);
  fs.writeFileSync(roster.file, JSON.stringify(j, null, 2) + '\n');
  if (!clean) say(`new: added ${name} to ${roster.file}; ${top ? 'it had other uncommitted edits, so commit it yourself' : 'it is not in a git repo'}.`);
  else {
    const rc = run('git', ['commit', '-q', '-m', `roster: ${name}, ${clip(o.role.trim(), 60)}\n\nWhy: node fleet.mjs new ${name} gave it the kit at birth.`, '--', roster.file], rosterDir);
    say(rc.ok ? `new: added ${name} to the roster and committed roster.json alone.` : `new: added ${name} to the roster; the commit failed (${clip(lf(rc.err).trim(), 160)}), so commit it yourself.`);
  }
  say(`Next: push ${name} (${PG} checks it)${gh ? '' : ' once it has a GitHub remote, then add github to its roster entry'}; push ${FL} for the roster.`);
  return 0;
}

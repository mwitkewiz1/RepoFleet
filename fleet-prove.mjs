// fleet-prove.mjs: node fleet.mjs prove [--names <file>]. The fleet tool's seen-to-fail self test, in temp dirs only:
// bare remotes, clones and a fake roster pointed at them, never the real fleet. Each case prints PASS or FAIL; any FAIL
// exits 1. It runs a snapshot of the tool (its modules and kit/) copied into the temp dir, so an edit to the kit mid-run
// can't split the test; the sync cases send that snapshot's kit, and so also run its house prove. --names runs every
// case under that names.json (the snapshot's own), so a custom set of names is proven too; without it, the plain names.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ENV, HERE, IGNORE, KIT_SRC, applyPlan, clip, exec, kitFiles, lf, sourceKit, plan, verOf } from './fleet.mjs';
import { DEFAULTS, esc, names } from './kit/.claude/names.mjs';
import { spawnSync } from 'node:child_process';

const norm = s => String(s).replace(/\s+/g, ' ').trim();
function run(cmd, args, cwd, o = {}) {
  const r = spawnSync(cmd, args, { cwd, input: o.input, env: o.env, encoding: 'utf8', maxBuffer: 1 << 30, windowsHide: true });
  return { ok: r.status === 0, code: r.status, out: r.stdout ?? '', err: (r.stderr ?? '') + (r.error ? r.error.message : '') };
}

export async function prove(namesFile) {
  const t0 = Date.now(), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fleet-prove-'));
  const env = { ...ENV, GIT_AUTHOR_NAME: 'fleet prove', GIT_AUTHOR_EMAIL: 'prove@example.invalid',
    GIT_COMMITTER_NAME: 'fleet prove', GIT_COMMITTER_EMAIL: 'prove@example.invalid', FLEET_TODAY: '2026-12-01' };
  const fleet = path.join(tmp, 'fleet'), remotes = path.join(tmp, 'remotes'), rosterFile = path.join(tmp, 'roster.json');
  const P = n => path.join(fleet, n), R = n => path.join(remotes, `${n}.git`);
  const g = (cwd, ...a) => { const r = run('git', a, cwd, { env }); if (!r.ok) throw new Error(`git ${a.join(' ')}: ${r.err}`); return r.out.trim(); };
  const gq = (cwd, ...a) => run('git', a, cwd, { env });
  const W = (root, f, s) => { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), s); };
  delete env.HOUSE_NAMES;
  // The snapshot: the tool's modules and kit/, as they are now, and the names under test as its names.json.
  const snap = path.join(tmp, 'tool'), kitDir = path.join(snap, 'kit');
  fs.mkdirSync(snap);
  for (const f of fs.readdirSync(HERE)) if (/^fleet.*\.mjs$/.test(f)) fs.copyFileSync(path.join(HERE, f), path.join(snap, f));
  fs.cpSync(KIT_SRC, kitDir, { recursive: true });
  const NF = namesFile ? path.resolve(namesFile) : null;
  if (NF) fs.copyFileSync(NF, path.join(snap, 'names.json'));
  const N = names(snap, NF ?? path.join(tmp, 'no-names.json')), bare = s => s.replace(/^the\s+/i, '');
  const FL = N.pieces.fleet, PG = N.pieces.pushGuard, DK = N.cap(bare(N.pieces.docKeeper)), poss = s => (/s$/i.test(s) ? `${s}'` : `${s}'s`);
  const SRC = N.pieces.kit === DEFAULTS.pieces.kit ? 'the source' : N.pieces.kit;
  console.log(`names: ${NF ?? 'the plain defaults'} (owner ${N.owner}, fleet ${FL}, ${N.city})`);
  // The suite tests a release; kitDir on a beta (house v6-rc1) are tested as their release, and the beta case adds -rc1.
  const hmo = path.join(kitDir, '.claude', 'house.mjs');
  fs.writeFileSync(hmo, fs.readFileSync(hmo, 'utf8').replace(/(const KIT\s*=\s*['"`][^'"`]*?)-rc\d+(['"`])/, '$1$2'));
  const HOUSE_MAX = 6057; // bytes, LF; see the house.md record
  const tool = path.join(snap, 'fleet.mjs'), kitList = () => kitFiles(kitDir);
  const sf = (args, cwd = tmp, input) => run(process.execPath, [tool, ...args, '--roster', rosterFile], cwd, { env, input });
  const results = [];
  const report = (name, res) => {
    results.push(res === true);
    console.log(`${res === true ? 'PASS' : 'FAIL'}  ${name}${res === true ? '' : ': ' + clip(norm(res), 500)}`);
  };
  const record = (name, fn) => { let res; try { res = fn(); } catch (e) { res = e.message; } report(name, res); };
  const kit = sourceKit(kitDir), ver = verOf(kit), branch = `house-${ver}`;
  const CARD = ['# Ship', '', 'A made-up repo for the fleet self test.', 'Nothing in it is real.', '', '## Rules',
    '- Ask before deleting a demo bin. [confirmed 2026-10-14]',
    '- Checks: node -e "process.exitCode = 0"', '- Push: main once Checks pass [confirmed 2026-10-14]', '- Named: none', '',
    '## Where things live', '| File | Read when |', '|---|---|', '| wip.md | the digest shows its Next, Needs and Open |', ''].join('\n');
  const BOARD = ['# wip.md — the board', '', 'Open work only.', '', '## Next', '**Demo job**', 'Next: label the demo bin.', '',
    `## ${N.needs}`, '- N1 Keep the demo bin? — default: keep it,', '  as it is [2026-10-01]', '- N2 Paint it? — default: no [2026-10-05]', '',
    `## ${N.pieces.liveCheck}`, '', '## Open', '- **Demo item** [2026-10-13] → wip.md', ''].join('\n');
  const oldStart = { type: 'command', command: 'node', args: ['${CLAUDE_PROJECT_DIR}/.claude/house.mjs', 'start'], timeout: 5 };
  const OWN = { hooks: {
    SessionStart: [{ hooks: [oldStart] }, { hooks: [{ type: 'command', command: 'echo ship-own-start' }] },
      { matcher: 'startup', hooks: [oldStart, { type: 'command', command: 'echo ship-own-shared' }] }], // its own hook beside the kit's
    Stop: [{ hooks: [{ type: 'command', command: 'echo ship-own-stop' }] }] },
    env: { SHIP_OWN: '1' }, permissions: { allow: ['Bash(echo ship)'] }, outputStyle: 'Explanatory' };
  // A repo with a remote: init the bare remote, clone it, set a local identity, commit what plant() writes, push.
  const repo = (name, plant, remote = true) => {
    const dir = P(name);
    if (remote) { g(tmp, 'init', '-q', '--bare', '--initial-branch=main', R(name)); g(tmp, 'clone', '-q', R(name), dir); }
    else g(tmp, 'init', '-q', '--initial-branch=main', dir);
    for (const [k, v] of [['core.autocrlf', 'false'], ['commit.gpgsign', 'false']]) g(dir, 'config', k, v);
    plant(dir);
    g(dir, 'add', '-A'); g(dir, 'commit', '-q', '-m', `${name}: first`);
    if (remote) g(dir, 'push', '-q', 'origin', 'main');
    return dir;
  };
  const basic = dir => { W(dir, 'README.md', '# Demo\n\nA made-up repo for the fleet self test.\n'); };
  try {
    fs.mkdirSync(fleet); fs.mkdirSync(remotes);
    // Ship: a kit repo whose kit has drifted: an old KIT line, an edited doc-keeper.mjs, a hook without its exec bit,
    // settings with its own keys, and .gitattributes / .gitignore lacking the kit's lines.
    const ship = repo('Ship', dir => {
      for (const { rel, src } of kitList()) {
        let s = lf(fs.readFileSync(src, 'utf8'));
        if (rel === '.claude/house.mjs') s = s.replace(/const KIT\s*=\s*['"`][^'"`]+['"`]/, "const KIT = 'house v0'");
        if (rel === '.claude/doc-keeper.mjs') s += '// an old local edit\n';
        W(dir, rel, s);
      }
      W(dir, '.claude/settings.json', JSON.stringify(OWN, null, 2) + '\n');
      W(dir, '.gitattributes', '* text=auto\n'); W(dir, '.gitignore', 'node_modules/\n');
      W(dir, 'CLAUDE.md', CARD); W(dir, 'wip.md', BOARD);
    });
    g(ship, 'config', 'core.hooksPath', '.githooks');
    const dirty = repo('Dirty', basic);
    W(dirty, 'notes.txt', 'an unpushed commit\n'); g(dirty, 'add', 'notes.txt'); g(dirty, 'commit', '-q', '-m', 'unpushed');
    // Uncommitted: an edit, a loose file, and an untracked folder of 2 files (git status alone shows the folder as 1 line).
    W(dirty, 'README.md', '# Demo\n\nEdited, not committed.\n'); W(dirty, 'loose.txt', 'untracked\n');
    W(dirty, 'loose/a.txt', 'untracked\n'); W(dirty, 'loose/b.txt', 'untracked\n');
    g(dirty, 'worktree', 'add', '-q', '--no-track', '-b', 'side', P('Dirty-side'), 'origin/main');
    W(P('Dirty-side'), 'side.txt', 'side work\n'); g(P('Dirty-side'), 'add', 'side.txt'); g(P('Dirty-side'), 'commit', '-q', '-m', 'side work');
    W(P('Dirty-side'), 'drafts/a.txt', 'untracked\n'); W(P('Dirty-side'), 'drafts/b.txt', 'untracked\n');
    const lag = repo('Lag', dir => { basic(dir); W(dir, 'wip.md', '# Board\n\n## Next\nNothing yet.\n'); }); // a board not in house format
    const other = path.join(tmp, 'lag-elsewhere');
    g(tmp, 'clone', '-q', R('Lag'), other);
    W(other, 'later.txt', 'pushed from elsewhere\n'); g(other, 'add', 'later.txt'); g(other, 'commit', '-q', '-m', 'later'); g(other, 'push', '-q', 'origin', 'main');
    // Kitless keeps a ledger: a data folder whose notes the doc-keeper must leave alone (the roster's skip).
    repo('Kitless', dir => { basic(dir); W(dir, 'ledger/log.md', 'Read when: never.\n\n## Changelog\n- ~~Bins were blue~~ now green.\n'); });
    // Tally: a board whose Open lost one item this week; the roster calls it public, and its card has no Public line.
    const tally = repo('Tally', dir => { basic(dir); W(dir, '.claude/house.mjs', "const KIT = 'house v0';\n");
      W(dir, 'wip.md', '# Board\n\n## Open\n- **Shipped thing** [2026-09-01] → app/\n- **Still open** [2026-10-02] → app/\n'); });
    W(tally, 'wip.md', '# Board\n\n## Open\n- **Still open** [2026-10-02] → app/\n'); g(tally, 'commit', '-q', '-am', 'shipped'); g(tally, 'push', '-q', 'origin', 'main');
    // Beta: a kit repo ahead of the source, on a beta: its own doc-keeper (a stub that finds 7) and a board in its own shape.
    repo('Beta', dir => { basic(dir); W(dir, '.claude/house.mjs', "const KIT = 'house v99-rc1';\n");
      W(dir, '.claude/doc-keeper.mjs', 'console.log(JSON.stringify({ count: 7, byKind: { ruling: 7 }, errors: [] }));\n');
      W(dir, 'CLAUDE.md', '# Beta\n\n## Rules\n- Board: sections\n'); W(dir, 'wip.md', '# Board\n\n## Beta work\nNothing yet.\n'); });
    for (const n of ['Frozen', 'Public', 'Personal']) repo(n, basic, false);
    W(P('Copy'), 'Assets/Only.cs', '// only here\n');
    W(P('Export'), 'Info.plist', '<plist/>\n');
    fs.mkdirSync(P('Stray'));
    // The snapshot is the fleet's repo, a ship too: its own copy of the kit (and names), with one file drifted from kit/.
    g(tmp, 'init', '-q', '--initial-branch=main', snap);
    for (const { rel, src } of kitList()) W(snap, rel, lf(fs.readFileSync(src, 'utf8')) + (rel === '.claude/doc-keeper.mjs' ? '// a stale copy\n' : ''));
    fs.copyFileSync(path.join(kitDir, '.claude', 'settings.json'), path.join(snap, '.claude', 'settings.json'));
    if (NF) fs.copyFileSync(NF, path.join(snap, '.claude', 'names.json'));
    W(snap, '.gitattributes', fs.readFileSync(path.join(kitDir, 'gitattributes'), 'utf8')); W(snap, '.gitignore', IGNORE.join('\n') + '\n');
    g(snap, 'add', '--chmod=+x', '--', ...kitList().filter(k => k.rel.startsWith('.githooks/')).map(k => k.rel));
    const E = (name, kind, state, more = {}) => ({ name, path: P(name).replace(/\\/g, '/'), github: null, kind, role: 'self test', state, kit: null, ...more });
    // The roster's kit is a flag (true: it has the kit); the version is read from the repo. Lag says true but has none.
    fs.writeFileSync(rosterFile, JSON.stringify({ fleet: [
      { ...E('Fleet', 'repo', 'active', { kit: true }), path: snap.replace(/\\/g, '/') },
      E('Ship', 'repo', 'active', { kit: true }), E('Dirty', 'repo', 'active'), E('Lag', 'repo', 'active', { kit: true }),
      E('Kitless', 'repo', 'active', { skip: 'ledger/' }), E('Tally', 'repo', 'active', { kit: true, public: true }),
      E('Frozen', 'repo', 'frozen', { note: 'until a test answers', kit: true }), E('Public', 'repo', 'public', { note: 'never gets the kit', kit: true }),
      E('Personal', 'repo', 'personal', { kit: true }),
      E('Beta', 'repo', 'active', { kit: true }),
      E('Dirty-side', 'worktree', 'keep', { of: 'Dirty', keepBecause: 'self test' }),
      E('Copy', 'copy', 'keep', { of: 'Dirty', unique: ['Assets/Only.cs'], keepBecause: 'self test' }),
      E('Export', 'export', 'disposable', { of: 'Ship', canGoOnce: 'self test' }),
      E('Spent', 'export', 'disposable', { of: 'Ship', canGoOnce: 'self test' })] }, null, 2)); // Spent has no folder
    const ok = (r, want0 = true) => (want0 ? r.code === 0 : r.code !== 0);
    const statusJson = args => { const r = sf(['status', '--json', ...args]); if (r.code !== 0) throw new Error(`status exit ${r.code}: ${r.err}`); return JSON.parse(r.out); };
    const byName = (rep, n) => rep.repos.find(r => r.name === n) ?? rep.others.find(r => r.name === n);

    let rep;
    record("status reads a beta repo with its own kit's doc-keeper and its card's board shape", () => {
      const b = byName(statusJson(['--no-fetch']), 'Beta'), line = sf(['status', '--no-fetch']).out.split('\n').find(l => l.startsWith('- Beta ')) ?? '';
      return (b.keeper.count === 7 && b.ownBoard && line.includes(`${DK}: 7 notes`) && line.includes('board in its own shape') && !line.includes(`no "## ${N.needs}"`)) ||
        `keeper ${JSON.stringify(b.keeper)}, ownBoard ${b.ownBoard}; line: ${line}`;
    });
    record('status reads a clean repo, a dirty one and a wrapped Needs item right (--no-fetch)', () => {
      rep = statusJson(['--no-fetch']);
      const s = byName(rep, 'Ship'), d = byName(rep, 'Dirty'), bad = [];
      if (s.dirty !== 0 || s.ahead !== 0 || s.behind !== 0 || s.branch !== 'main') bad.push(`Ship ${s.dirty} uncommitted, ${s.ahead}/${s.behind}, ${s.branch}`);
      if (s.kit.have !== 'house v0' || s.kit.src !== kit || !s.pushGuard) bad.push(`Ship kit ${s.kit.have} vs ${s.kit.src}, push-guard ${s.pushGuard}`);
      if (s.needs.count !== 2 || s.needs.oldest?.id !== 'N1' || s.needs.oldest?.date !== '2026-10-01') bad.push(`Ship needs ${JSON.stringify(s.needs)}`);
      if (typeof s.keeper.count !== 'number') bad.push(`Ship keeper ${JSON.stringify(s.keeper)}`);
      if (d.dirty !== 4 || d.ahead !== 1 || d.behind !== 0 || d.pushGuard) bad.push(`Dirty ${d.dirty} uncommitted (want 4), ${d.ahead}/${d.behind}, push-guard ${d.pushGuard}`);
      if (byName(rep, 'Dirty-side').dirty !== 2) bad.push(`Dirty-side ${byName(rep, 'Dirty-side').dirty} uncommitted (want 2)`);
      for (const n of ['Frozen', 'Public', 'Personal']) if (byName(rep, n).keeper.skipped !== n.toLowerCase()) bad.push(`the doc-keeper ran in ${n}: ${JSON.stringify(byName(rep, n).keeper)}`);
      if (byName(rep, 'Kitless').keeper.count !== 0) bad.push(`the doc-keeper read Kitless's ledger/ (its skip): ${JSON.stringify(byName(rep, 'Kitless').keeper)}`);
      return !bad.length || bad.join('; ');
    });
    record('Needs you names unpushed commits, the copy\'s only file, kit lag and a folder not in the roster', () => {
      const want = ['Dirty: branch main has 1 commit on no remote', 'Dirty: branch side has 1 commit on no remote (worktree Dirty-side)',
        'Copy: Assets/Only.cs is only in this copy', `Ship: kit house v0, ${SRC} at ${kit}`, 'Stray is not in the roster',
        'Lag: the roster says it has the kit, but it has no .claude/house.mjs'];
      const miss = want.filter(w => !rep.needs.some(n => n.includes(w)));
      if (rep.needs.some(n => n.includes('Spent'))) miss.push('nothing on Spent, an export the next build writes again');
      return !miss.length || `missing ${miss.join(' | ')} in ${rep.needs.join(' | ')}`;
    });
    record('status measures outcomes: Open items, the oldest, and those done in 7 days', () => {
      const t = byName(rep, 'Tally').open, s = byName(rep, 'Ship').open;
      return (t?.count === 1 && t.oldest === '2026-10-02' && t.closed7 === 1 && s?.count === 1 && s.closed7 === 0 && byName(rep, 'Dirty').open === null) ||
        `Tally ${JSON.stringify(t)}, Ship ${JSON.stringify(s)}`;
    });
    record('status names a public kit repo whose card lacks "- Public: yes"', () =>
      (rep.needs.some(n => n.startsWith('Tally: public on GitHub, but its card has no "- Public: yes" line')) && !rep.needs.some(n => n.startsWith('Ship: public'))) || rep.needs.join(' | '));
    record('status fetches: a repo behind origin with a clean tree is named for a pull', () => {
      const r = statusJson([]), l = byName(r, 'Lag');
      return (l.behind === 1 && l.fetch === 'ok' && r.needs.some(n => n.startsWith('Lag: 1 behind origin/main with a clean tree'))) || `Lag ${l.fetch} ${l.ahead}/${l.behind}; ${r.needs.join(' | ')}`;
    });
    // house.md loads in every session of every repo, so it may only shrink. Raising HOUSE_MAX is the owner's call, and
    // its commit says "owner raised"; lower it whenever house.md shrinks.
    record(`the kit's house.md is at most ${HOUSE_MAX} bytes`, () => {
      const n = Buffer.byteLength(lf(fs.readFileSync(path.join(kitDir, '.claude', 'rules', 'house.md'), 'utf8')));
      return n <= HOUSE_MAX || `house.md is ${n} bytes, over ${HOUSE_MAX}: move a job-only rule into its skill, or cut a stale one`;
    });
    record('status as text exits 0 with its three parts', () => {
      const r = sf(['status', '--no-fetch']);
      const line = n => r.out.split('\n').find(l => l.startsWith(`- ${n} (`)) ?? '';
      return (r.code === 0 && ['Repos', 'Worktrees, copies, exports', 'Needs you', '- Ship (active): main, in step with origin/main, clean'].every(x => r.out.includes(x)) &&
        line('Lag').includes(`wip.md has no "## ${N.needs}"`) && line('Dirty').includes('no wip.md') && line('Personal').includes(`${DK} skipped (personal)`)) ||
        `exit ${r.code}: ${r.out}`;
    });
    // A cloud routine's mode: clones in one folder, named as on GitHub; only repos with a github name count there.
    record('status --fleet <dir> reads cloud clones by GitHub name and leaves out the rest', () => {
      const cloud = path.join(tmp, 'cloud'), roster2 = path.join(tmp, 'roster-cloud.json');
      fs.mkdirSync(cloud);
      for (const n of ['Ship', 'Lag']) g(cloud, 'clone', '-q', R(n), path.join(cloud, n));
      fs.mkdirSync(path.join(cloud, 'Extra'));
      fs.writeFileSync(roster2, JSON.stringify({ fleet: [
        E('Ship', 'repo', 'active', { kit: true, github: 'me/ship' }), E('Lag', 'repo', 'active', { kit: true, github: 'me/Lag' }),
        E('Dirty', 'repo', 'active'), E('Dirty-side', 'worktree', 'keep', { of: 'Dirty', github: 'me/Dirty-side', keepBecause: 'self test' })] }, null, 2));
      const r = run(process.execPath, [tool, 'status', '--json', '--fleet', cloud, '--roster', roster2], tmp, { env });
      if (r.code !== 0) return `exit ${r.code}: ${r.out}${r.err}`;
      const c = JSON.parse(r.out), names = [...c.repos, ...c.others].map(x => x.name).sort().join(','), s = byName(c, 'Ship'), l = byName(c, 'Lag'), bad = [];
      if (names !== 'Lag,Ship') bad.push(`fleet ${names} (want Lag,Ship)`);
      if (s?.kit.have !== 'house v0' || s?.dirty !== 0 || s?.behind !== 0) bad.push(`Ship ${JSON.stringify(s?.kit)} ${s?.dirty} uncommitted, ${s?.behind} behind`);
      if (l?.fetch !== 'ok' || l?.behind !== 0) bad.push(`Lag fetch ${l?.fetch}, ${l?.behind} behind`);
      if (!c.needs.some(n => n.includes('Extra is not in the roster'))) bad.push(`needs: ${c.needs.join(' | ')}`);
      if (s?.pushGuard !== null || c.needs.some(n => n.includes(PG))) bad.push(`Ship push-guard ${s?.pushGuard} (want null: not checked in the cloud)`);
      return !bad.length || bad.join('; ');
    });
    record('diff sees drifted kit files', () => {
      const r = sf(['diff', 'Ship']), want = ['.claude/house.mjs differs', '.claude/doc-keeper.mjs differs', '.githooks/pre-push is not executable',
        `.claude/settings.json lacks ${poss(SRC)} hooks`, `${poss(SRC)} outputStyle replaces its own`, '.gitattributes lacks', '.gitignore lacks .claude/worktrees/'];
      const miss = want.filter(w => !r.out.includes(w));
      return (ok(r) && !miss.length && !r.out.includes('in step')) || `missing ${miss.join(' | ')} in: ${r.out}`;
    });
    record('sync will not replace a repo\'s own pre-commit until its card has a Commit-check line to carry it', () => {
      const dir = path.join(tmp, 'own-hook'), hook = t => t.rel === '.githooks/pre-commit';
      g(tmp, 'init', '-q', '--initial-branch=main', dir);
      W(dir, '.githooks/pre-commit', '#!/bin/sh\nexec sh tools/guard\n'); W(dir, 'CLAUDE.md', '# Own\n');
      const a = plan(dir).find(hook);
      W(dir, 'CLAUDE.md', '# Own\n\n## Rules\n- Commit-check: sh tools/guard [confirmed 2026-11-04]\n');
      const b = plan(dir).find(hook);
      return (a?.blocked && a.why.includes('Commit-check') && !b?.blocked && b?.why === 'differs') || `without the line: ${JSON.stringify(a)}; with it: ${JSON.stringify(b)}`;
    });
    record('sync refuses a repo whose .gitignore hides kit files, until it un-ignores exactly them (a repo that ignores .claude/)', () => {
      const dir = path.join(tmp, 'hid-kit'), hid = () => plan(dir).filter(t => t.blocked && t.why.includes('ignored by git'));
      g(tmp, 'init', '-q', '--initial-branch=main', dir); W(dir, '.gitignore', '.claude/\n');
      const a = hid();
      W(dir, '.gitignore', '.claude/*\n!.claude/*.mjs\n!.claude/settings.json\n!.claude/rules/\n!.claude/skills/\n');
      const b = hid();
      return (a.some(t => t.rel === '.claude/house.mjs') && a.some(t => t.rel === '.claude/settings.json') && !b.length) || `ignoring .claude/: ${JSON.stringify(a)}; un-ignored: ${JSON.stringify(b)}`;
    });
    record('a new kit file that a repo un-ignoring kit files by name would hide gets its own "!" line (a new doc-agree.mjs)', () => {
      const dir = path.join(tmp, 'named-kit');
      g(tmp, 'init', '-q', '--initial-branch=main', dir);
      W(dir, '.gitignore', '.claude/*\n!.claude/house.mjs\n!.claude/settings.json\n!.claude/rules/\n!.claude/skills/\n');
      const todo = plan(dir), gi = todo.find(t => t.rel === '.gitignore'), stuck = todo.filter(t => t.blocked);
      applyPlan(dir, todo.filter(t => !t.blocked));
      const left = run('git', ['check-ignore', '.claude/doc-keeper.mjs'], dir);
      return (!stuck.length && gi?.why.includes('!.claude/doc-keeper.mjs') && !left.ok) || `blocked: ${JSON.stringify(stuck)}; .gitignore: ${gi?.why}; still ignored: ${left.ok}`;
    });
    record('a new kit skill folder that a repo un-ignoring skills by folder would hide gets its own "!" line (a new night skill)', () => {
      const dir = path.join(tmp, 'named-skills'), skill = kitList().map(k => k.rel).find(r => r.startsWith('.claude/skills/'));
      const folder = path.posix.dirname(skill);
      g(tmp, 'init', '-q', '--initial-branch=main', dir);
      W(dir, '.gitignore', '.claude/*\n!.claude/*.mjs\n!.claude/settings.json\n!.claude/rules/\n!.claude/skills/\n.claude/skills/*\n');
      const todo = plan(dir), gi = todo.find(t => t.rel === '.gitignore'), stuck = todo.filter(t => t.blocked);
      applyPlan(dir, todo.filter(t => !t.blocked));
      const left = run('git', ['check-ignore', skill], dir);
      return (!stuck.length && gi?.why.includes(`!${folder}/`) && !left.ok) || `blocked: ${JSON.stringify(stuck)}; .gitignore: ${gi?.why}; still ignored: ${left.ok}`;
    });
    record('the fleet\'s repo is a ship too: status and diff see its own kit drift from kit/', () => {
      const r = sf(['diff', 'Fleet']), f = byName(rep, 'Fleet'), bad = [];
      if (!ok(r) || !r.out.includes('.claude/doc-keeper.mjs differs') || r.out.split('\n').filter(l => /^ {2}\S/.test(l)).length !== 1) bad.push(`diff: ${r.out}`);
      if (!f.kit.source || f.kit.have !== kit || f.kit.off?.length !== 1) bad.push(`kit ${JSON.stringify(f.kit)}`);
      if (!rep.needs.some(n => n.startsWith('Fleet: its own kit'))) bad.push(`needs: ${rep.needs.join(' | ')}`);
      return !bad.length || bad.join('; ');
    });
    for (const [n, word] of [['Frozen', 'is frozen until a test answers'], ['Public', 'is public'], ['Personal', 'personal list'], ['Kitless', 'has no kit']]) {
      record(`sync refuses ${n.toLowerCase()}`, () => {
        const r = sf(['sync', n]), made = gq(P(n), 'branch', '--list', 'house-*').out.trim();
        return (ok(r, false) && r.out.includes('refused') && r.out.includes(word) && !made && !fs.existsSync(P(`${n}-house-${ver}`))) || `exit ${r.code}, branch "${made}": ${r.out}`;
      });
    }
    record('status names a public repo holding a private name, kit or none, and never prints the name', () => {
      const list = path.join(tmp, 'private-names.txt');
      fs.writeFileSync(list, '# self test\r\nTesty Privateman\r\n');
      W(P('Public'), 'about.md', 'Made by testy privateman.\n'); g(P('Public'), 'add', 'about.md'); g(P('Public'), 'commit', '-q', '-m', 'about');
      const r = run(process.execPath, [tool, 'status', '--json', '--no-fetch', '--roster', rosterFile], tmp, { env: { ...env, HOUSE_PRIVATE_NAMES: list } });
      const hit = JSON.parse(r.out).needs.filter(n => n.includes('private-names list'));
      return (hit.length === 1 && hit[0].startsWith('Public: ') && hit[0].includes('about.md') && !/privateman/i.test(r.out)) || `exit ${r.code}, needs: ${hit.join(' | ')}`;
    });
    const remoteHas = ref => gq(tmp, '--git-dir', R('Ship'), 'rev-parse', '--verify', '-q', ref).ok;
    const shipHead = g(ship, 'rev-parse', 'HEAD'), remoteMain = g(tmp, '--git-dir', R('Ship'), 'rev-parse', 'main');
    record('sync --dry-run stops before the commit: a diff stat, no branch, no worktree, no clone left beside the checkout', () => {
      const r = sf(['sync', 'Ship', '--dry-run']);
      const left = gq(ship, 'branch', '--list', 'house-*').out.trim(), clone = fs.readdirSync(path.dirname(ship)).filter(n => n.startsWith('.sync-'));
      return (ok(r) && /\d+ files? changed/.test(r.out) && r.out.includes('mode 100755') && !left && !remoteHas(`refs/heads/${branch}`) &&
        !fs.existsSync(P(`Ship-house-${ver}`)) && !clone.length) || `exit ${r.code}, branch "${left}", left ${clone.join(', ')}: ${r.out}${r.err}`;
    });
    record('sync waits for the 1st: off-cycle it refuses, makes no branch, and names --hotfix', () => {
      const r = run(process.execPath, [tool, 'sync', 'Ship', '--roster', rosterFile], tmp, { env: { ...env, FLEET_TODAY: '2026-11-17' } });
      const left = gq(ship, 'branch', '--list', 'house-*').out.trim();
      return (r.code === 1 && r.out.includes('roll out on the 1st') && r.out.includes('--hotfix') && !left && !remoteHas(`refs/heads/${branch}`)) || `exit ${r.code}, branch "${left}": ${r.out}${r.err}`;
    });
    record('a pre-release goes only by --beta, any day; --beta sends nothing else', () => {
      const hm = path.join(kitDir, '.claude', 'house.mjs'), was = fs.readFileSync(hm, 'utf8'), bad = [];
      const at = (who, args, today) => run(process.execPath, [tool, 'sync', who, ...args, '--roster', rosterFile], tmp, { env: { ...env, FLEET_TODAY: today } });
      const r1 = at('Ship', ['--beta'], '2026-11-17');
      if (r1.code !== 1 || !r1.out.includes('a release')) bad.push(`--beta of a release: ${r1.out}`);
      try {
        fs.writeFileSync(hm, was.replace(/const KIT\s*=\s*['"`][^'"`]+['"`]/, `const KIT = '${kit}-rc1'`));
        const r2 = at('Ship', [], '2026-12-01'), r3 = at('Ship', ['--hotfix'], '2026-11-17'), r4 = at('Lag', ['--beta'], '2026-11-17');
        if (r2.code !== 1 || !r2.out.includes('--beta')) bad.push(`plain sync of a pre-release on the 1st: ${r2.out}`);
        if (r3.code !== 1 || !r3.out.includes('pre-release')) bad.push(`--hotfix of a pre-release: ${r3.out}`);
        if (/roll out on the 1st|a pre-release\.|a release\./.test(r4.out)) bad.push(`--beta of a pre-release stopped at a gate: ${r4.out}`);
      } finally { fs.writeFileSync(hm, was); }
      const left = gq(ship, 'branch', '--list', 'house-*').out.trim();
      return (!bad.length && !left) || bad.concat(left ? [`branch ${left}`] : []).join('; ');
    });
    record('status reads a repo on a beta ahead of kitDir as a beta, not as one to sync back', () => {
      const f = path.join(P('Kitless'), '.claude', 'house.mjs');
      W(P('Kitless'), '.claude/house.mjs', `const KIT = 'house v${+(/v(\d+)/.exec(kit)[1]) + 1}-rc1';\n`);
      try {
        const j = statusJson(['--no-fetch']), k = byName(j, 'Kitless').kit, bad = [];
        if (!k.beta || k.off) bad.push(`kit ${JSON.stringify(k)}`);
        if (j.needs.some(n => n.startsWith('Kitless: kit '))) bad.push(`needs: ${j.needs.join(' | ')}`);
        return !bad.length || bad.join('; ');
      } finally { fs.rmSync(f, { force: true }); }
    });
    let real;
    record('sync puts the new kit on a branch on the remote, the hook at 100755, the repo\'s own settings kept', () => {
      real = sf(['sync', 'Ship']);
      if (!ok(real)) return `exit ${real.code}: ${real.out}${real.err}`;
      const at = f => run('git', ['--git-dir', R('Ship'), 'show', `${branch}:${f}`], tmp, { env }).out, bad = [];
      for (const { rel, src } of kitList()) if (lf(at(rel)) !== lf(fs.readFileSync(src, 'utf8'))) bad.push(`${rel} is not kitDir'`);
      const mode = run('git', ['--git-dir', R('Ship'), 'ls-tree', branch, '.githooks/pre-push'], tmp, { env }).out.split(/\s+/)[0];
      if (mode !== '100755') bad.push(`pre-push mode ${mode}`);
      let s = {}; try { s = JSON.parse(at('.claude/settings.json')); } catch { bad.push('settings.json unreadable'); }
      const start = JSON.stringify(s.hooks?.SessionStart ?? []);
      if (s.env?.SHIP_OWN !== '1' || !s.permissions?.allow?.includes('Bash(echo ship)') || !JSON.stringify(s.hooks?.Stop ?? '').includes('ship-own-stop') ||
        !start.includes('ship-own-start')) bad.push(`own keys lost: ${JSON.stringify(s)}`);
      // Its own hook that shared a group with the kit's stays, with the group's matcher; only the kit's old hook goes.
      const shared = (s.hooks?.SessionStart ?? []).find(x => JSON.stringify(x).includes('ship-own-shared'));
      if (!shared || shared.matcher !== 'startup' || JSON.stringify(shared).includes('house.mjs')) bad.push(`the shared group's own hook: ${JSON.stringify(s.hooks?.SessionStart)}`);
      if (!start.includes('house.mjs') || start.includes('"timeout":5') || !s.hooks?.UserPromptSubmit || !s.permissions?.deny?.length) bad.push(`kitDir' keys missing: ${JSON.stringify(s)}`);
      if (!lf(at('.gitattributes')).includes(lf(fs.readFileSync(path.join(kitDir, 'gitattributes'), 'utf8')).trim().split('\n')[0])) bad.push('.gitattributes lacks kitDir');
      if (!IGNORE.every(l => at('.gitignore').includes(l))) bad.push('.gitignore lacks the ignore lines');
      const msg = run('git', ['--git-dir', R('Ship'), 'log', '-1', '--format=%B', branch], tmp, { env }).out;
      if (!new RegExp(`^house ${ver}: `).test(msg) || !/^Why: /m.test(msg)) bad.push(`commit message: ${msg}`);
      for (const w of ['no PR: not a GitHub remote', `${PG}: checks passed`, 'worktree removed']) if (!real.out.includes(w)) bad.push(`output lacks "${w}"`);
      return !bad.length || `${bad.join('; ')}\n${real.out}`;
    });
    record('sync never touched main: remote main and the checkout are unchanged, the worktree is gone, the branch stays', () => {
      const bad = [];
      if (g(tmp, '--git-dir', R('Ship'), 'rev-parse', 'main') !== remoteMain) bad.push('remote main moved');
      if (g(ship, 'rev-parse', 'HEAD') !== shipHead || g(ship, 'symbolic-ref', '--short', 'HEAD') !== 'main') bad.push('the checkout moved');
      if (g(ship, 'status', '--porcelain')) bad.push('the checkout is dirty');
      if (fs.existsSync(P(`Ship-house-${ver}`))) bad.push('the worktree is still there');
      if (!gq(ship, 'rev-parse', '--verify', '-q', `refs/heads/${branch}`).ok) bad.push('the local branch is gone');
      return !bad.length || bad.join('; ');
    });
    record('sync refuses again while the branch exists', () => {
      const r = sf(['sync', 'Ship']);
      return (ok(r, false) && r.out.includes('already has a branch') && r.out.includes('change to the kit gets a new version')) || `exit ${r.code}: ${r.out}`;
    });
    record('diff says in step on the synced branch', () => {
      g(ship, 'checkout', '-q', branch);
      try { const r = sf(['diff', 'Ship']); return (ok(r) && r.out.includes('in step')) || r.out; }
      finally { g(ship, 'checkout', '-q', 'main'); }
    });
    // Sync's Checks run in a shell; on a timeout what the shell started must end too, or it holds the worktree.
    const name = 'a Checks timeout ends the whole process tree, not just the shell';
    try {
      const mark = path.join(tmp, 'still-running.txt'), late = `node -e "setTimeout(() => require('fs').writeFileSync(process.argv[1], 'x'), 3000)" "${mark}"`;
      const r = await exec(`${late} && echo done`, null, tmp, { shell: true, timeout: 1000, env });
      await new Promise(res => setTimeout(res, 4000));
      report(name, (r.timedOut && !fs.existsSync(mark)) || `timed out: ${r.timedOut}; the shell's child ran on and wrote its file: ${fs.existsSync(mark)}`);
    } catch (e) { report(name, e.message); }
    const hook = (mode, cwd) => sf([mode], cwd, JSON.stringify({ session_id: 'prove', cwd, prompt: 'status please', hook_event_name: mode }));
    record('bridge prints nothing inside a repo', () => { const r = hook('bridge', ship); return (ok(r) && r.out === '') || `exit ${r.code}: "${r.out}"`; });
    record('bridge outside any repo prints the house rules path and the fleet, well under 10,000 characters', () => {
      if (gq(tmp, 'rev-parse', '--is-inside-work-tree').out.trim() === 'true') return `${tmp} is inside a git work tree, so "outside" can't be tested here`;
      const r = hook('bridge', tmp);
      const miss = ['not inside any git repo', path.join(kitDir, '.claude', 'rules', 'house.md'), '- Ship (active)', 'Needs you:'].filter(x => !r.out.includes(x));
      return (ok(r) && !miss.length && r.out.length < 10000) || `exit ${r.code}, ${r.out.length} chars, missing ${miss.join(' | ')}: ${r.out}`;
    });
    record('prompt prints nothing inside a repo', () => { const r = hook('prompt', ship); return (ok(r) && r.out === '') || `exit ${r.code}: "${r.out}"`; });
    record("prompt outside any repo prints the kit's temper line, with the fleet's names", () => {
      const r = hook('prompt', tmp), nenv = NF ? { ...env, HOUSE_NAMES: path.join(snap, 'names.json') } : env;
      const want = run(process.execPath, [path.join(kitDir, '.claude', 'house.mjs'), 'prompt'], tmp, { env: nenv, input: JSON.stringify({ prompt: 'status please' }) }).out;
      const at = new RegExp(`^${esc(N.city)} \\w+ \\d\\d:\\d\\d\\.`), t = s => s.replace(at, '<time>.').trim();
      return (ok(r) && at.test(r.out) && r.out.includes(`temper for ${N.owner}:`) && t(r.out) === t(want)) || `got "${r.out}", want "${want}"`;
    });
    // The bridge pulls the roster's own repo, so a repo added elsewhere is not "not in the roster"; a dirty one it only names.
    record('bridge pulls a stale roster, and only names it when the checkout has edits', () => {
      if (gq(tmp, 'rev-parse', '--is-inside-work-tree').out.trim() === 'true') return `${tmp} is inside a git work tree`;
      const home = repo('RosterHome', dir => fs.copyFileSync(rosterFile, path.join(dir, 'roster.json')));
      const away = path.join(tmp, 'roster-away'), file = path.join(home, 'roster.json'), bump = n => {
        W(away, 'roster.json', fs.readFileSync(path.join(away, 'roster.json'), 'utf8').replace('"fleet": [', `"fleet": [ ${JSON.stringify(E(n, 'copy', 'keep', { of: 'Ship' }))},`));
        g(away, 'commit', '-q', '-am', `roster: ${n}`); g(away, 'push', '-q', 'origin', 'main');
      };
      g(tmp, 'clone', '-q', R('RosterHome'), away); bump('Stray');
      const bridge = () => run(process.execPath, [tool, 'bridge', '--roster', file], tmp, { env, input: JSON.stringify({ cwd: tmp }) });
      const a = bridge(), pulled = a.out.includes(`${N.cap(FL)}: pulled 1 commit`) && !a.out.includes('Stray is not in the roster');
      fs.appendFileSync(file, '\n'); bump('Later');
      const b = bridge(), named = b.out.includes('1 commit behind origin/main; not pulled (uncommitted changes)') && !fs.readFileSync(file, 'utf8').includes('"Later"');
      return (pulled && named) || `pulled ${pulled}: ${a.out} || named ${named}: ${b.out}`;
    });
    // new: the kit at birth and a roster entry, so a new repo never depends on a session remembering.
    let born;
    record('new gives a brand-new repo the kit, a starter card and board, the push-guard, one commit, and a roster entry', () => {
      born = sf(['new', 'Newborn', '--role', 'A made-up repo born in the self test', '--path', P('Newborn'), '--public']);
      if (!ok(born)) return `exit ${born.code}: ${born.out}${born.err}`;
      const nb = P('Newborn'), bad = [], e = JSON.parse(fs.readFileSync(rosterFile, 'utf8')).fleet.find(x => x.name === 'Newborn');
      for (const { rel, src } of kitList()) if (lf(fs.readFileSync(path.join(nb, rel), 'utf8')) !== lf(fs.readFileSync(src, 'utf8'))) bad.push(`${rel} is not kitDir'`);
      const card = fs.readFileSync(path.join(nb, 'CLAUDE.md'), 'utf8');
      if (!card.includes('- Checks: ') || !card.includes('- Public: yes') || !fs.readFileSync(path.join(nb, 'wip.md'), 'utf8').includes(`## ${N.needs}`)) bad.push('starter card or board');
      if (g(nb, 'config', 'core.hooksPath') !== '.githooks') bad.push('the push-guard is off');
      if (NF && lf(fs.readFileSync(path.join(nb, '.claude', 'names.json'), 'utf8')) !== lf(fs.readFileSync(NF, 'utf8'))) bad.push('the fleet\'s names.json did not come along');
      if (g(nb, 'rev-list', '--count', 'HEAD') !== '1' || g(nb, 'status', '--porcelain')) bad.push('not one clean commit');
      if (!/^house v\d/.test(g(nb, 'log', '-1', '--format=%s')) || g(nb, 'ls-files', '-s', '.githooks/pre-push').split(/\s+/)[0] !== '100755') bad.push('commit subject or hook mode');
      if (!e || !e.kit || e.kind !== 'repo' || !e.public || e.role !== 'A made-up repo born in the self test') bad.push(`roster entry ${JSON.stringify(e)}`);
      const c = run(process.execPath, ['.claude/house.mjs', 'check'], nb, { env });
      if (!c.ok) bad.push(`house check: ${c.out}`);
      return !bad.length || `${bad.join('; ')}\n${born.out}`;
    });
    record('new refuses a name already in the roster, and a repo that already has a card', () => {
      const grown = repo('Grown', dir => { basic(dir); W(dir, 'CLAUDE.md', CARD); }, false);
      const a = sf(['new', 'Newborn', '--role', 'again', '--path', P('Newborn2')]), b = sf(['new', 'Grown', '--role', 'x', '--path', grown]);
      return (ok(a, false) && a.out.includes('already in the roster') && ok(b, false) && b.out.includes('migration job') && !fs.existsSync(P('Newborn2'))) ||
        `${a.out} || ${b.out}`;
    });
    // Planted bugs from an outside review, each reproduced by a second agent: each of these failed before its fix.
    record('new refuses a repo with staged changes and writes nothing; the unrelated file stays staged', () => {
      const staged = repo('Staged', dir => { basic(dir); }, false);
      W(staged, 'unrelated.js', 'x\n'); g(staged, 'add', 'unrelated.js');
      const r = sf(['new', 'StagedNew', '--role', 'x', '--path', staged]), after = g(staged, 'status', '--porcelain');
      return (ok(r, false) && r.out.includes('staged changes') && after === 'A  unrelated.js' && !fs.existsSync(path.join(staged, 'CLAUDE.md'))) ||
        `exit ${r.code}: ${r.out} | ${after}`;
    });
    record('status fails loudly: a missing or corrupt roster exits 1 (never an empty fleet), and --json keeps a JSON body', () => {
      const bad = [], broken = path.join(tmp, 'broken.json'), none = path.join(tmp, 'nope.json');
      fs.writeFileSync(broken, '{bad');
      for (const [label, file] of [['corrupt', broken], ['missing', none]]) {
        const t = run(process.execPath, [tool, 'status', '--no-fetch', '--roster', file], tmp, { env });
        const j = run(process.execPath, [tool, 'status', '--json', '--no-fetch', '--roster', file], tmp, { env });
        let body = null; try { body = JSON.parse(j.out); } catch {}
        if (t.code !== 1 || j.code !== 1 || !body?.error || /Needs you/.test(t.out + j.out)) bad.push(`${label}: exit ${t.code}/${j.code}, ${clip(norm(t.err + j.out), 120)}`);
      }
      return !bad.length || bad.join('; ');
    });
    // Last, since the snapshot only has a skill from here on: every case above runs without one.
    record('skill copies /fleet into a personal skills folder, refreshes a stale copy, replaces an old link and keeps its target; status names each until then; a folder with files of its own is refused', () => {
      const home = path.join(tmp, 'home'), henv = { ...env, USERPROFILE: home, HOME: home }, mine = path.join(snap, 'skills', 'fleet');
      W(snap, 'skills/fleet/SKILL.md', fs.readFileSync(path.join(HERE, 'skills', 'fleet', 'SKILL.md'), 'utf8'));
      const st = () => run(process.execPath, [tool, 'status', '--no-fetch', '--roster', rosterFile], tmp, { env: henv }).out;
      const sk = () => run(process.execPath, [tool, 'skill'], tmp, { env: henv }), copy = path.join(home, '.claude', 'skills', 'fleet');
      const named = (s, w) => s.includes(`the /fleet skill is ${w}`), needs = s => s.split('Needs you')[1];
      const same = () => !fs.lstatSync(copy).isSymbolicLink() && lf(fs.readFileSync(path.join(copy, 'SKILL.md'), 'utf8')) === lf(fs.readFileSync(path.join(mine, 'SKILL.md'), 'utf8')).replaceAll('{{FLEET}}', snap.replace(/\\/g, '/')) &&
        !fs.readFileSync(path.join(copy, 'SKILL.md'), 'utf8').includes('{{FLEET}}');
      const bad = [], before = st(), first = sk(), again = sk(), after = st();
      if (!named(before, 'not in your personal skills')) bad.push(`before: ${needs(before)}`);
      if (!ok(first) || !ok(again) || !same()) bad.push(`skill: ${first.out}${first.err} | ${again.out}${again.err}`);
      if (after.includes('the /fleet skill')) bad.push(`after: ${needs(after)}`);
      W(snap, 'skills/fleet/SKILL.md', `${fs.readFileSync(path.join(mine, 'SKILL.md'), 'utf8')}\nA new line.\n`);
      const stale = st(), fresh = sk();
      if (!named(stale, 'out of date (SKILL.md)') || !ok(fresh) || !same() || st().includes('the /fleet skill')) bad.push(`stale: ${needs(stale)} | ${fresh.out}`);
      fs.rmSync(copy, { recursive: true }); fs.symlinkSync(mine, copy, process.platform === 'win32' ? 'junction' : 'dir');
      const linked = st(), relink = sk();
      if (!named(linked, 'a link') || !ok(relink) || !same() || !fs.existsSync(path.join(mine, 'SKILL.md'))) bad.push(`old link: ${needs(linked)} | ${relink.out}`);
      W(copy, 'notes.md', 'its own\n');
      const own = sk();
      if (!ok(own, false) || !own.out.includes('files of its own (notes.md)') || !fs.existsSync(path.join(copy, 'notes.md'))) bad.push(`own files: exit ${own.code}: ${own.out}`);
      return !bad.length || bad.join('; ');
    });
  } catch (e) {
    results.push(false);
    console.log(`FAIL  setup: ${clip(norm(e.stack || e.message), 600)}`);
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
  }
  const pass = results.filter(Boolean).length;
  console.log(`fleet prove: ${pass}/${results.length} PASS in ${((Date.now() - t0) / 1000).toFixed(1)} s.`);
  return pass === results.length && results.length ? 0 : 1;
}

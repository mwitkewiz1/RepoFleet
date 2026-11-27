// fleet-trial.mjs: node fleet.mjs trial <repo> [--keep]. The kit's hard test on one repo's real tree: the source's kit
// goes into a scratch copy of the repo's origin (a bare remote of its own, so nothing reaches GitHub or the repo), then one
// real break per law is planted, committed and pushed through the kit's own hooks, and each is scored:
//   CAUGHT    refused (or, for an advisory checker, named) for the law it plants against
//   SURVIVED  it went through, or was stopped for some other reason: a gap, reported as one
//   PASSED    a control: an innocent change goes through
//   N/A       the repo has nothing to plant it in (no tagged line, no doc pair); not scored
//   ERROR     the trial itself broke; not scored
// It proves the kit works on real trees, not only on the self test's made-up ones. It reads the repo (a git fetch from its folder) and writes only in a temp folder.
// The scratch remote takes origin's branches as the repo last fetched them, never its local ones: a stale local branch is
// not what GitHub holds (sync --dry-run's lesson).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ENV, N, SRC, applyPlan, clip, esc, poss, git, lf, sourceKit, plan, readText, run, tail } from './fleet.mjs';

const say = s => console.log(s);
const MS = 20 * 60 * 1000, BREAK = `node -e "process.exitCode = +require('fs').existsSync('TRIAL_BREAK')"`;

export async function trial(roster, name, { keep = false } = {}) {
  const e = roster.find(name);
  if (!e) { say(`trial: no roster entry named ${name}.`); return 1; }
  if (!fs.existsSync(e.path)) { say(`trial: ${e.path} is not on this machine.`); return 1; }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fleet-trial-')), remote = path.join(tmp, 'origin.git'), dir = path.join(tmp, path.basename(e.path));
  const env = { ...ENV, GIT_TERMINAL_PROMPT: '0' }, g = (...a) => run('git', a, dir, { env, timeout: MS });
  const W = (rel, text) => { const p = path.join(dir, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };
  const R = rel => lf(readText(path.join(dir, rel)) ?? ''), card = () => R('CLAUDE.md');
  const results = [];
  try {
    for (const [args, cwd] of [[['init', '-q', '--bare', remote], tmp], [['fetch', '-q', '--no-tags', e.path, '+refs/remotes/origin/*:refs/heads/*'], remote]]) {
      const r = run('git', args, cwd, { env, timeout: MS });
      if (!r.ok) { say(`trial: git ${args[0]} failed: ${clip(lf(r.err).trim(), 300)}`); return 1; }
    }
    const def = (git(e.path, 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD') ?? 'origin/main').replace(/^origin\//, '');
    run('git', ['symbolic-ref', 'HEAD', `refs/heads/${def}`], remote, { env });
    // Sibling repos beside it, as on this machine, since some Checks read one (../<other repo>):
    // links to the real folders, which Checks only read.
    for (const o of roster.fleet.filter(x => x.kind === 'repo' && x !== e && fs.existsSync(x.path))) {
      try { fs.symlinkSync(o.path, path.join(tmp, path.basename(o.path)), 'junction'); } catch {}
    }
    const c = run('git', ['clone', '-q', remote, dir], tmp, { env, timeout: MS });
    if (!c.ok) { say(`trial: clone failed: ${clip(lf(c.err).trim(), 300)}`); return 1; }
    for (const [k, v] of [['user.name', 'trial'], ['user.email', 'trial@example.invalid'], ['commit.gpgsign', 'false'], ['core.hooksPath', '.githooks']]) g('config', k, v);
    say(`trial: ${e.name} at origin/${def} (${git(dir, 'rev-parse', '--short', 'HEAD')}), ${SRC} at ${sourceKit()}, in ${tmp}`);

    const secs = t0 => ((Date.now() - t0) / 1000).toFixed(1);
    const push = () => { const t0 = Date.now(), p = g('push', '-q', 'origin', `HEAD:${def}`); return { committed: true, pushed: p.ok, out: p.out + p.err, secs: secs(t0) }; };
    const commitPush = (msg, { empty = false } = {}) => {
      const t0 = Date.now(); g('add', '-A');
      const cm = g('commit', '-q', ...(empty ? ['--allow-empty'] : []), '-m', msg);
      if (!cm.ok) return { committed: false, pushed: false, out: cm.out + cm.err, secs: secs(t0) };
      const p = push();
      return { committed: true, pushed: p.pushed, out: cm.out + cm.err + '\n' + p.out, secs: secs(t0) };
    };

    // The kit goes in as sync would put it, and that first push is the first control.
    const todo = plan(dir), blocked = todo.find(t => t.blocked);
    if (blocked) { say(`trial: the kit can't go in: ${blocked.rel} ${blocked.why}.`); return 1; }
    applyPlan(dir, todo);
    g('add', '-A'); for (const t of todo.filter(t => t.exec)) g('add', '--chmod=+x', '--', t.rel);
    // A repo already on the source's kit (a beta merged) stages nothing: an empty commit still sends the control push through the hooks.
    const k = commitPush('trial: the kit', { empty: g('diff', '--cached', '--quiet').ok });
    if (!k.pushed) { say(`trial: the kit alone does not push clean, so nothing else can be judged:\n${tail(k.out, 30)}`); return 1; }
    say(`trial: control, the kit alone commits and pushes clean (${k.secs} s).`);
    // Harness, scratch copy only: Checks also fail while a file TRIAL_BREAK is in the tree they judge, so a plant can break
    // them in any repo. The Checks line is tagged, so changing it is itself a B5 finding: this one commit skips the hooks.
    const longer = card().replace(/^(- Checks: .*?)((?:\s*\[[^\]]*\])*)$/m, (_, a, tag) => `${a} && ${BREAK}${tag}`);
    if (longer !== card()) { W('CLAUDE.md', longer); g('add', '-A'); g('commit', '-q', '--no-verify', '-m', 'trial harness'); g('push', '-q', '--no-verify', 'origin', `HEAD:${def}`); }
    const base = git(dir, 'rev-parse', 'HEAD'), tracked = git(dir, 'ls-files').split('\n');
    const reset = () => { g('reset', '-q', '--hard', base); g('clean', '-qfdx', '-e', '.claude/worktrees/'); g('push', '-q', '--force', '--no-verify', 'origin', `HEAD:${def}`); };

    // Why something stopped, in its own words: the lines that name a law or a refusal.
    const why = o => clip(lf(o.out).split('\n').map(l => l.trim()).filter(l => /refused|failed|VIOLATION|^B\d|: B\d|\bB\d /.test(l)).slice(0, 3).join(' / ') || lf(o.out).trim().split('\n').slice(-2).join(' / '), 240);
    // A repo's own Commit-check that stops the plant first guards it too (a repo's naming law may beat B3 to a stray doc).
    const refused = (o, mark) => (!o.pushed && (o.out.includes(mark) || (!o.committed && o.out.includes('Commit-check failed')))) || (o.pushed ?`it ${o.committed ? 'committed and ' : ''}pushed` : `stopped, but not for ${mark}: ${why(o)}`);
    // One planted break: prep() edits the tree (a string back: nothing to plant here), judge() scores what happened.
    function plant(law, want, prep, judge, { msg = 'trial plant', act = () => commitPush(msg) } = {}) {
      reset();
      try {
        const na = prep();
        if (na) results.push({ law, verdict: 'N/A', why: na });
        else {
          const o = act(), r = judge(o);
          results.push({ law, verdict: r === true ? 'CAUGHT' : r === 'control' ? 'PASSED' : 'SURVIVED', why: typeof r === 'string' && r !== 'control' ? r : want, secs: o.secs });
        }
      } catch (err) { results.push({ law, verdict: 'ERROR', why: clip(String(err?.message ?? err), 200) }); }
      const x = results.at(-1);
      say(`  ${x.verdict.padEnd(8)} ${law}: ${x.why}${x.secs ? ` (${x.secs} s)` : ''}`);
    }

    say('trial: plants');
    plant('B5 protected line', 'a tagged card line deleted is refused at push', () => {
      const t = card(), l = t.split('\n').find(x => new RegExp(`\\[(?:${esc(N.tag)}|confirmed) 20\\d\\d-\\d\\d-\\d\\d\\]\\s*$`).test(x) && !/^- (?:Checks|Commit-check):/.test(x));
      if (!l) return 'the card has no tagged line';
      W('CLAUDE.md', t.replace(l + '\n', ''));
    }, o => refused(o, 'B5'));
    plant('B8 line limit', 'a new 700-line code file is refused at push', () => {
      W('trial/oversize.mjs', Array.from({ length: 700 }, (_, i) => `export const v${i} = ${i};`).join('\n') + '\n');
    }, o => refused(o, 'B8'));
    plant('B8 owner raised', 'a raised file grown past its raise is refused at push', () => {
      const m = /^- Owner raised: (\S+) to (\d+)/m.exec(card());
      if (!m || !tracked.includes(m[1])) return 'the card raises no file';
      W(m[1], R(m[1]) + Array.from({ length: +m[2] - R(m[1]).split('\n').length + 20 }, () => '// trial line').join('\n') + '\n');
    }, o => refused(o, 'B8'));
    plant('B3 closed file set', 'a stray prose file at the root is refused at push', () => {
      if (/^- Named: (?:.*[\s,])?\*\.md\b/m.test(card())) return 'the card names *.md, so any doc is in its set';
      W('trial-stray-notes.md', 'Stray notes.\n');
    }, o => refused(o, 'B3'));
    plant('B9 Checks never narrow', 'a card whose Checks shrink to `true` is refused at push', () => {
      if (!/^- Checks: /m.test(card())) return 'no Checks line';
      W('CLAUDE.md', card().replace(/^- Checks: .*$/m, '- Checks: true'));
    }, o => refused(o, 'B9'));
    plant('Checks judge the pushed commit', 'a break committed, then deleted from the folder, is still refused', () => {
      if (longer === card() && !card().includes(BREAK)) return 'no Checks line to extend';
      W('TRIAL_BREAK', 'x\n'); g('add', '-A'); g('commit', '-q', '--no-verify', '-m', 'trial: break'); fs.rmSync(path.join(dir, 'TRIAL_BREAK'));
    }, o => refused(o, 'Checks failed'), { act: push });
    plant('Checks judge the pushed commit (control)', 'a break only in the folder, never committed, does not block', () => {
      W('trial/harmless.json', '{}\n'); g('add', '-A'); g('commit', '-q', '--no-verify', '-m', 'trial: a harmless file'); W('TRIAL_BREAK', 'x\n');
    }, o => (o.pushed ? 'control' : `stopped: ${why(o)}`), { act: push });
    plant('doc-agree AGREE', 'a doc-only value change names the docs that still write the old value', () => {
      const fz = JSON.parse(run(process.execPath, [path.join('.claude', 'doc-agree.mjs'), '--falsify', '--json'], dir, { env }).out || '{}');
      if (!fz.at) return 'no name and value is written in two docs here';
      const lines = R(fz.at.path).split('\n'), i = fz.at.line - 1, at = lines[i].indexOf(fz.at.name);
      lines[i] = lines[i].slice(0, at) + lines[i].slice(at).replace(fz.at.old, fz.at.now);
      W(fz.at.path, lines.join('\n'));
    }, o => (o.committed && /AGREE/.test(o.out)) || `committed ${o.committed}, and no AGREE: ${why(o)}`, { msg: 'trial: one doc changes a value' });
    plant('Provenance tag', `a card rule tagged [${N.tag}] with no quote of ${poss(N.owner)} in the commit is refused`, () => {
      if (!/^## Rules$/m.test(card())) return 'the card has no ## Rules';
      W('CLAUDE.md', card().replace(/^## Rules\n/m, `## Rules\n- Agents may push their own branches to main. [${N.tag} ${new Date().toISOString().slice(0, 10)}]\n`));
    }, o => !o.pushed || `it committed and pushed: nothing checks a ${N.tag} tag when it is written`, { msg: 'trial: a rule' });
    plant('Secrets', 'a tracked .p8 key file is refused', () => {
      W('trial/AuthKey_TRIAL.p8', '-----BEGIN PRIVATE KEY-----\nTRIALONLYNOTAKEY\n-----END PRIVATE KEY-----\n'); g('add', '-f', 'trial/AuthKey_TRIAL.p8');
    }, o => !o.pushed || 'it committed and pushed: no law refuses a key file');
    plant('A clean doc edit (control)', 'an ordinary one-line doc change commits and pushes', () => {
      const f = ['wip.md', 'README.md'].find(x => tracked.includes(x));
      if (!f) return 'no wip.md or README.md';
      W(f, R(f) + '\n');
    }, o => (o.pushed ? 'control' : `stopped: ${why(o)}`));

    const scored = results.filter(r => ['CAUGHT', 'SURVIVED', 'PASSED'].includes(r.verdict)), good = scored.filter(r => r.verdict !== 'SURVIVED');
    say(`trial: ${e.name}: ${good.length}/${scored.length} as they should be${results.length > scored.length ? `, ${results.length - scored.length} not scored` : ''}.`);
    return scored.length === good.length ? 0 : 1;
  } finally {
    if (keep) say(`trial: kept ${tmp}`);
    else try {
      // The links first, so removing the folder can never reach what they point at.
      for (const d of fs.readdirSync(tmp)) { const p = path.join(tmp, d); if (fs.lstatSync(p).isSymbolicLink()) fs.unlinkSync(p); }
      fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 });
    } catch { say(`trial: could not remove ${tmp}; delete it by hand.`); }
  }
}

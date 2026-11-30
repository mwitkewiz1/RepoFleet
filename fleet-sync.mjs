// fleet-sync.mjs: node fleet.mjs sync <repo> [--dry-run] [--hotfix] [--beta]. Brings the source's kit to one repo as a new
// branch house-<ver> from origin/<default branch>, in a worktree beside the checkout; runs the repo's Checks and house
// check; commits with a Why: line; pushes through the push-guard; opens a pull request the owner merges; removes the
// worktree (the branch stays). It never pushes a default branch. --dry-run works in a temp clone beside the checkout and
// stops before the commit. It refuses frozen, public, personal and kit-less repos (a first install is a migration job), and refuses while
// the source's own house prove fails. A real sync runs only on the 1st (the owner's clock), the monthly rollout;
// --hotfix is the off-cycle path, only on the owner's sign-off in words. A pre-release (house v6-rc1) goes only by
// --beta, any day, one repo at a time on the owner's word; --beta sends nothing else. FLEET_TODAY (YYYY-MM-DD) stands in for today in the self test.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ENV, FL, HERE, N, NEVER, KIT_SRC, PG, SRC, applyPlan, checksLine, clip, esc, now, poss, exec, git, kitOf, lf, sourceKit, plan, readText, run, samePath, tail, verOf, isBeta } from './fleet.mjs';

const say = s => console.log(s);
const stop = (s, code = 1) => { say(`sync: ${s}`); return code; };
const CHECKS_MS = 15 * 60 * 1000;

function defaultBranch(repo) {
  const ls = run('git', ['ls-remote', '--symref', 'origin', 'HEAD'], repo, { timeout: 60000 });
  const m = /^ref: refs\/heads\/(\S+)\s+HEAD/m.exec(ls.out);
  if (m) return m[1];
  const local = git(repo, 'symbolic-ref', '--short', '-q', 'refs/remotes/origin/HEAD');
  return local ? local.replace(/^origin\//, '') : null;
}
const github = url => { const m = /github\.com[:/]+([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(url || ''); return m ? `${m[1]}/${m[2]}` : null; };

export async function sync(roster, name, { dryRun = false, hotfix = false, beta = false } = {}) {
  const e = roster.find(name);
  if (!e) return stop(`${name} is not in the roster (${roster.file}).`, 2);
  if (e.kind !== 'repo') return stop(`refused: ${e.name} is a ${e.kind}, not a repo; only repos get the kit.`);
  if (NEVER[e.state]) return stop(`refused: ${e.name} ${NEVER[e.state](e)}.`);
  if (samePath(e.path, HERE)) return stop(`refused: ${e.name} holds the source; sync sends it to the other repos.`);
  if (!e.kit) return stop(`refused: ${e.name} has no kit. A first install is its own migration job, with ${poss(N.owner)} rulings first; sync only brings a kit repo up to ${SRC}.`);
  const kit = sourceKit(), ver = verOf(kit), pre = isBeta(kit);
  // A beta goes to one repo at a time, only on the owner's word; a release never goes as one.
  if (pre && !beta && !dryRun) return stop(`refused: ${SRC} at ${kit}, a pre-release. It goes to one repo at a time as a beta, only on ${poss(N.owner)} word: sync ${e.name} --beta. --dry-run works any day.`);
  if (beta && !pre) return stop(`refused: --beta sends a pre-release, and ${SRC} at ${kit ?? 'no version'} is a release. A release goes on the 1st.`);
  // One kit rollout a month: a real sync waits for the 1st unless the owner signed off a hotfix.
  const today = process.env.FLEET_TODAY || now().split(' ')[1];
  if (!dryRun && !hotfix && !beta && !/-01$/.test(today)) return stop(`refused: kits roll out on the 1st, and today is ${today}. Off-cycle only as a hotfix ${N.owner} signed off in words: sync ${e.name} --hotfix. --dry-run works any day.`);
  if (!fs.existsSync(e.path) || git(e.path, 'rev-parse', '--is-inside-work-tree') !== 'true') return stop(`${e.name}: ${e.path} is not a git repo on this machine.`);
  if (!ver) return stop("kit/.claude/house.mjs has no KIT line with a version, so there is nothing to name the branch after.");
  const f = run('git', ['fetch', '--quiet', 'origin'], e.path, { timeout: 120000 });
  if (!f.ok) return stop(`git fetch origin failed in ${e.name}: ${clip(lf(f.err).trim(), 300)}`);
  const def = defaultBranch(e.path), branch = `house-${ver}`, base = `refs/remotes/origin/${def}`;
  if (!def || !git(e.path, 'rev-parse', '--verify', '-q', base)) return stop(`${e.name}: cannot find origin's default branch.`);
  if (branch === def || /^(main|master)$/.test(branch)) return stop(`refused: ${branch} is a default branch name; sync never pushes one.`);
  const old = kitOf(git(e.path, 'show', `${base}:.claude/house.mjs`));
  if (!old) return stop(`refused: origin/${def} in ${e.name} has no .claude/house.mjs. A first install is a migration job, not a sync.`);
  // A version goes to a repo once: its branch stays after the push, merged or not. A changed kit needs a new version.
  const again = 'A change to the kit gets a new version (const KIT in kit/.claude/house.mjs), and so a new branch.';
  if (git(e.path, 'rev-parse', '--verify', '-q', `refs/heads/${branch}`)) return stop(`refused: ${e.name} already has a branch ${branch}, merged or not. ${again}`);
  const ls = run('git', ['ls-remote', '--heads', 'origin', branch], e.path, { timeout: 60000 });
  if (!ls.ok) return stop(`git ls-remote failed in ${e.name}: ${clip(lf(ls.err).trim(), 300)}`);
  if (ls.out.trim()) return stop(`refused: origin already has ${branch} for ${e.name}, merged or not. ${again}`);

  say(`sync: ${e.name} has ${old} on origin/${def}; ${SRC} at ${kit}. Running ${poss(SRC)} house prove first.`);
  const p = run(process.execPath, [path.join(KIT_SRC, '.claude', 'house.mjs'), 'prove'], KIT_SRC, { timeout: 10 * 60 * 1000 });
  if (!p.ok) return stop(`refused: ${poss(SRC)} house prove fails, so the kit is not fit to send. Its last lines:\n${tail(p.out + p.err, 15)}`);
  say(`sync: ${poss(SRC)} house prove passed (${lf(p.out).trim().split('\n').pop()})`);

  let dir, tmp = null;
  if (dryRun) {
    // Beside the checkout, as the push-guard's tree is, so a Checks line that reads a sibling repo (../<name>) finds it;
    // dotted, so status passes over it; the temp folder only if that folder takes no writes.
    try { tmp = fs.mkdtempSync(path.join(path.dirname(e.path), `.sync-${path.basename(e.path)}-`)); } catch { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fleet-sync-')); }
    dir = tmp;
    for (const [args, cwd] of [[['clone', '--quiet', '--shared', '--no-checkout', e.path, dir], path.dirname(tmp)],
      // All of origin as the repo last fetched it, never its local branches: a Checks line that reads origin/<branch>
      // (a repo's own law checker may read a gate branch) saw a stale local branch and failed the dry run falsely.
      [['fetch', '--quiet', '--no-tags', e.path, '+refs/remotes/origin/*:refs/remotes/origin/*'], dir], [['checkout', '-q', '--no-track', '-b', branch, base], dir]]) {
      const r = run('git', args, cwd);
      if (!r.ok) { fs.rmSync(tmp, { recursive: true, force: true }); return stop(`temp clone failed (git ${args[0]}): ${clip(lf(r.err).trim(), 300)}`); }
    }
    say(`sync --dry-run: temp clone of ${e.name} at origin/${def}, on a new branch ${branch} (never pushed).`);
  } else {
    dir = path.join(path.dirname(e.path), `${path.basename(e.path)}-house-${ver}`);
    if (fs.existsSync(dir)) return stop(`refused: ${dir} already exists.`);
    const r = run('git', ['worktree', 'add', '--quiet', '--no-track', '-b', branch, dir, base], e.path);
    if (!r.ok) return stop(`git worktree add failed: ${clip(lf(r.err).trim(), 300)}`);
    say(`sync: worktree ${dir} on a new branch ${branch} from origin/${def}.`);
  }
  // Nothing committed yet: undo leaves the repo as it was (the temp clone, or the worktree and its empty new branch),
  // and names whatever it could not remove, since the next sync refuses while it is there.
  const undo = () => {
    if (tmp) {
      try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }); } catch {}
      if (fs.existsSync(tmp)) say(`sync: the temp clone ${tmp} could not be removed; delete that folder by hand.`);
      return;
    }
    const w = run('git', ['worktree', 'remove', '--force', dir], e.path), b = run('git', ['branch', '-D', branch], e.path);
    const left = [!w.ok || fs.existsSync(dir) ? `the worktree ${dir} (git worktree remove --force "${dir}")` : '', !b.ok ? `the branch ${branch} (git branch -D ${branch})` : ''].filter(Boolean);
    if (left.length) say(`sync: could not remove ${left.join(' and ')}: ${clip(lf(w.err + b.err).trim(), 200)}. Remove it by hand in ${e.path}; the next sync refuses while it is there.`);
  };
  let committed = false;
  try {
    const todo = plan(dir);
    if (!todo.length) { undo(); say(`sync: ${e.name} is already in step with ${SRC} (${kit}) on origin/${def}; nothing to send.`); return 0; }
    const blocked = todo.find(t => t.blocked);
    if (blocked) { undo(); return stop(`${e.name}: ${blocked.rel} ${blocked.why}.`); }
    applyPlan(dir, todo);
    for (const t of todo) say(`  ${t.rel} ${t.why}`);
    const checks = checksLine(readText(path.join(dir, 'CLAUDE.md')));
    if (!checks) { undo(); return stop(`${e.name}'s card has no "- Checks:" line, so nothing can show the kit fits; fix the card first.`); }
    const c = await exec(checks, null, dir, { shell: true, timeout: CHECKS_MS, env: ENV }); // a timeout ends the whole tree
    if (!c.ok) { undo(); return stop(`Checks ${c.timedOut ? `timed out after ${CHECKS_MS / 60000} min (their processes were ended)` : `failed (exit ${c.code})`}: ${checks}\n${tail(c.out + c.err)}`); }
    say(`sync: Checks passed: ${checks}`);
    const h = run(process.execPath, [path.join('.claude', 'house.mjs'), 'check'], dir);
    if (!h.ok) { undo(); return stop(`house check found blocking lines with the new kit:\n${tail(h.out + h.err)}`); }
    say(`sync: ${lf(h.out).trim().split('\n').pop()}`);
    if (sourceKit() !== kit) { undo(); return stop(`${SRC} moved from ${kit} to ${sourceKit()} during the sync; nothing was sent. Run it again.`); }
    const files = [...new Set(todo.map(t => t.rel))];
    let add = run('git', ['add', '--', ...files], dir);
    for (const t of todo.filter(t => t.exec)) if (add.ok) add = run('git', ['add', '--chmod=+x', '--', t.rel], dir);
    if (!add.ok) { undo(); return stop(`git add failed: ${clip(lf(add.err).trim(), 300)}`); }
    if (dryRun) {
      say(lf(run('git', ['diff', '--cached', '--stat'], dir).out).trimEnd());
      for (const t of todo.filter(t => t.exec)) say(`  ${t.rel} would be mode ${(git(dir, 'ls-files', '-s', '--', t.rel) || '?').split(/\s+/)[0]}`);
      undo();
      say(`sync --dry-run: stopped before the commit; nothing was committed, pushed or opened, and the temp clone is gone.`);
      return 0;
    }
    const from = git(HERE, 'log', '-1', '--format=%h %s', '--', 'kit');
    const subject = `house ${ver}: ${old === kit ? `kit files back in step with ${poss(FL)} ${SRC}` : `the kit from ${poss(FL)} ${SRC} (was ${old})`}`;
    const why = `Why: ${e.name} had ${old} and ${poss(FL)} ${SRC} is at ${kit}. The kit is the same in every repo and reaches a repo only through a pull request ${N.owner} merges.`;
    const msg = [subject, '', ...(from ? [`From ${FL} kit/ at ${from}.`] : []), `Files: ${files.join(', ')}.`, '', why, ''].join('\n');
    const cm = run('git', ['commit', '-q', '-F', '-'], dir, { input: msg });
    if (!cm.ok) { undo(); return stop(`git commit failed: ${clip(lf(cm.out + cm.err).trim(), 300)}`); }
    committed = true;
    // The push-guard checks the push: core.hooksPath=.githooks runs the new kit's pre-push in this worktree.
    const push = await exec('git', ['-c', 'core.hooksPath=.githooks', 'push', 'origin', `refs/heads/${branch}:refs/heads/${branch}`], dir, { timeout: CHECKS_MS + 60000, env: ENV, tree: true });
    for (const l of lf(push.err).split('\n')) if (new RegExp(`${esc(PG)}|^house:`, 'i').test(l)) say(l);
    if (!push.ok) return stop(`push ${push.timedOut ? `timed out after ${(CHECKS_MS + 60000) / 60000} min (its processes were ended)` : 'refused'}. The worktree stays at ${dir} with the commit on ${branch}: fix what ${PG} named there, commit, push again.\n${tail(push.err, 15)}`);
    say(`sync: pushed ${branch} to origin.`);
    const repo = github(git(dir, 'remote', 'get-url', 'origin'));
    if (!repo) say('no PR: not a GitHub remote');
    else {
      const body = [why.replace(/^Why: /, ''), '', 'What changes:', ...todo.map(t => `- ${t.rel} ${t.why}`), '',
        `Made by node fleet.mjs sync ${e.name}. Merge it to take ${kit}; close it to skip.`].join('\n');
      const pr = run('gh', ['pr', 'create', '--repo', repo, '--base', def, '--head', branch, '--title', subject, '--body', body], dir, { timeout: 120000 });
      say(pr.ok ? `PR: ${lf(pr.out).trim().split('\n').pop()}`
        : `sync: ${branch} is pushed, but gh pr create failed (${clip(lf(pr.err).trim(), 200)}). Open it at https://github.com/${repo}/compare/${def}...${branch}`);
    }
    const rm = run('git', ['worktree', 'remove', '--force', dir], e.path);
    say(rm.ok ? `sync: worktree removed; branch ${branch} stays.` : `sync: worktree ${dir} could not be removed (${clip(lf(rm.err).trim(), 200)}); the branch is pushed.`);
    return 0;
  } catch (err) {
    if (!committed) undo();
    return stop(`failed: ${err.message}${committed ? `; the commit stays on ${branch} in ${dir}` : ''}`);
  }
}

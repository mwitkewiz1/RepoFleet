// fleet-bridge.mjs: the user-level hooks, run as node fleet.mjs bridge | prompt. bridge (SessionStart) prints the
// fleet when a session starts outside any repo, after pulling the roster's repo fast-forward only; prompt
// (UserPromptSubmit) prints the house temper line there. Inside a repo both print nothing: its own kit speaks.
import fs from 'node:fs';
import path from 'node:path';
import { FL, HERE, HOUSE_RULES, KIT_SRC, N, NAMES_FILE, READ, clip, poss, formatShort, gather, git, json, lf, plural, run, samePath } from './fleet.mjs';

const BRIDGE_CHARS = 8000; // the bridge's own output cap

function readStdin() {
  try { if (process.stdin.isTTY) return ''; } catch { return ''; }
  const chunks = [], buf = Buffer.alloc(65536), until = Date.now() + 3000;
  for (let n = 1; n;) {
    try { n = fs.readSync(0, buf, 0, buf.length, null); } catch (e) { if (e.code === 'EAGAIN' && Date.now() < until) continue; break; }
    if (n) chunks.push(Buffer.from(buf.subarray(0, n)));
  }
  return Buffer.concat(chunks).toString('utf8');
}
const insideRepo = cwd => {
  try { return fs.existsSync(cwd) && run('git', ['rev-parse', '--is-inside-work-tree'], cwd, { env: READ, timeout: 5000 }).out.trim() === 'true'; }
  catch { return false; }
};
const hookCwd = inp => (typeof inp.cwd === 'string' && inp.cwd ? inp.cwd : process.cwd());
export async function bridge(a) {
  try {
    const cwd = hookCwd(json(readStdin()));
    if (insideRepo(cwd)) return 0;
    const head = [`${N.cap(FL)}: this session started in ${cwd}, which is not inside any git repo.`,
      "Work goes best when a session starts in the repo's own folder: that repo's card, house rules and start digest load there, and none of them load here.",
      `Before working from here, read ${poss(FL)} house rules: ${HOUSE_RULES}`];
    const fresh = freshen(path.resolve(a.roster ?? path.join(HERE, 'roster.json')));
    if (fresh) head.push(fresh);
    let body = '';
    try { body = formatShort(await gather({ roster: a.roster, fetch: false, short: true })); } catch (e) { body = `Fleet status unavailable: ${e.message}`; }
    process.stdout.write(clip([...head, body].join('\n'), BRIDGE_CHARS) + '\n');
  } catch {}
  return 0;
}
// The roster is only as fresh as its repo's checkout: a new repo pushed from elsewhere reads as "not in the roster" until
// it is pulled. Fast-forward only, and only on a clean, unlocked main checkout; otherwise say so. null: nothing to say.
function freshen(file) {
  const top = git(path.dirname(file), 'rev-parse', '--show-toplevel');
  if (!top) return null;
  const f = run('git', ['fetch', '--quiet'], top, { timeout: 8000 });
  if (!f.ok) return `${N.cap(FL)}: git fetch ${f.timedOut ? 'timed out' : 'failed'}, so the roster may be stale.`;
  const up = git(top, 'rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}');
  if (!up) return null;
  const [ahead, behind] = (git(top, 'rev-list', '--left-right', '--count', 'HEAD...@{u}') || '0 0').split(/\s+/).map(Number);
  if (!behind) return null;
  const dirs = (git(top, 'rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir') || '').split('\n');
  const why = ahead ? `${plural(ahead, 'local commit')} not on ${up}` : (git(top, 'status', '--porcelain') ?? 'x') ? 'uncommitted changes'
    : dirs.length === 2 && !samePath(dirs[0], dirs[1]) ? 'a linked worktree' : fs.existsSync(path.join(dirs[0] || '', 'index.lock')) ? 'index.lock present' : '';
  if (why) return `${N.cap(FL)}: the roster's repo is ${plural(behind, 'commit')} behind ${up}; not pulled (${why}), so the roster may be stale.`;
  const m = run('git', ['merge', '--ff-only', '--quiet', '@{u}'], top);
  return m.ok ? `${N.cap(FL)}: pulled ${plural(behind, 'commit')} from ${up}, so the roster is fresh.` : `${N.cap(FL)}: fast-forward from ${up} failed (${clip(lf(m.err).trim(), 120)}), so the roster may be stale.`;
}
export function prompt() {
  try {
    const raw = readStdin();
    if (insideRepo(hookCwd(json(raw)))) return 0;
    // The kit's prompt line with the fleet's names: outside any repo there is no repo names.json to read.
    const env = fs.existsSync(NAMES_FILE) ? { ...process.env, HOUSE_NAMES: NAMES_FILE } : undefined;
    const r = run(process.execPath, [path.join(KIT_SRC, '.claude', 'house.mjs'), 'prompt'], HERE, { input: raw, timeout: 8000, env });
    if (r.out.trim()) process.stdout.write(r.out.endsWith('\n') ? r.out : r.out + '\n');
  } catch {}
  return 0;
}

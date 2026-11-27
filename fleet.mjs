#!/usr/bin/env node
// fleet.mjs: the fleet tool, one screen for every repo in your roster and the kit's rollout to them. Modes:
//   status [--no-fetch] [--json] [--all]  one screen for the whole fleet; read-only apart from git fetch
//   status ... --fleet <dir>              the same for cloud clones in one folder, named as on GitHub (a cloud routine)
//   diff <repo>                           kit files that differ between kit/ (the source) and that repo
//   sync <repo> [--dry-run] [--hotfix] [--beta]    the source's kit to one repo as a house-<ver> branch and a PR the owner merges (fleet-sync.mjs)
//   new <Name> --role "<line>" [--path <dir>] [--github o/n] [--public]  the kit at birth and a roster entry (fleet-new.mjs)
//   bridge                                user-level SessionStart hook: fleet status when a session starts outside any repo;
//                                         it first pulls the roster's repo (fast-forward only) or says the roster may be stale
//   prompt                                user-level UserPromptSubmit hook: the house temper line outside any repo
//   skill                                 copies skills/fleet into your personal skills, a real folder (not a link)
//                                         so the app's Customize can list it and every session on this machine has /fleet;
//                                         status names the copy when it's missing, a link, or out of date
//   prove [--names <file>]                the self test, in temp dirs only (fleet-prove.mjs), under that names.json if given
//   trial <repo> [--keep]                 the kit's hard test on one repo's real tree: one planted break per law, in a temp
//                                         copy with its own remote; CAUGHT or SURVIVED each (fleet-trial.mjs)
// bridge and prompt live in fleet-bridge.mjs. Your names for the pieces live in names.json beside this file, in the shape
// kit/.claude/names.mjs reads; file names, modes and JSON keys stay plain, and every message uses your names.
// Every mode takes --roster <file> (default: roster.json beside this file). Node 24, no dependencies, Windows and
// Linux; text is compared CRLF->LF. Only sync and new write to a repo: sync a new branch, its worktree and a PR; new a
// brand-new repo's first local commit. The bridge may fast-forward the roster's own repo.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULTS, clock, esc, names } from './kit/.claude/names.mjs';
export { esc };

export const SELF = fileURLToPath(import.meta.url);
export const HERE = path.dirname(SELF);
export const KIT_SRC = path.join(HERE, 'kit');
export const SKILL = path.join(HERE, 'skills', 'fleet'); // the fleet tool's own skill, not kit: its one home
export const HOUSE_RULES = path.join(KIT_SRC, '.claude', 'rules', 'house.md');
export const IGNORE = ['.claude/worktrees/', '.claude/settings.local.json'];
export const NAMES_FILE = path.join(HERE, 'names.json'), N = names(HERE, NAMES_FILE);
export const poss = s => (/s$/i.test(s) ? `${s}'` : `${s}'s`); // "tools" -> "tools'", "the source" -> "the source's"
const bare = s => s.replace(/^the\s+/i, '');
export const FL = N.pieces.fleet, PG = N.pieces.pushGuard, DK = bare(N.pieces.docKeeper);
export const SRC = N.pieces.kit === DEFAULTS.pieces.kit ? 'the source' : N.pieces.kit; // kit/, where the kit is changed
// States that never get the kit, and why sync says no. status skips the doc-keeper in them too (without --all).
export const NEVER = {
  frozen: e => `is frozen${e.note ? ' ' + e.note : ''}: ${FL} never syncs to it`,
  public: () => 'is public: it never gets the kit',
  personal: () => `is ${poss(N.owner)} personal list: it never gets the kit`,
};
const FETCH_MS = 10000, BUSY = 10; // fetch wait, processes at once

export const lf = s => String(s ?? '').replace(/\r\n/g, '\n');
export const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
export const clip = (s, n) => (s.length <= n ? s : s.slice(0, Math.max(0, n - 1)) + '…');
export const tail = (s, n = 30) => lf(s).trimEnd().split('\n').slice(-n).join('\n');
export const readText = p => { try { return fs.readFileSync(p, 'utf8'); } catch { return null; } };
export const samePath = (a, b) => {
  // realpath: a short 8.3 name (C:\Users\RUNNER~1) or a symlinked temp dir is the same folder as git's long path.
  const n = p => { let r = path.resolve(p); try { r = fs.realpathSync.native(r); } catch {} return r.replace(/[\\/]+$/, ''); };
  return process.platform === 'win32' ? n(a).toLowerCase() === n(b).toLowerCase() : n(a) === n(b);
};
export const ENV = (() => {
  const e = { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' };
  for (const k of Object.keys(e)) if (/^GIT_(DIR|WORK_TREE|INDEX_FILE|OBJECT_DIRECTORY|COMMON_DIR|PREFIX|ALTERNATE_OBJECT_DIRECTORIES)$/.test(k)) delete e[k];
  return e;
})();
export const READ = { ...ENV, GIT_OPTIONAL_LOCKS: '0' }; // status and friends never take the index lock another session may need

// ---------- processes ----------
export function run(cmd, args, cwd, o = {}) {
  const r = spawnSync(cmd, args ?? [], { cwd, input: o.input, env: o.env ?? ENV, encoding: 'utf8', maxBuffer: 1 << 30,
    windowsHide: true, shell: !!o.shell, timeout: o.timeout });
  const timedOut = r.error?.code === 'ETIMEDOUT';
  return { ok: r.status === 0, code: r.status, out: r.stdout ?? '', err: (r.stderr ?? '') + (r.error && !timedOut ? r.error.message : ''), timedOut };
}
export const git = (cwd, ...a) => { const r = run('git', a, cwd); return r.ok ? r.out.replace(/\s+$/, '') : null; };

let busy = 0; const waiting = [];
const slot = () => new Promise(res => { if (busy < BUSY) { busy++; res(); } else waiting.push(res); });
const free = () => { const next = waiting.shift(); if (next) next(); else busy--; };
// A timeout ends the whole process tree: ending only a shell or git leaves what it started (node --test, a hook)
// running and holding the folder. On Windows taskkill /T does it; elsewhere the child leads its own process group.
function killTree(p, group) {
  try {
    if (process.platform === 'win32' && p.pid) spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { windowsHide: true, timeout: 15000 });
    else if (group && p.pid) process.kill(-p.pid, 'SIGKILL');
  } catch {}
  try { p.kill('SIGKILL'); } catch {}
}
// exec: async run; o.shell runs cmd as one shell line (args unused), o.tree ends the whole tree on a timeout.
export async function exec(cmd, args, cwd, o = {}) {
  await slot();
  try {
    return await new Promise(res => {
      let out = '', err = '', timedOut = false, timer = null, p;
      const end = (code, e = '') => { clearTimeout(timer); res({ ok: code === 0 && !timedOut, code, out, err: err + e, timedOut }); };
      const group = !!(o.shell || o.tree) && process.platform !== 'win32';
      const opt = { cwd, env: o.env ?? READ, windowsHide: true, shell: !!o.shell, detached: group };
      try { p = o.shell ? spawn(cmd, opt) : spawn(cmd, args ?? [], opt); } catch (e) { end(null, e.message); return; }
      p.stdout.setEncoding('utf8').on('data', d => { out += d; });
      p.stderr.setEncoding('utf8').on('data', d => { err += d; });
      p.on('error', e => end(null, e.message));
      p.on('close', code => end(code));
      p.stdin.on('error', () => {});
      p.stdin.end(o.input ?? '');
      if (o.timeout) timer = setTimeout(() => { timedOut = true; if (o.shell || o.tree) killTree(p, group); else p.kill(); }, o.timeout);
    });
  } finally { free(); }
}
const ag = async (cwd, ...a) => { const r = await exec('git', a, cwd); return r.ok ? r.out.replace(/\s+$/, '') : null; };

export const json = s => { try { return JSON.parse(lf(s).replace(/^\uFEFF/, '')) || {}; } catch { return {}; } };

export function now(d = new Date()) { const c = clock(N, d); return `${c.day} ${c.date} ${c.hm} ${N.city}`; } // on the owner's clock
function ago(sec) {
  const m = Math.max(0, Date.now() / 1000 - sec) / 60;
  if (m < 60) return `${Math.round(m)} min ago`;
  if (m < 48 * 60) return `${Math.round(m / 60)} h ago`;
  if (m < 14 * 1440) return `${Math.round(m / 1440)} d ago`;
  return m < 60 * 1440 ? `${Math.round(m / 10080)} wk ago` : `${Math.round(m / 43200)} mo ago`;
}

// ---------- the roster ----------
export function loadRoster(file) {
  file = path.resolve(file ?? path.join(HERE, 'roster.json'));
  // Strict: a roster that cannot be read must stop the tool, never read as an empty fleet with nothing waiting on the owner.
  let j;
  try { j = JSON.parse(lf(fs.readFileSync(file, 'utf8')).replace(/^﻿/, '')); } catch (e) { throw new Error(`${file} is not a readable roster: ${e.message}`); }
  if (!Array.isArray(j?.fleet)) throw new Error(`${file} has no "fleet" list, so it is not a roster.`);
  const dir = path.dirname(file);
  let fleet = j.fleet.map(e =>({ ...e, path: path.resolve(dir, e.path) }));
  // --fleet <dir> (cloud routines): repos are clones in one folder, named as on GitHub; worktrees and copies don't exist there.
  const away = process.env.FLEET_FLEET_DIR;
  if (away) {
    const names = fs.existsSync(away) ? fs.readdirSync(away) : [];
    const at = gh => { const n = gh.split('/').pop(); return path.join(away, names.find(d => d.toLowerCase() === n.toLowerCase()) ?? n); };
    fleet = fleet.filter(e => e.kind === 'repo' && e.github).map(e => ({ ...e, path: at(e.github) }));
  }
  const find = n => fleet.find(e => e.name.toLowerCase() === String(n ?? '').toLowerCase());
  return { file, fleet, find };
}

// ---------- the kit: what kit/ holds, and what a repo lacks of it ----------
export const kitOf = text => (/const KIT\s*=\s*['"`]([^'"`]+)['"`]/.exec(lf(text)) || [])[1] ?? null;
export const sourceKit = (src = KIT_SRC) => kitOf(readText(path.join(src, '.claude', 'house.mjs')));
export const verOf = kit => (/\bv\d[\w.-]*/.exec(kit || '') || [])[0] ?? null; // 'house v3' -> 'v3', 'house v6-rc1' -> 'v6-rc1'
// A pre-release (house v6-rc1) is a beta: it goes to one repo at a time on the owner's word, before the 1st.
export const isBeta = kit => /-rc\d+$/.test(verOf(kit) ?? '');
const major = kit => +(/\bv(\d+)/.exec(kit || '') || [])[1] || 0;
// A repo on a beta of a version the source hasn't reached: the 1st brings it the release, so status asks nothing of it.
export const onBeta = k => isBeta(k.have) && major(k.have) > major(k.src);
export function kitFiles(src = KIT_SRC) {
  const out = [];
  const walk = (abs, rel) => {
    for (const d of fs.readdirSync(abs, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const a = path.join(abs, d.name), r = `${rel}/${d.name}`;
      if (d.isDirectory()) { if (r !== '.claude/worktrees') walk(a, r); }
      // A repo's names.json is its own: plan() brings yours only to a repo without one.
      else if (!['.claude/settings.json', '.claude/settings.local.json', '.claude/names.json'].includes(r)) out.push({ rel: r, src: a });
    }
  };
  for (const top of ['.claude', '.githooks']) if (fs.existsSync(path.join(src, top))) walk(path.join(src, top), top);
  return out;
}
const kitSettings = () => json(readText(path.join(KIT_SRC, '.claude', 'settings.json')) ?? '{}');
const kitAttrs = () => lf(readText(path.join(KIT_SRC, 'gitattributes')) ?? '').split('\n').map(s => s.trim()).filter(s => s && !s.startsWith('#'));

// Settings: the kit's keys win, the repo's own keys stay. In hooks, a hook that runs .claude/house.mjs is the kit's and is
// replaced by the source's; the repo's other hooks stay, each in its own group with its matcher, even a group it shared
// with the kit's. Arrays keep the repo's items and add the kit's missing ones.
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const kitHook = entry => JSON.stringify(entry).includes('.claude/house.mjs');
const ownPart = group => { // a hook group without the kit's hooks, or null when only the kit's were in it
  if (!isObj(group) || !Array.isArray(group.hooks)) return kitHook(group) ? null : group;
  const hooks = group.hooks.filter(x => !kitHook(x));
  return hooks.length === group.hooks.length ? group : hooks.length ? { ...group, hooks } : null;
};
function mergeValue(mine, theirs) {
  if (isObj(mine) && isObj(theirs)) { const o = { ...mine }; for (const [k, v] of Object.entries(theirs)) o[k] = mergeValue(mine[k], v); return o; }
  if (Array.isArray(mine) && Array.isArray(theirs)) {
    const have = new Set(mine.map(x => JSON.stringify(x)));
    return [...mine, ...theirs.filter(x => !have.has(JSON.stringify(x)))];
  }
  return structuredClone(theirs);
}
export function mergeSettings(own, kit) {
  const out = structuredClone(isObj(own) ? own : {});
  for (const [k, v] of Object.entries(kit)) {
    if (k !== 'hooks' || !isObj(v)) { out[k] = mergeValue(out[k], v); continue; }
    const h = isObj(out.hooks) ? { ...out.hooks } : {};
    for (const [ev, list] of Object.entries(v)) h[ev] = [...structuredClone(list), ...(Array.isArray(h[ev]) ? h[ev] : []).map(ownPart).filter(Boolean)];
    out.hooks = h;
  }
  return out;
}

const indexMode = (dir, rel) => (git(dir, 'ls-files', '-s', '--', rel) || '').split(/\s+/)[0] || null;
// What a working tree lacks of the kit: [{ rel, why, text (to write, or null), exec, blocked }]. Never writes.
export function plan(dir) {
  const todo = [], read = rel => readText(path.join(dir, rel));
  for (const { rel, src } of kitFiles()) {
    const want = lf(readText(src)), have = read(rel), hook = rel.startsWith('.githooks/');
    const same = have != null && lf(have) === want, mode = hook ? indexMode(dir, rel) : null;
    const why = have == null ? 'missing' : !same ? 'differs' : hook && mode !== '100755' ? `is not executable in git (${mode ? 'mode ' + mode : 'untracked'})` : null;
    // A repo's own pre-commit is its guard: replaced with no Commit-check line to carry it, that guard would stop silently.
    const own = rel === '.githooks/pre-commit' && have != null && !same && !/^- Commit-check: /m.test(lf(read('CLAUDE.md') ?? ''));
    if (own) todo.push({ rel, why: 'is the repo\'s own guard: give its card a "- Commit-check:" line that runs it first, or the kit would silently replace it', text: null, blocked: true });
    else if (why) todo.push({ rel, why, text: same ? null : want, exec: hook });
  }
  const nm = '.claude/names.json', mine = readText(NAMES_FILE);
  if (mine != null && read(nm) == null) todo.push({ rel: nm, why: 'missing (the fleet\'s names.json)', text: lf(mine) });
  const sp = '.claude/settings.json', ownText = read(sp);
  let own = null, bad = false;
  if (ownText != null) try { own = JSON.parse(lf(ownText).replace(/^\uFEFF/, '')); } catch { bad = true; }
  if (bad) todo.push({ rel: sp, why: 'is not valid JSON (fix it by hand first)', text: null, blocked: true });
  else {
    const merged = mergeSettings(own, kitSettings()), base = isObj(own) ? own : {};
    const keys = Object.keys(merged).filter(k => JSON.stringify(merged[k]) !== JSON.stringify(base[k]));
    // A plain value the repo set itself and the kit sets otherwise is replaced: say so, so the pull request shows it.
    const swap = keys.filter(k => base[k] !== undefined && !isObj(base[k]) && !Array.isArray(base[k])), add = keys.filter(k => !swap.includes(k));
    const why = [add.length ? `lacks ${poss(SRC)} ${add.join(', ')}` : '', ...swap.map(k => `${poss(SRC)} ${k} replaces its own (${clip(JSON.stringify(base[k]), 40)})`)].filter(Boolean).join('; ');
    if (own == null || keys.length) todo.push({ rel: sp, why: own == null ? 'missing' : why, text: JSON.stringify(merged, null, 2) + '\n' });
  }
  // A kit file the repo's .gitignore hides would never reach a commit (a repo may ignore all of .claude/ and un-ignore the
  // kit's files by name). One whose folder isn't hidden gets its own "!" line, so a new kit file reaches it; one inside a
  // hidden folder (a "dir/" pattern, not "dir/*") stops the sync, to be un-ignored by hand, unless that folder is hidden only
  // by its parent's "dir/*" (as .claude/skills/*): then the folder gets the "!" line, so a new kit skill reaches it.
  const unhide = [];
  for (const l of lf(run('git', ['check-ignore', '-v', ...kitFiles().map(k => k.rel), sp], dir).out).split('\n').filter(Boolean)) {
    const [, src, pat, rel] = /^(.*:\d+):(.*)\t(.*)$/.exec(l) || []; // -v also prints the paths a "!" line un-ignores
    if (!rel || pat.startsWith('!')) continue;
    const up = path.posix.dirname(rel), hidden = !/\/\*+$/.test(pat) || (up !== '.' && run('git', ['check-ignore', '-q', up], dir).ok);
    const [, , upPat] = /^(.*:\d+):(.*)\t/.exec(lf(run('git', ['check-ignore', '-v', up + '/'], dir).out)) || [];
    const byParent = upPat === `${path.posix.dirname(up)}/*`; // git can't say whether a missing parent folder is un-ignored
    if (/^\.gitignore:/.test(src) && !hidden) unhide.push('!' + rel);
    else if (/^\.gitignore:/.test(src) && byParent) unhide.push(`!${up}/`);
    else todo.push({ rel, why: `is ignored by git (${src}): un-ignore exactly the kit's files`, text: null, blocked: true });
  }
  for (const [rel, want] of [['.gitattributes', kitAttrs()], ['.gitignore', [...new Set([...IGNORE, ...unhide])]]]) {
    const cur = lf(read(rel) ?? ''), have = new Set(cur.split('\n').map(s => s.trim())), miss = want.filter(l => !have.has(l));
    if (miss.length) todo.push({ rel, why: `lacks ${miss.join(', ')}`, text: cur + (cur && !cur.endsWith('\n') ? '\n' : '') + miss.join('\n') + '\n' });
  }
  return todo;
}
export function applyPlan(dir, todo) {
  for (const t of todo) {
    if (t.blocked) throw new Error(`${t.rel} ${t.why}`);
    const p = path.join(dir, t.rel);
    if (t.text != null) { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t.text); }
    if (t.exec) try { fs.chmodSync(p, 0o755); } catch {}
  }
}
export function checksLine(card) {
  for (const l of lf(card).split('\n')) {
    const m = /^- Checks: (.*)$/.exec(l);
    if (m) return m[1].replace(new RegExp(`(?:\\s*\\[(?:${esc(N.tag)}|owner|confirmed|proposed|check|lesson|claude)\\b[^\\]]*\\])+\\s*$`), '').trim() || null;
  }
  return null;
}
export function needsOf(text) {
  if (text == null) return { board: false };
  const L = lf(text).split('\n'), i = L.findIndex(l => new RegExp(`^## ${esc(N.needs)}\\s*$`).test(l));
  if (i < 0) return { board: true, heading: false, sections: L.filter(l => /^## /.test(l)).length };
  const items = []; let open = false; // an item's deeper-indented, non-bullet lines are its own (house.mjs units())
  for (const l of L.slice(i + 1)) {
    if (/^#{1,2} /.test(l)) break;
    if (/^- /.test(l)) { items.push(l); open = true; }
    else if (open && /^\s{2,}\S/.test(l) && !/^\s*[-*+] /.test(l)) items[items.length - 1] += ' ' + l.trim();
    else open = false;
  }
  const dated = items.map(t => ({ id: (/^- (N\d+)\b/.exec(t) || [])[1] ?? null, date: ([...t.matchAll(/\[(\d{4}-\d{2}-\d{2})\]/g)].pop() || [])[1] ?? null }))
    .filter(x => x.date).sort((a, b) => a.date.localeCompare(b.date));
  return { board: true, heading: true, count: items.length, oldest: dated[0] ?? null };
}

// Outcomes: Open items, the oldest one's age, and how many left the board in the last 7 days (titles in wip.md's Open
// a week ago, or at the first commit if the repo is younger, that are gone now). Done is a deleted item (house.md).
const openTitles = text => {
  const L = lf(text ?? '').split('\n'), i = L.findIndex(l => /^## Open\s*$/.test(l)), out = [];
  if (i < 0) return out;
  for (const l of L.slice(i + 1)) {
    if (/^#{1,2} /.test(l)) break;
    const m = /^- \*\*(.+?)\*\*(?:\s*\[(\d{4}-\d{2}-\d{2})\])?/.exec(l);
    if (m) out.push({ title: m[1], date: m[2] ?? null });
  }
  return out;
};
async function openOf(dir, text) {
  if (text == null) return null;
  const now = openTitles(text), dates = now.map(x => x.date).filter(Boolean).sort();
  const base = (await ag(dir, 'rev-list', '-1', '--before=7.days.ago', 'HEAD')) || ((await ag(dir, 'rev-list', '--max-parents=0', 'HEAD')) || '').split('\n').pop();
  const then = base ? openTitles(await ag(dir, 'show', `${base}:wip.md`)) : [], have = new Set(now.map(x => x.title));
  return { count: now.length, oldest: dates[0] ?? null, closed7: then.filter(x => !have.has(x.title)).length };
}

// ---------- status: gather ----------
// Every uncommitted file, one line each: plain git status shows a wholly untracked folder as one line, whatever it holds.
const STATUS = ['status', '--porcelain', '--untracked-files=all'];
async function fetchAll(repos) {
  const out = new Map();
  await Promise.all(repos.map(async e => {
    if (!fs.existsSync(e.path) || !(await ag(e.path, 'remote'))) return out.set(e.name, 'no remote');
    const r = await exec('git', ['fetch', '--quiet'], e.path, { timeout: FETCH_MS, env: ENV });
    out.set(e.name, r.ok ? 'ok' : r.timedOut ? `timed out after ${FETCH_MS / 1000} s` : `failed: ${clip(lf(r.err).trim().split('\n').pop() || `exit ${r.code}`, 120)}`);
  }));
  return out;
}
// The doc-keeper counts only where its work can be done: never in a frozen, public or personal repo (without --all),
// and never in the roster's skip folders (the owner's data, until the repo's card has its own "Skip:" line). A kit repo
// is read with its own kit's doc-keeper, as its digest is (a beta ahead of the source, or a repo still on the last kit);
// the source's only without one.
async function keeperOf(e, o) {
  if (o.short) return { skipped: 'short form' };
  if (NEVER[e.state] && !o.all) return { skipped: e.state };
  const skip = typeof e.skip === 'string' && e.skip.trim() ? ['--skip', e.skip.trim()] : [];
  const own = path.join(e.path, '.claude', 'doc-keeper.mjs'), tool = fs.existsSync(own) ? own : path.join(KIT_SRC, '.claude', 'doc-keeper.mjs');
  const r = await exec(process.execPath, [tool, 'detect', '--json', '--root', e.path, ...skip], HERE, { timeout: 60000 });
  try { const j = JSON.parse(r.out); return { count: j.count, byKind: j.byKind, errors: j.errors ?? [] }; }
  catch { return { error: clip(lf(r.err || r.out).trim().split('\n').pop() || `exit ${r.code}`, 120) }; }
}
// A public repo holds no line of the owner's private-names list. The kit's push-guard guards a kit repo at push; this
// reads the public ones with no kit too. Tracked files, whole words, any case; null: no list on this machine. Only
// file names print, never the names.
async function privateIn(dir) {
  let t;
  try { t = fs.readFileSync(process.env.HOUSE_PRIVATE_NAMES || path.join(os.homedir(), '.claude', 'private-names.txt'), 'utf8'); } catch { return null; }
  const names = lf(t).split('\n').map(s => s.trim()).filter(s => s && !s.startsWith('#'));
  if (!names.length) return [];
  const r = await exec('git', ['grep', '-I', '-i', '-w', '-l', '-F', ...names.flatMap(n => ['-e', n])], dir, { env: READ });
  return r.code === 1 ? [] : r.ok ? lf(r.out).split('\n').filter(Boolean) : null;
}
async function repoFacts(e, o, src, fetched) {
  const f = { name: e.name, kind: e.kind, state: e.state, note: e.note ?? null, path: e.path, github: e.github ?? null, public: !!e.public, onDisk: fs.existsSync(e.path) };
  if (!f.onDisk) return f;
  f.git = (await ag(e.path, 'rev-parse', '--is-inside-work-tree')) === 'true';
  if (!f.git) return f;
  f.fetch = fetched?.get(e.name) ?? null;
  const [branch, up, last, st, hooks, remotes, heads, keeper] = await Promise.all([
    ag(e.path, 'symbolic-ref', '--short', '-q', 'HEAD'), ag(e.path, 'rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'),
    ag(e.path, 'log', '-1', '--format=%ct'), exec('git', STATUS, e.path), ag(e.path, 'config', '--get', 'core.hooksPath'),
    ag(e.path, 'remote'), ag(e.path, 'for-each-ref', '--format=%(refname)', 'refs/heads'), keeperOf(e, o)]);
  f.branch = branch ?? 'detached';
  f.upstream = up;
  if (up) [f.ahead, f.behind] = ((await ag(e.path, 'rev-list', '--left-right', '--count', 'HEAD...@{u}')) || '0 0').split(/\s+/).map(Number);
  f.dirty = st.ok ? st.out.split('\n').filter(Boolean).length : null;
  f.lastCommit = last ? +last : null;
  // A cloud clone (--fleet) never has hooks installed, so its push-guard can't be read there: null, not off.
  f.pushGuard = process.env.FLEET_FLEET_DIR ? null : hooks === '.githooks' && fs.existsSync(path.join(e.path, '.githooks', 'pre-push'));
  f.remote = !!remotes;
  // The fleet's own repo (it holds the source) is a ship too: have is its own copy's kit, checked like any repo's.
  f.kit = { roster: e.kit ?? null, have: kitOf(readText(path.join(e.path, '.claude', 'house.mjs'))), src, source: samePath(e.path, HERE) };
  f.kit.beta = onBeta(f.kit);
  if (f.kit.have && !f.kit.beta) f.kit.off = plan(e.path).map(t => `${t.rel} ${t.why}`);
  f.unpushed = (await Promise.all((heads ? heads.split('\n') : []).map(async ref => ({
    branch: ref.replace(/^refs\/heads\//, ''), count: +(await ag(e.path, 'rev-list', '--count', ref, '--not', '--remotes')) || 0 })))).filter(x => x.count);
  f.needs = needsOf(readText(path.join(e.path, 'wip.md')));
  f.open = await openOf(e.path, readText(path.join(e.path, 'wip.md')));
  const card = lf(readText(path.join(e.path, 'CLAUDE.md')) ?? '');
  f.publicCard = /^- Public: yes\b/m.test(card); f.ownBoard = /^- Board:\s*sections\b/im.test(card);
  f.privateIn = e.state === 'public' || e.public || f.publicCard ? await privateIn(e.path) : null;
  f.keeper = keeper;
  return f;
}
async function otherFacts(e, roster) {
  const f = { name: e.name, kind: e.kind, of: e.of ?? null, state: e.state, keepBecause: e.keepBecause ?? null, canGoOnce: e.canGoOnce ?? null,
    path: e.path, onDisk: fs.existsSync(e.path) };
  if (!f.onDisk) return f;
  if (e.kind === 'worktree' && (await ag(e.path, 'rev-parse', '--is-inside-work-tree')) === 'true') {
    const [branch, st, unpushed, merged] = await Promise.all([ag(e.path, 'symbolic-ref', '--short', '-q', 'HEAD'), exec('git', STATUS, e.path),
      ag(e.path, 'rev-list', '--count', 'HEAD', '--not', '--remotes'), exec('git', ['merge-base', '--is-ancestor', 'HEAD', 'refs/remotes/origin/HEAD'], e.path)]);
    Object.assign(f, { branch: branch ?? 'detached', dirty: st.ok ? st.out.split('\n').filter(Boolean).length : null, unpushed: +unpushed || 0, merged: merged.ok });
  }
  if (Array.isArray(e.unique)) {
    const home = roster.find(e.of);
    f.unique = await Promise.all(e.unique.map(async rel => ({ rel, here: fs.existsSync(path.join(e.path, rel)),
      inGit: home && fs.existsSync(home.path) ? !!(await ag(home.path, 'log', '--all', '-1', '--format=%h', '--', rel)) : null })));
  }
  return f;
}
function strays(roster) {
  const known = roster.fleet.map(e => e.path), parents = [...new Set(known.map(p => path.dirname(p)))], out = [];
  for (const dir of parents) {
    let list = [];
    try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const d of list) if (d.isDirectory() && !d.name.startsWith('.') && !known.some(k => samePath(k, path.join(dir, d.name)))) out.push(path.join(dir, d.name));
  }
  return out;
}
export async function gather(o = {}) {
  const roster = loadRoster(o.roster), src = sourceKit();
  const repos = roster.fleet.filter(e => e.kind === 'repo'), others = roster.fleet.filter(e => e.kind !== 'repo');
  const fetched = o.fetch ? await fetchAll(repos.filter(e => fs.existsSync(e.path))) : null;
  const [R, O] = await Promise.all([Promise.all(repos.map(e => repoFacts(e, o, src, fetched))), Promise.all(others.map(e => otherFacts(e, roster)))]);
  const rep = { at: now(), src, fetched: !!fetched, roster: roster.file, repos: R, others: O, strays: strays(roster), skill: skillState() };
  rep.needs = needsYou(rep);
  return rep;
}

// ---------- status: what needs the owner, built from the facts ----------
function needsYou(rep) {
  const out = [], ok = r => r.onDisk && r.git;
  const frozen = r => (r.state === 'frozen' ? `; frozen${r.note ? ' ' + r.note : ''}` : '');
  for (const r of rep.repos.filter(ok)) for (const u of r.unpushed) {
    const w = rep.others.find(o => o.kind === 'worktree' && o.of === r.name && o.branch === u.branch);
    out.push(`${r.name}: branch ${u.branch} has ${plural(u.count, 'commit')} on no remote${w ? ` (worktree ${w.name})` : ''}${r.remote ? '' : '; the repo has no remote yet'}${frozen(r)}`);
  }
  for (const o of rep.others) {
    for (const u of o.unique ?? []) if (u.here && u.inGit === false) out.push(`${o.name}: ${u.rel} is only in this ${o.kind}; it goes into ${o.of} before the folder can go`);
    if (o.kind === 'worktree' && o.state === 'disposable' && o.dirty) out.push(`${o.name}: ${plural(o.dirty, 'uncommitted file')} would go with the folder`);
  }
  for (const r of rep.repos.filter(ok)) {
    if (r.state !== 'frozen' && r.behind && !r.ahead && r.dirty === 0) out.push(`${r.name}: ${r.behind} behind ${r.upstream} with a clean tree: a pull is safe`);
  }
  for (const r of rep.repos.filter(ok)) {
    const k = r.kit, kitRepo = k.have && !k.source, off = k.off?.length ?? 0;
    if (kitRepo && k.have !== k.src && !k.beta) out.push(`${r.name}: kit ${k.have}, ${SRC} at ${k.src}: node fleet.mjs sync ${r.name} opens a pull request for ${N.owner} to merge`);
    else if (kitRepo && off) out.push(`${r.name}: kit ${k.have} is ${poss(SRC)} version, but ${plural(off, 'kit file')} ${off === 1 ? 'differs' : 'differ'}: node fleet.mjs diff ${r.name}`);
    if (k.source && k.have && (k.have !== k.src || off)) out.push(`${r.name}: its own kit is off ${SRC} (${k.have !== k.src ? `${k.have}, ${SRC} at ${k.src}` : plural(off, 'file')}): node fleet.mjs diff ${r.name} names what to copy in from kit/`);
    if (k.roster && !k.have) out.push(`${r.name}: the roster says it has the kit, but it has no .claude/house.mjs`);
    if (!k.roster && kitRepo) out.push(`${r.name}: has ${k.have}, which the roster doesn't list`);
    if (r.public && (k.have || k.roster) && !r.publicCard) out.push(`${r.name}: public on GitHub, but its card has no "- Public: yes" line, so ${PG} can't guard private names`);
    if (r.privateIn?.length) out.push(`${r.name}: public, yet ${plural(r.privateIn.length, 'file')} ${r.privateIn.length === 1 ? 'holds' : 'hold'} a name from your private-names list: ${clip(r.privateIn.join(', '), 160)}`);
    if ((k.have || k.roster) && r.pushGuard === false && !NEVER[r.state]) out.push(`${r.name}: ${PG} is off, so its pushes go unchecked`);
  }
  for (const r of rep.repos) if (r.fetch && r.fetch !== 'ok' && r.fetch !== 'no remote') out.push(`${r.name}: fetch ${r.fetch}; its ahead/behind may be stale`);
  const gone = [...rep.repos, ...rep.others].filter(x => !x.onDisk && x.kind !== 'export'); // an export comes back with the next build
  if (gone.length) out.push(`not on this machine: ${gone.map(x => x.name).join(', ')}`);
  for (const s of rep.strays) out.push(`${s} is not in the roster`);
  if (rep.skill && rep.skill !== 'current') out.push(`the /fleet skill is ${rep.skill}: node fleet.mjs skill copies it into your personal skills`);
  return out;
}

// ---------- the /fleet skill: copied, not linked, into your personal skills ----------
const skillHome = () => path.join(os.homedir(), '.claude', 'skills', 'fleet');
const skillFiles = (dir, rel = '') => fs.readdirSync(path.join(dir, rel), { withFileTypes: true })
  .flatMap(d => d.isDirectory() ? skillFiles(dir, path.join(rel, d.name)) : [path.join(rel, d.name)]);
// The skill names this tool's folder as {{FLEET}}; the copy carries the real path, so it works from any folder.
export const skillText = f => lf(readText(path.join(SKILL, f))).replaceAll('{{FLEET}}', HERE.replace(/\\/g, '/'));
function skillState() {
  if (process.env.FLEET_FLEET_DIR || !fs.existsSync(SKILL)) return null; // cloud clones have no personal skills
  const home = skillHome();
  let st = null;
  try { st = fs.lstatSync(home); } catch {}
  if (!st) return 'not in your personal skills';
  if (st.isSymbolicLink()) return "a link, which the app's Customize may not list";
  const off = skillFiles(SKILL).filter(f => lf(readText(path.join(home, f))) !== skillText(f));
  return off.length ? `out of date (${off.join(', ')})` : 'current';
}

// ---------- status: words ----------
const stateWords = r => `${r.state}${r.note ? (r.state === 'frozen' ? ' ' : ': ') + r.note : ''}`;
function syncWords(r, short) {
  if (!r.upstream) return 'no upstream';
  const s = r.ahead || r.behind ? `${r.ahead} ahead, ${r.behind} behind ${r.upstream}` : short ? 'in step' : `in step with ${r.upstream}`;
  return r.fetch && r.fetch !== 'ok' && r.fetch !== 'no remote' ? `${s} (fetch ${r.fetch.split(':')[0]})` : s;
}
function kitWords(k) {
  if (k.source) return `kit ${k.src ?? '?'}: it holds ${SRC === 'the source' ? 'the source' : `${SRC} (the source)`}, ${!k.have ? 'no copy of its own' : k.have !== k.src ? `its own copy ${k.have}`
    : k.off?.length ? `its own copy ${plural(k.off.length, 'file')} off` : 'its own copy in step'}`;
  if (!k.have) return 'no kit';
  if (k.beta) return `kit ${k.have}, a beta ahead of ${SRC} at ${k.src}`;
  if (k.have !== k.src) return `kit ${k.have}, ${SRC} at ${k.src}`;
  return k.off?.length ? `kit ${k.have}, ${plural(k.off.length, 'file')} off ${SRC}` : `kit ${k.have}, in step`;
}
function keeperWords(b) {
  if (b.skipped) return `${N.cap(DK)} skipped (${b.skipped})`;
  if (b.error) return `${N.cap(DK)} failed (${b.error})`;
  return `${N.cap(DK)}: ${b.count ? `${plural(b.count, 'note')} to file` : 'nothing to file'}${b.errors?.length ? ', a detector failed' : ''}`;
}
function repoLine(r, short = false) {
  const head = `- ${r.name} (${stateWords(r)}): `;
  if (!r.onDisk) return head + 'not on this machine';
  if (!r.git) return head + 'not a git repo';
  const parts = [`${r.branch}, ${syncWords(r, short)}, ${r.dirty ? plural(r.dirty, 'uncommitted file') : 'clean'}, ${r.lastCommit ? 'last commit ' + ago(r.lastCommit) : 'no commits yet'}`,
    kitWords(r.kit)];
  if (!short) parts.push(r.pushGuard === null ? `${N.cap(PG)} not checked (cloud clone, hooks live only on a machine)` : `${N.cap(PG)} ${r.pushGuard ? 'on' : 'off'}`, keeperWords(r.keeper));
  if (r.needs.heading) parts.push(`${N.needs}: ${r.needs.count}${r.needs.oldest ? `, oldest ${r.needs.oldest.id ? r.needs.oldest.id + ' ' : ''}${r.needs.oldest.date}` : ''}`);
  else parts.push(!r.needs.board ? 'no wip.md' : r.ownBoard ? `board in its own shape, ${plural(r.needs.sections, 'section')}` : `wip.md has no "## ${N.needs}"`);
  if (r.open && !short) parts.push(`Open: ${r.open.count}${r.open.oldest ? `, oldest ${Math.max(0, Math.round((Date.parse(now().split(' ')[1]) - Date.parse(r.open.oldest)) / 864e5))} d old` : ''}, ${r.open.closed7} done in 7 d`);
  return head + parts.join(' · ');
}
function otherLine(o) {
  const parts = [`${o.kind}${o.of ? ' of ' + o.of : ''}, ${o.state}`];
  if (!o.onDisk) parts.push('not on this machine');
  else if (o.kind === 'worktree' && o.branch) {
    parts.push(`${o.branch}, ${o.dirty ? plural(o.dirty, 'uncommitted file') : 'clean'}${o.unpushed ? `, ${plural(o.unpushed, 'commit')} on no remote` : ''}, ${o.merged ? 'merged' : 'not merged'}`);
  }
  for (const u of o.unique ?? []) parts.push(`${u.rel} ${!u.here ? 'is gone from here' : u.inGit ? 'is in git now' : 'is only here'}`);
  if (o.keepBecause) parts.push(`keep because: ${o.keepBecause}`);
  if (o.canGoOnce) parts.push(`can go once: ${o.canGoOnce}`);
  return `- ${o.name}: ${parts.join(' · ')}`;
}
export function format(rep) {
  const fetch = !rep.fetched ? 'not fetched' : (() => {
    const f = rep.repos.filter(r => r.fetch && r.fetch !== 'no remote'), bad = f.filter(r => r.fetch !== 'ok');
    return `fetched ${f.length - bad.length} of ${f.length}${bad.length ? ` (${bad.map(r => r.name).join(', ')} did not answer)` : ''}`;
  })();
  return [`${N.cap(FL)} · ${rep.at} · ${SRC} at ${rep.src ?? '?'} · ${fetch}`, '', 'Repos', ...rep.repos.map(r => repoLine(r)),
    '', 'Worktrees, copies, exports', ...rep.others.map(otherLine),
    '', 'Needs you', ...(rep.needs.length ? rep.needs.map(n => '- ' + n) : ['- nothing'])].join('\n');
}
export function formatShort(rep) {
  const keep = rep.others.filter(o => o.state === 'keep').length;
  return [`Fleet (${rep.at}, not fetched; full view: node ${SELF} status):`, ...rep.repos.map(r => clip(repoLine(r, true), 240)),
    `Worktrees, copies, exports: ${rep.others.length} (${keep} keep, ${rep.others.length - keep} disposable).`,
    'Needs you:', ...(rep.needs.length ? rep.needs.map(n => clip('- ' + n, 240)) : ['- nothing'])].join('\n');
}

// ---------- modes ----------
async function status(a) {
  // The explicit command fails loudly (exit 1; --json keeps a JSON body); the session hooks are fail-soft on their own (fleet-bridge.mjs).
  try {
    const rep = await gather({ roster: a.roster, fetch: !a.flags.has('--no-fetch'), all: a.flags.has('--all') });
    console.log(a.flags.has('--json') ? JSON.stringify(rep, null, 2) : format(rep));
    return 0;
  } catch (e) {
    if (a.flags.has('--json')) console.log(JSON.stringify({ error: e.message }, null, 2)); else console.error(`fleet status: ${e.message}`);
    return 1;
  }
}
function diff(a) {
  const roster = loadRoster(a.roster), e = roster.find(a.pos[0]);
  if (!e) { console.log(`usage: node fleet.mjs diff <repo>; ${a.pos[0] ? `${a.pos[0]} is not in the roster` : 'name a repo'}.`); return 2; }
  const source = samePath(e.path, HERE); // the fleet's repo is a ship too: its own copy of the kit is diffed against kit/
  if (source && !fs.existsSync(path.join(e.path, '.claude', 'house.mjs'))) { console.log(`${e.name} holds kit/ (the source) and has no copy of its own to diff.`); return 0; }
  if (!fs.existsSync(e.path) || git(e.path, 'rev-parse', '--is-inside-work-tree') !== 'true') { console.log(`${e.name}: not a git repo on this machine.`); return 2; }
  const todo = plan(e.path), have = kitOf(readText(path.join(e.path, '.claude', 'house.mjs'))), src = sourceKit();
  if (!todo.length) { console.log(`${e.name}: in step with ${SRC} (${src}).`); return 0; }
  console.log(`${e.name}: ${have ? `kit ${have}` : 'no kit'}, ${SRC} at ${src}${source ? '; it holds the source: copy these in from kit/' : NEVER[e.state] ? `; it ${NEVER[e.state](e)}` : !e.kit ? '; a first install is a migration job, not a sync' : ''}.`);
  for (const t of todo) console.log(`  ${t.rel} ${t.why}`);
  return 0;
}
// The user-level hooks live in fleet-bridge.mjs; status, sync and the rest never load them.
async function bridge(a) { return (await import('./fleet-bridge.mjs')).bridge(a); }
async function prompt(a) { return (await import('./fleet-bridge.mjs')).prompt(a); }
async function sync(a) {
  const roster = loadRoster(a.roster);
  if (!a.pos[0]) { console.log('usage: node fleet.mjs sync <repo> [--dry-run] [--hotfix] [--beta]'); return 2; }
  return (await import('./fleet-sync.mjs')).sync(roster, a.pos[0], { dryRun: a.flags.has('--dry-run'), hotfix: a.flags.has('--hotfix'), beta: a.flags.has('--beta') });
}
async function born(a) {
  return (await import('./fleet-new.mjs')).born(loadRoster(a.roster), a.pos[0], { role: a.values.role, path: a.values.path, github: a.values.github, public: a.flags.has('--public') });
}
function skill() {
  const home = skillHome();
  if (!fs.existsSync(SKILL)) { console.log(`${SKILL} is missing: nothing to copy.`); return 2; }
  let st = null;
  try { st = fs.lstatSync(home); } catch {}
  if (st?.isSymbolicLink()) fs.unlinkSync(home); // the old form, a junction: only the link goes, never what it points at
  else if (st) {
    const theirs = skillFiles(home).filter(f => !fs.existsSync(path.join(SKILL, f)));
    if (theirs.length) { console.log(`${home} has files of its own (${theirs.join(', ')}): move it aside, then run this again.`); return 2; }
  }
  for (const f of skillFiles(SKILL)) {
    fs.mkdirSync(path.dirname(path.join(home, f)), { recursive: true });
    fs.writeFileSync(path.join(home, f), skillText(f));
  }
  console.log(`/fleet: copied ${SKILL} to ${home}. Sessions on this machine have it; status names the copy once it's out of date.`);
  return 0;
}
async function prove(a) { return (await import('./fleet-prove.mjs')).prove(a.values.names); }
async function trial(a) { return (await import('./fleet-trial.mjs')).trial(loadRoster(a.roster), a.pos[0], { keep: a.flags.has('--keep') }); }

const MODES = { status, diff, sync, new: born, bridge, prompt, skill, prove, trial };
function args(argv) {
  const flags = new Set(), pos = [], values = {}; let roster;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--roster') roster = argv[++i];
    else if (/^--(role|path|github|names)$/.test(argv[i])) values[argv[i].slice(2)] = argv[++i];
    else if (argv[i] === '--fleet') process.env.FLEET_FLEET_DIR = path.resolve(argv[++i]);
    else if (argv[i].startsWith('--')) flags.add(argv[i]);
    else pos.push(argv[i]);
  }
  return { flags, pos, roster, values };
}
async function main(argv) {
  const [mode, ...rest] = argv;
  if (!MODES[mode]) {
    console.error('usage: node fleet.mjs status [--no-fetch] [--json] [--all] [--fleet <dir>] | diff <repo> | sync <repo> [--dry-run] [--hotfix] [--beta] | new <Name> --role "<line>" [--path <dir>] [--github o/n] [--public] | trial <repo> [--keep] | bridge | prompt | skill | prove [--names <file>]  [--roster <file>]');
    return 2;
  }
  try { return await MODES[mode](args(rest)); }
  catch (e) {
    if (mode === 'bridge' || mode === 'prompt') return 0; // hooks never block a session
    console.error(`fleet ${mode}: ${e.stack}`); return 1;
  }
}
// No top-level await: sync and prove import this file back, and a pending top-level await here would deadlock them.
if (import.meta.main ?? samePath(process.argv[1] || '', SELF)) main(process.argv.slice(2)).then(code => { process.exitCode = code ?? 0; });

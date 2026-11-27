#!/usr/bin/env node
// .claude/house.mjs: the kit's core. Modes: start | prompt | commit (the pre-commit check) | push (the push-guard, git pre-push) | check | prove (the self test: .claude/prove.mjs).
// Node 24, no dependencies, Windows and Linux. Text is read CRLF->LF. No prose size blocks anything: growth is the
// doc-keeper's work (.claude/doc-keeper.mjs, its own job); the digest only says when it has some. Every name it prints
// comes from .claude/names.json (names.mjs).
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ownerWords, secrets } from './laws.mjs'; // B10 and B11, beside this file for its line limit
import { clock, esc as escN, isNight, nameLine, names } from './names.mjs';

const KIT = 'house v1';
const N = names(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')), PG = N.pieces.pushGuard;
const bare = s => s.replace(/^the\s+/i, ''), DK = bare(N.pieces.docKeeper);
const DIGEST = 3000, NEXT = 1500, METER = 300000; // the digest's own output caps and the context meter; never rules
const PROSE = /\.(md|txt|markdown|rst)$/i;
const TEXT = /\.(md|txt|markdown|rst|js|mjs|cjs|json|html?|css|ya?ml|sh|csv|svg|xml|webmanifest)$|(^|\/)[^./]+$/i;
const CODE = /\.(?:m?js|cjs|jsx?|tsx?|py|cs|swift|kt|java|go|rs|c|cc|cpp|h|hpp|rb|php|sh|ps1|gd|lua|shader|hlsl)$/i, LIMIT = 600;
const DEC = /^docs\/decisions[^/]*\.md$/i, ROW = /^- 20\d\d/;
const TAG = new RegExp(`\\[(?:${escN(N.tag)}|confirmed|lesson)(?! date\\])|\\[check `), TAGEND = new RegExp(`\\[(?:${escN(N.tag)}|confirmed|lesson|check)\\b[^\\]]*\\]\\s*$`);
const BREAK = /^(?:[-*+] |\d+\. |#|\||---|```)/; // lines that never start or join a plain paragraph
const KEBAB = '[a-z0-9]+(?:-[a-z0-9]+)*';
const ALLOWED = new RegExp(`^(?:CLAUDE\\.md|README\\.md|wip\\.md|wip/${KEBAB}\\.md|docs/${KEBAB}\\.md|_[Aa]rchive/.+` +
  `|\\.claude/rules/${KEBAB}\\.md|\\.claude/skills/${KEBAB}/SKILL\\.md)$`);
const BOARD = ['Next', N.needs, N.pieces.liveCheck, 'Open'];
// "- Board: sections": the repo keeps its own board shape (headed sections, for a repo that had one before the kit), so the
// digest lists its headings and nothing checks it against BOARD. "- Stale-check: own" / "- Doc-agree: own": the repo's Commit-check runs its own.
const ownBoard = c => /^sections\b/i.test(c.board ?? ''), own = (c, k) => /^own\b/i.test(c[k] ?? '');
const MODES = { start, prompt, commit, push: gate, check, prove };
const COMMIT_MS = 2 * 60 * 1000; // a Commit-check is a fast guard; a slow one is unverified here, and the push-guard still runs at push
// Only the owner's explicit words overrule this check, for that one push or commit.
// A refusal states that rule and never how to skip it: what prints in front of an agent at the moment it is blocked is a way round.
const overrule = act => `${PG}: only ${N.owner}'s own explicit words overrule this check, for that one ${act}.` +
  ` If ${N.owner} says them, say plainly that it was skipped and run the Checks by hand. A plain order, a button or your own judgment never skips it; never --no-verify.`;

const lf = s => String(s ?? '').replace(/\r\n/g, '\n');
const norm = s => String(s).replace(/\s+/g, ' ').trim();
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const clip = (s, n) => (s.length <= n ? s : s.slice(0, Math.max(0, n - 1)) + '…'), esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const keyOf = s => norm(s.replace(/^\s*(?:[-*+]|\d+\.)\s+/, '')), show = f => `house: ${f.law}: ${f.file}: ${f.what} → ${f.fix}`;

// ---------- process helpers ----------
function run(cmd, args, cwd, o = {}) {
  const opt = { cwd, input: o.input, timeout: o.timeout, env: o.env, encoding: o.raw ? undefined : 'utf8',
    maxBuffer: 1 << 30, windowsHide: true, shell: !!o.shell };
  const r = args ? spawnSync(cmd, args, opt) : spawnSync(cmd, opt);
  return { ok: r.status === 0, code: r.status, out: r.stdout ?? '', err: r.stderr ?? '', timedOut: r.error?.code === 'ETIMEDOUT' };
}
function git(cwd, ...a) { const r = run('git', a, cwd); return r.ok ? r.out.replace(/\s+$/, '') : null; }

function readStdin() { // the push-guard's ref list: git closes stdin
  if (process.stdin.isTTY) return '';
  const chunks = [], buf = Buffer.alloc(65536), until = Date.now() + 5000;
  for (let n = 1; n;) {
    try { n = fs.readSync(0, buf, 0, buf.length, null); } catch (e) { if (e.code === 'EAGAIN' && Date.now() < until) continue; break; }
    if (n) chunks.push(Buffer.from(buf.subarray(0, n)));
  }
  return Buffer.concat(chunks).toString('utf8');
}
function hookInput(ms = 1500) { // a hook writes JSON and closes stdin; a shell may leave it open: stop at JSON, end or 1.5s
  return process.stdin.isTTY ? Promise.resolve({}) : new Promise(done => { let s = '', t; const end = () => { clearTimeout(t); process.stdin.destroy(); done(json(s)); };
    t = setTimeout(end, ms); process.stdin.setEncoding('utf8').on('data', d => { s += d; if (JSON.stringify(json(s)) !== '{}') end(); }).on('end', end).on('error', end); });
}
function json(s) { try { return JSON.parse(s.replace(/^\uFEFF/, '')) || {}; } catch { return {}; } }


// ---------- trees: a file list plus an LF reader ----------
function workTree(root) {
  const r = run('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], root);
  const files = [...new Set(r.out.split('\0').filter(Boolean))].filter(f => fs.existsSync(path.join(root, f)));
  const cache = new Map(), load = f => { try { return lf(fs.readFileSync(path.join(root, f), 'utf8')); } catch { return null; } };
  return { files, read: f => (cache.has(f) ? cache.get(f) : cache.set(f, load(f)).get(f)) };
}
function commitTree(root, sha) {
  const ls = run('git', ['ls-tree', '-r', '-z', '--name-only', sha], root);
  const files = ls.ok ? ls.out.split('\0').filter(Boolean) : [];
  const want = files.filter(f => (TEXT.test(f) || CODE.test(f)) && !f.includes('\n')), map = new Map();
  if (want.length) {
    const r = run('git', ['cat-file', '--batch'], root, { raw: true, input: want.map(f => `${sha}:${f}`).join('\n') + '\n' });
    const buf = r.out; let i = 0;
    for (const f of want) {
      const nl = buf.indexOf(10, i);
      if (nl < 0) break;
      const head = buf.toString('utf8', i, nl); i = nl + 1;
      if (/ missing$/.test(head)) continue;
      const [, type, size] = head.split(' ').slice(-3);
      if (type === 'blob') map.set(f, lf(buf.toString('utf8', i, i + +size)));
      i += +size + 1;
    }
  }
  return { files, read: f => map.get(f) ?? null };
}

// ---------- parsing ----------
// Logical units: a bullet plus its deeper-indented continuation lines is one unit. So is a plain paragraph,
// up to a blank line, a BREAK line, or a line ending in a tag. Headings, tables and numbered lines stand alone.
function units(text) {
  const L = lf(text).split('\n'), out = [];
  for (let i = 0; i < L.length; i++) {
    const ind = L[i].search(/\S/);
    if (ind < 0) continue;
    const u = { line: i + 1, indent: ind, text: L[i].trim() };
    if (/^[-*+] /.test(u.text)) {
      while (i + 1 < L.length && L[i + 1].search(/\S/) >= ind + 2 && !/^\s*[-*+] /.test(L[i + 1])) u.text += ' ' + L[++i].trim();
    } else if (!BREAK.test(u.text)) {
      while (i + 1 < L.length && !TAGEND.test(u.text) && L[i + 1].trim() && !BREAK.test(L[i + 1].trim())) u.text += ' ' + L[++i].trim();
    }
    out.push(u);
  }
  return out;
}
const items = lines => units((lines || []).join('\n')).filter(u => u.indent === 0 && /^- /.test(u.text));
function sections(text) {
  const m = new Map(); let cur = null;
  for (const l of lf(text).split('\n')) {
    const h = /^## (.+?)\s*$/.exec(l);
    if (h) m.set(cur = h[1], []); else if (/^# /.test(l)) cur = null; else if (cur) m.get(cur).push(l);
  }
  return m;
}
function globRe(g) {
  let r = ''; const seen = new Set();
  for (let i = 0; i < g.length; i++) {
    const ch = g[i], j = ch === '{' ? g.indexOf('}', i) : ch === '<' ? g.indexOf('>', i) : -1;
    if (ch === '*' && g[i + 1] === '*') { i++; if (g[i + 1] === '/') { i++; r += '(?:.*/)?'; } else r += '.*'; }
    else if (ch === '*') r += '[^/]*';
    else if (ch === '?') r += '[^/]';
    else if (ch === '{' && j > i) { r += '(?:' + g.slice(i + 1, j).split(',').map(esc).join('|') + ')'; i = j; }
    else if (ch === '<' && j > i) {
      const n = 'p' + g.slice(i + 1, j).replace(/\W/g, '_');
      r += seen.has(n) ? `\\k<${n}>` : `(?<${n}>[^/]+)`; seen.add(n); i = j;
    } else r += esc(ch);
  }
  return new RegExp('^' + r + '$');
}
// Strict area-note frontmatter (contract §4). Returns the globs, or null when it is not strict.
function scope(text) {
  const m = /^---\npaths:\n((?: {2}- "[^"\n]+"\n)+)---(?:\n|$)/.exec(text ?? '');
  return m ? [...m[1].matchAll(/"([^"]+)"/g)].map(x => x[1]) : null;
}
// Script lines. A "- Budget:" line (house v1) is no longer used: it is ignored, and check reports it once.
function card(text) {
  const c = { checks: null, push: null, named: null, public: false, oldBudget: false, globs: [], count: {} };
  for (const u of units(text ?? '')) {
    const m = /^- (Checks|Commit-check|Push|Budget|Named|Public|Board|Stale-check|Doc-agree): (.*)$/.exec(u.text);
    if (!m) continue;
    if (m[1] === 'Budget') { c.oldBudget = true; continue; }
    const v = m[2].replace(new RegExp(`(?:\\s*\\[(?:${escN(N.tag)}|confirmed|check|lesson|claude|proposed)\\b[^\\]]*\\])+\\s*$`), '').trim();
    c.count[m[1]] = (c.count[m[1]] || 0) + 1;
    if (m[1] === 'Public') { c.public ||= /^yes\b/i.test(v); continue; }
    c[m[1].toLowerCase()] ??= v;
  }
  if (c.named && !/^none$/i.test(c.named)) {
    c.globs = c.named.split(/[,;]/).map(x => x.trim().split(/\s+/)[0].replace(/[`'"]/g, '')).filter(Boolean).map(globRe);
  }
  return c;
}

// ---------- laws ----------
function laws(t, root, reported = false) {
  const out = [], cardText = t.read('CLAUDE.md'), c = card(cardText);
  const named = f => c.globs.some(r => r.test(f));
  const add = (law, file, what, fix, block, key) => out.push({ law, file, what, fix, block, key: key ?? `${law}|${file}` });
  const rules = t.files.filter(f => /^\.claude\/rules\/.+\.md$/i.test(f));
  // A second script line would let a decoy above the real one win (card() keeps the first), so it blocks.
  for (const [k, n] of Object.entries(c.count)) if (n > 1) add('B6 one script line each', 'CLAUDE.md', `${n} "- ${k}:" lines`, 'keep one', true, `B6|${k}`);
  for (const f of t.files.filter(f => PROSE.test(f))) {
    if (!ALLOWED.test(f) && !named(f)) add('B3 closed file set', f, 'prose file outside the closed set',
      'move reference to docs/<topic>.md, a brief to wip/<slug>.md, old text to _archive/, or delete it', true);
  }
  for (const f of rules) if (f !== '.claude/rules/house.md' && !scope(t.read(f))) {
    add('B4 area note frontmatter', f, 'no strict paths: frontmatter, so it loads at every start',
      'begin with ---, paths:, one `  - "glob"` line per glob, ---', true);
  }
  if (reported) reportedLaws(t, root, c, rules, add);
  return out;
}

// B5: a protected unit at base must still exist, whitespace-normalized, in some tracked file at local.
function lost(base, local) {
  const keep = new Map();
  for (const f of base.files.filter(f => PROSE.test(f))) {
    const dec = DEC.test(f);
    for (const u of units(base.read(f) ?? '')) if (TAG.test(u.text) || (dec && ROW.test(u.text))) {
      const k = keyOf(u.text); if (k && !keep.has(k)) keep.set(k, f);
    }
  }
  if (!keep.size) return [];
  const have = new Set();
  for (const f of local.files) if (TEXT.test(f)) for (const u of units(local.read(f) ?? '')) have.add(keyOf(u.text));
  return [...keep].filter(([k]) => !have.has(k)).map(([k, f]) => ({ law: 'B5 protected line', file: f,
    what: `"${clip(k, 90)}" is gone`, fix: `restore it, or move it whole (tag included) to its new home or _archive/; private data comes out only on ${N.owner}'s word (the overrule line below)`,
    block: true, key: 'B5|' + k }));
}

// B7: a public repo (card line "- Public: yes") never takes an employer's or other private name. The names live outside
// every repo, in ~/.claude/private-names.txt (one per line; HOUSE_PRIVATE_NAMES names another file), so the list itself
// is never published. null: no list on this machine (a cloud clone), so nothing is checked.
function privateNames() {
  const t = (() => { try { return fs.readFileSync(process.env.HOUSE_PRIVATE_NAMES || path.join(os.homedir(), '.claude', 'private-names.txt'), 'utf8'); } catch { return null; } })();
  if (t == null) return null;
  return lf(t).split('\n').map(s => s.trim()).filter(s => s && !s.startsWith('#')).map(n => ({ n, re: new RegExp(`(?<!\\w)${esc(n)}(?!\\w)`, 'gi') }));
}
// Each file where a name shows up more often than in base (base null: any at all).
function privateHits(local, base, names) {
  const out = [], count = (t, re) => (t ? (t.match(re) || []).length : 0);
  for (const f of local.files.filter(f => TEXT.test(f))) for (const { n, re } of names) {
    const k = count(local.read(f), re), was = base ? count(base.read(f), re) : 0;
    if (k > was) out.push({ law: 'B7 private name in a public repo', file: f, what: `"${n}" ${base ? `${k - was} more time${k - was === 1 ? '' : 's'}` : `${k} time${k === 1 ? '' : 's'}`}`,
      fix: 'take it out: private data never goes in a public repo, and history too if it was ever pushed', block: true, key: `B7|${n}|${f}` });
  }
  return out;
}

// B8: the owner's 600-line limit on code files (house.md, Who decides). A push is refused only when it makes it worse: a code
// file crosses its limit, or one already past it grows. Files already over are reported until split. The card's
// "Skip:" folders and files and vendored code have none; "- Owner raised: <file> to <n> [<tag> date]", in the owner's
// words, raises one, and with no such tag raises nothing. A type, "*.py", or a folder, "lab/", raises every file in it: to <n>,
// or with no number, no limit. Every exemption prints in the digest and at each push: an invisible exemption is
// indistinguishable from a hole.
const VENDOR = /(?:^|\/)(?:node_modules|vendor|third_?party|packages|library)\/|\.min\.js$/i;
const lineCount = s => (s ? lf(s).replace(/\n$/, '').split('\n').length : 0);
function limits(cardText) {
  const t = lf(cardText ?? ''), skip = [], raised = new Map();
  for (const m of t.matchAll(/^\s*(?:[-*]\s+)?Skip:\s*(.+)$/gim)) skip.push(...m[1].replace(/\[[^\]]*\]/g, '').split(/[\s,]+/).map(w => w.replace(/[`'"]/g, '')).filter(Boolean));
  for (const m of t.matchAll(/^\s*-\s+Owner raised:\s*(.+)$/gim)) {
    if (!new RegExp(`\\[${escN(N.tag)} \\d{4}-\\d{2}-\\d{2}\\]`).test(m[1])) continue;
    const words = m[1].replace(/\[[^\]]*\]/g, '');
    for (const [, f, n] of words.matchAll(/`?([^\s`,;]+)`? to (\d+)/g)) raised.set(f, +n);
    for (const [, f] of words.matchAll(/(?:^|[\s,;])`?(\*\.\w+|[\w.-][\w./-]*\/)(?![\w/])(?!`?\s+to\s+\d)/g)) raised.set(f, Infinity);
  }
  return { skip, raised };
}
function caps(cardText) {
  const { skip, raised } = limits(cardText);
  const byType = f => [...raised].find(([k]) => (k.endsWith('/') ? f.startsWith(k) : k.startsWith('*.') && f.toLowerCase().endsWith(k.slice(1).toLowerCase())))?.[1];
  return f => (VENDOR.test(f) || skip.some(w => (w.endsWith('/') ? f.startsWith(w) : f === w)) ? Infinity : raised.get(f) ?? byType(f) ?? LIMIT);
}
function exemptions(cardText) {
  const { skip, raised } = limits(cardText), named = card(cardText).named, out = [];
  if (named && !/^none$/i.test(named)) out.push(`Named ${named}`);
  if (skip.length) out.push(`Skip ${skip.join(' ')}`);
  if (raised.size) out.push(`raised ${[...raised].map(([f, n]) => (n === Infinity ? `${f}, no limit` : `${f} to ${n}`)).join(', ')}`);
  return out.length ? out.join(' · ') : '';
}
function overLimit(local, base) {
  const cap = caps(local.read('CLAUDE.md')), out = [];
  for (const f of local.files.filter(f => CODE.test(f))) {
    const n = lineCount(local.read(f)), max = cap(f), was = base ? lineCount(base.read(f)) : n;
    if (n <= max) continue;
    out.push({ law: 'B8 line limit', file: f, what: `${n} lines, over ${max}${was > max && was !== n ? ` (was ${was})` : ''}`,
      fix: `split it by topic under the limit; only ${N.owner} raises one: a card line "- Owner raised: <file> to <n>" in ${N.owner}'s words`,
      block: was <= max || n > was, key: `B8|${f}` });
  }
  return out;
}

// Reported, never blocking. History markers, dead names and long decision rows went to the doc-keeper (doc-keeper.mjs);
// what is left here is the shape of the card and the board, and code no area note covers.
function reportedLaws(t, root, c, rules, add) {
  // R3 card shape and board shape: headings and line formats only
  const ct = t.read('CLAUDE.md'), bad = [];
  if (ct == null) bad.push(['CLAUDE.md', 'no card', 'write the card: title, a few lines, ## Rules, ## Where things live']);
  else {
    const s = sections(ct), where = (s.get('Where things live') || []).join('\n');
    if (!/^# \S/.test(ct)) bad.push(['CLAUDE.md', 'line 1 is not a # title', 'start with "# <repo name>"']);
    for (const h of ['Rules', 'Where things live']) if (!s.has(h)) bad.push(['CLAUDE.md', `no ## ${h}`, 'add the heading']);
    for (const k of ['Checks', 'Push', 'Named']) if (c[k.toLowerCase()] == null) bad.push(['CLAUDE.md', `no "- ${k}:" line`, 'add it under ## Rules']);
    if (c.oldBudget) bad.push(['CLAUDE.md', 'the "- Budget:" line is no longer used (no size blocks anything)', 'remove it; it is a protected line, so move it whole to _archive/']);
    const loose = items(s.get('Rules')).filter(u => !/^- (?:Named|Budget|Skip|Public|Board|Stale-check|Doc-agree): /.test(u.text) &&
      !new RegExp(`\\[(?:${escN(N.tag)}|confirmed) \\d{4}-\\d{2}-\\d{2}\\]|\\[check tests\\/[^\\]]+\\]`).test(u.text));
    if (loose.length) bad.push(['CLAUDE.md', `${plural(loose.length, 'rule')} without a tag, first "${clip(loose[0].text, 50)}"`, `tag it [${N.tag} date], [confirmed date] or [check tests/<file>]`]);
    for (const f of t.files) if (/^docs\/[^/]+\.md$/.test(f) && !where.includes(f)) bad.push(['CLAUDE.md', `${f} is not in Where things live`, 'add one row for it']);
    if (t.files.some(f => f.startsWith('wip/')) && !where.includes('wip/')) bad.push(['CLAUDE.md', 'wip/ is not in Where things live', 'add one row for the family']);
    if (/\.claude\/rules\/(?!house\.md)/.test(where)) bad.push(['CLAUDE.md', 'lists an area note', 'drop the row; area notes load by themselves']);
  }
  const bt = t.read('wip.md');
  if (bt != null && !ownBoard(c)) {
    const s = sections(bt);
    for (const h of BOARD) if (!s.has(h)) bad.push(['wip.md', `no "## ${h}" heading`, 'add it; headings are exact']);
    const odd = items(s.get(N.needs)).find(u => !/^- N\d+ .*default:/i.test(u.text));
    if (odd) bad.push(['wip.md', `Needs item without an N<number> or a default: "${clip(odd.text, 50)}"`, 'shape: - N1 <question> — default: <what happens> [date]']);
    const oddOpen = items(s.get('Open')).find(u => !/^- \*\*.+?\*\* \[\d{4}-\d{2}-\d{2}\] → \S/.test(u.text));
    if (oddOpen) bad.push(['wip.md', `Open item off shape: "${clip(oddOpen.text, 50)}"`, 'shape: - **title** [date] → home']);
    // Done marks on the board are the doc-keeper's (board notes); these two are computed facts written by hand.
    const marks = [[/^\W*(?:last )?updated\b.{0,12}\d/i, 'an "Updated <date>" line'], [/\bapp (?:version )?v?\d+\b|\b[a-z]+-v\d+\b/i, 'an app-version line']];
    for (const [re, what] of marks) {
      const i = lf(bt).split('\n').findIndex(l => re.test(l));
      if (i >= 0) bad.push(['wip.md', `${what} at line ${i + 1}`, 'delete it; the digest computes the date and the version']);
    }
  }
  for (const [f, what, fix] of bad) add(f === 'wip.md' ? 'R3 board shape' : 'R3 card shape', f, what, fix, false, `R3|${f}|${what}`);
  // R4 app/js files no area note covers
  const globs = rules.filter(f => f !== '.claude/rules/house.md').flatMap(f => scope(t.read(f)) || []).map(globRe);
  const un = t.files.filter(f => /^app\/js\/.+\.js$/.test(f) && !globs.some(r => r.test(f)));
  if (un.length) add('R4 uncovered code', 'app/js', `${plural(un.length, 'file')} no area note covers: ${clip(un.join(', '), 160)}`, 'add the path to the nearest .claude/rules/<area>.md', false, 'R4');
}

function findings(root) {
  const W = workTree(root), head = git(root, 'rev-parse', '--verify', '-q', 'HEAD');
  const base = head ? commitTree(root, head) : null;
  const all = [...laws(W, root, true), ...(base ? lost(base, W) : []), ...overLimit(W, base)], names = card(W.read('CLAUDE.md')).public ? privateNames() : null;
  if (names) all.push(...privateHits(W, null, names));
  return { W, all: all.sort((a, b) => (b.block - a.block) || a.law.localeCompare(b.law)) };
}

// ---------- start: SessionStart digest ----------
async function start() {
  try {
    const inp = await hookInput(), cwd = typeof inp.cwd === 'string' && inp.cwd ? inp.cwd : process.cwd();
    const root = git(cwd, 'rev-parse', '--show-toplevel') || git(process.cwd(), 'rev-parse', '--show-toplevel');
    if (!root) { process.stdout.write(`house: ${cwd} is not in a git repo; no digest.\n`); return; }
    const notes = [];
    const dirs = (git(root, 'rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir') || '').split('\n');
    const linked = dirs.length === 2 && path.resolve(dirs[0]) !== path.resolve(dirs[1]);
    const source = inp.source ?? (Object.keys(inp).length ? '' : 'startup');
    if (source === 'startup') try { pull(root, dirs, linked, notes); } catch (e) { notes.push(`pull: ${e.message}`); }
    // After the pull, so the session whose pull first brings .githooks/ turns the push-guard on.
    try { hooksPath(root, dirs, linked, notes); } catch (e) { notes.push(`hooksPath: ${e.message}`); }
    process.stdout.write(digest(root, notes, await keeperWork(root)) + '\n');
  } catch (e) {
    process.stdout.write(`house: digest failed: ${e.message}\n`);
  }
  process.exitCode = 0;
}
// The doc-keeper's note count for the digest. Fail soft: a missing or broken doc-keeper.mjs never breaks start.
async function keeperWork(root) {
  try {
    const r = (await import(new URL('./doc-keeper.mjs', import.meta.url))).detect(root);
    return r.errors?.length ? `${plural(r.count, 'note')} to assimilate; a detector failed (${clip(r.errors[0], 100)})` : r.count;
  } catch (e) { return e?.code === 'ERR_MODULE_NOT_FOUND' ? 0 : `detect failed (${clip(norm(e?.message ?? e), 100)})`; }
}
function hooksPath(root, dirs, linked, notes) {
  if (!fs.existsSync(path.join(root, '.githooks'))) return;
  if (git(root, 'config', '--get', 'core.hooksPath') === '.githooks') return;
  // A linked worktree shares its config with the main checkout; set it only once the main checkout has .githooks/ too.
  const main = linked && path.basename(dirs[1]) === '.git' ? path.dirname(dirs[1]) : root;
  if (linked && !fs.existsSync(path.join(main, '.githooks'))) {
    notes.push(`${N.cap(PG)} (pre-push check) is off here: core.hooksPath is shared with the main checkout, which has no .githooks/ yet.`);
  } else if (git(root, 'config', 'core.hooksPath', '.githooks') !== null) notes.push(`Set core.hooksPath to .githooks (${PG} is on).`);
}
function sync(root) {
  const up = git(root, 'rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}');
  const [ahead, behind] = up ? (git(root, 'rev-list', '--left-right', '--count', 'HEAD...@{u}') || '0 0').split(/\s+/).map(Number) : [0, 0];
  const dirty = (git(root, 'status', '--porcelain') || '').split('\n').filter(Boolean).length;
  return { up, ahead, behind, dirty };
}
function pull(root, dirs, linked, notes) {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' };
  const f = run('git', ['fetch', '--quiet'], root, { timeout: 8000, env });
  if (!f.ok) { notes.push(f.timedOut ? 'git fetch timed out (8 s); ahead/behind may be stale.' : `git fetch failed: ${clip(norm(f.err), 120)}`); return; }
  const s = sync(root);
  if (!s.up || !s.behind || s.ahead) return;
  const why = s.dirty ? 'uncommitted changes' : linked ? 'linked worktree' : fs.existsSync(path.join(dirs[0] || '', 'index.lock')) ? 'index.lock present' : '';
  if (why) { notes.push(`${plural(s.behind, 'commit')} behind ${s.up}; not pulled (${why}).`); return; }
  const m = run('git', ['merge', '--ff-only', '--quiet', '@{u}'], root, { env });
  notes.push(m.ok ? `Pulled ${plural(s.behind, 'commit')} from ${s.up} (fast-forward).` : `Fast-forward from ${s.up} failed: ${clip(norm(m.err), 120)}`);
}
function digest(root, notes, keeper = 0) {
  const parts = [], P = (text, cap, shrink = 0) => parts.push({ text: clip(text, cap), shrink });
  const safe = (name, fn) => { try { fn(); } catch (e) { P(`${name}: unreadable (${clip(e.message, 80)}).`, 120); } };
  let W = null, s = new Map();
  safe('Header', () => {
    const c = clock(N), st = sync(root), branch = git(root, 'rev-parse', '--abbrev-ref', 'HEAD') || '?';
    const ab = st.up ? `${st.ahead} ahead, ${st.behind} behind ${st.up}` : 'no upstream';
    P(`${path.basename(root)} · ${c.day} ${c.date} ${c.hm} ${N.city} · branch ${branch}, ${ab} · ${plural(st.dirty, 'uncommitted file')} · ${KIT}.` +
      (notes.length ? '\n' + notes.join('\n') : '') + (nameLine(N) ? '\n' + nameLine(N) : ''), 600);
  });
  safe('Findings', () => {
    const r = findings(root), nb = r.all.filter(f => f.block).length; W = r.W;
    P(r.all.length ? `Findings: ${r.all.length} (${nb} blocking). Worst: ${show(r.all[0])}` : 'Findings: none.', Infinity);
  });
  safe('Exempt', () => { const x = exemptions((W ??= workTree(root)).read('CLAUDE.md')); if (x) P(`Exempt: ${x}.`, 400, 1); });
  if (typeof keeper === 'string') P(`${N.cap(DK)}: ${keeper}.`, 160);
  else if (keeper > 0) P(`${N.cap(DK)}: ${plural(keeper, 'note')} to file (say "${DK.toLowerCase()}").`, 120);
  W ??= workTree(root);
  const bt = W.read('wip.md');
  if (bt == null) P('Board: no wip.md.', 40); else s = sections(bt);
  const own = bt != null && ownBoard(card(W.read('CLAUDE.md'))), kit = (name, fn) => { if (!own) safe(name, fn); };
  if (own) P(`Board, its own shape (${plural(s.size, 'section')}; open wip.md for any):\n` + [...s.keys()].map(h => '- ' + clip(h, 110)).join('\n'), NEXT + 60, 4);
  else if (bt != null && !BOARD.every(h => s.has(h))) P(`Board headings missing: ${BOARD.filter(h => !s.has(h)).join(', ')}.`, 120);
  kit('Needs', () => {
    const n = items(s.get(N.needs));
    P(n.length ? `${N.needs}:\n` + n.map(u => clip(u.text, 200)).join('\n') : `${N.needs}: none.`, 1030, 2);
  });
  kit(N.pieces.liveCheck, () => {
    const f = items(s.get(N.pieces.liveCheck)), d = u => (/\[(\d{4}-\d{2}-\d{2})\]/.exec(u.text) || [])[1] || '9999';
    const old = [...f].sort((a, b) => d(a).localeCompare(d(b)))[0];
    P(f.length ? `${N.pieces.liveCheck}: ${f.length}. Oldest: ${old.text.replace(/^- /, '')}` : `${N.pieces.liveCheck}: none.`, 300, 3);
  });
  kit('Next', () => {
    const n = (s.get('Next') || []).join('\n').trim();
    P(n ? 'Next:\n' + clip(n, NEXT) : 'Next: empty.', NEXT + 6, 4);
  });
  safe('Commits', () => {
    const log = git(root, 'log', '-5', '--format=%s');
    P(log ? 'Last commits:\n' + log.split('\n').map(x => '- ' + x).join('\n') : 'Last commits: none.', 500, 5);
  });
  safe('Version', () => {
    const v = /const VERSION\s*=\s*['"`]([^'"`]+)/.exec(W.read('app/sw.js') || '');
    if (v) P(`App version: ${v[1]}.`, 80);
  });
  kit('Open', () => {
    const o = items(s.get('Open')).map(u => (/\*\*(.+?)\*\*/.exec(u.text) || [, clip(u.text.slice(2), 60)])[1]);
    let line = '', i = 0;
    for (; i < o.length && (line + o[i]).length < 420; i++) line += (i ? '; ' : '') + o[i];
    P(o.length ? `Open (${o.length}): ${line}${i < o.length ? ` +${o.length - i} more` : ''}.` : 'Open: none.', 500, 6);
  });
  safe('Area notes', () => {
    const a = W.files.filter(f => /^\.claude\/rules\/.+\.md$/.test(f) && f !== '.claude/rules/house.md').map(f => path.basename(f, '.md'));
    P(`Area notes: ${a.length ? a.join(', ') : 'none'}.`, 300, 1);
  });
  let over = parts.reduce((n, p) => n + p.text.length + 1, 0) - DIGEST; // +1 per part for its newline
  for (const p of [...parts].filter(p => p.shrink).sort((a, b) => b.shrink - a.shrink)) {
    if (over <= 0) break;
    const keep = Math.max(40, p.text.length - over);
    if (keep < p.text.length) { over -= p.text.length - keep; p.text = clip(p.text, keep); }
  }
  return parts.map(p => p.text).join('\n');
}

// ---------- prompt: UserPromptSubmit line ----------
async function prompt() {
  try {
    const inp = await hookInput(), c = clock(N);
    let s = `${N.city} ${c.day} ${c.hm}.`;
    if (!/^\s*(more|why|explain|recap)\b/i.test(String(inp.prompt ?? ''))) {
      s += ` Reply temper for ${N.owner}: answer first, sized to what was asked; leave out what ${N.owner} doesn't need to act on.` +
        ' On a long job: a one-line plan before starting and a one-line note at each break; read any message that comes mid-run.';
    }
    if (isNight(N, c.hour)) s += ` ${N.cap(N.pieces.night)} applies: run the night skill.`;
    const used = meter(inp.transcript_path);
    if (used > METER) s += ` Context is about ${Math.round(used / 1000)}K tokens: finish the current step, run wrap, and tell ${N.owner} to start a fresh session.`;
    process.stdout.write(s + '\n');
  } catch {}
  process.exitCode = 0;
}
function meter(p) {
  if (!p || typeof p !== 'string') return 0;
  let fd;
  try {
    fd = fs.openSync(p, 'r');
    const size = fs.fstatSync(fd).size;
    for (let n = 256 * 1024; ; n *= 4) {
      const len = Math.min(n, size), buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, size - len);
      const lines = buf.toString('utf8').split('\n');
      if (len < size) lines.shift();
      for (let i = lines.length - 1; i >= 0; i--) {
        if (!lines[i].includes('"usage"')) continue;
        let o; try { o = JSON.parse(lines[i]); } catch { continue; }
        const u = o?.type === 'assistant' && !o.isSidechain && o.message?.usage;
        const sum = u ? (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0) : 0;
        if (sum) return sum;
      }
      if (len >= size || n >= 16 * 1024 * 1024) return 0;
    }
  } catch { return 0; } finally { if (fd !== undefined) try { fs.closeSync(fd); } catch {} }
}

// ---------- commit: git pre-commit: the card's Commit-check (it refuses), then the stale-check and the doc-agree check (they never do; each off on its "- <Name>: own") ----------
function commit() {
  const root = git(process.cwd(), 'rev-parse', '--show-toplevel') || process.cwd(), say = s => process.stderr.write(s + '\n');
  const cardAt = spec => card(lf(run('git', ['show', spec], root).out)), staged = cardAt(':CLAUDE.md');
  // No line in the staged card? Run the last commit's, so a Commit-check can't be switched off by the commit it would judge.
  const check = staged['commit-check'] ?? cardAt('HEAD:CLAUDE.md')['commit-check'];
  let block = false;
  if (check) {
    const t0 = Date.now(), r = run(check, null, root, { shell: true, timeout: COMMIT_MS }), said = lf(r.out + r.err).trimEnd().split('\n').slice(-30).join('\n');
    // Its own words print first (standing items, its own checks). One that exits 0 but says it could not verify
    // (a Python checker with no python: "this commit is unverified") is unverified, never a pass.
    const doubt = r.ok && /\b(?:unverified|inconclusive)\b/i.test(said);
    if (said) say(said);
    if (doubt || r.timedOut || r.code === 127 || r.code === 9009 || /is not recognized as an internal or external command|: (?:command )?not found\s*$/m.test(r.err)) {
      say(`${PG}: Commit-check UNVERIFIED, ${r.timedOut ? 'it timed out' : doubt ? 'it says so itself' : 'it could not run'}: ${check}. Not a pass; the commit goes on and Checks still run at push.`);
    }
    else if (r.ok) say(`${PG}: Commit-check passed in ${((Date.now() - t0) / 1000).toFixed(1)} s: ${check}`);
    else {
      block = true;
      say(`${PG}: Commit-check failed (exit ${r.code}): ${check} → fix what failed; never narrow Commit-check:`);
      say(overrule('commit'));
    }
  }
  for (const k of ['stale-check', 'doc-agree']) if (!block && !own(staged, k) && fs.existsSync(path.join(root, '.claude', `${k}.mjs`))) {
    const h = run(process.execPath, [path.join(root, '.claude', `${k}.mjs`)], root, { timeout: 15000 });
    if (h.out) say(lf(h.out).trimEnd());
  }
  process.exitCode = block ? 1 : 0;
}

// Who last changed the checker, on the record: the watchmen are watched.
function record(root) {
  let sha = '?';
  try { sha = createHash('sha256').update(lf(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8'))).digest('hex').slice(0, 12); } catch {}
  return `${PG}: ${KIT}, house.mjs ${sha}, last changed ${git(root, 'log', '-1', '--format=%h %ad', '--date=short', '--', '.claude/house.mjs') || 'uncommitted'}.`;
}

// ---------- the push-guard: git pre-push ----------
function gate() {
  const root = git(process.cwd(), 'rev-parse', '--show-toplevel') || process.cwd(), remote = process.argv[3] || 'origin';
  const say = s => process.stderr.write(s + '\n'), trees = new Map(), tree = sha => trees.get(sha) ?? trees.set(sha, commitTree(root, sha)).get(sha);
  const refs = readStdin().split('\n').map(l => l.trim().split(/\s+/)).filter(a => a.length >= 4 && !/^0+$/.test(a[1]));
  if (!refs.length) return;
  say(record(root));
  const exempt = exemptions(tree(refs[0][1]).read('CLAUDE.md'));
  if (exempt) say(`${PG}: exempt: ${exempt}.`);
  let block = false;
  const seen = new Set(), names = privateNames(), judged = new Set();
  for (const [, sha, , rsha] of refs) {
    const was = card(tree(baseOf(root, sha, rsha, remote)).read('CLAUDE.md')).checks, now = card(tree(sha).read('CLAUDE.md')).checks;
    const { checks, narrowed } = whichChecks(was, now);
    if (narrowed) {
      say(show({ law: 'B9 Checks never narrow', file: 'CLAUDE.md', what: now == null ? 'the pushed card has no "- Checks:" line' : `the pushed card's Checks are not the base's: ${clip(now, 120)}`,
        fix: `keep "${clip(was, 120)}", or add to it as "<that> && <more>"; anything else is ${N.owner}'s call (the overrule line below)` }));
      block = true;
    }
    if (!checks) { say(`${PG}: checks: CLAUDE.md: no "- Checks:" line here or at the base, so nothing ran → add one to the card`); block = true; continue; }
    if (judged.has(`${sha}\0${checks}`)) continue;
    judged.add(`${sha}\0${checks}`);
    const t0 = Date.now(), r = inPushedTree(root, sha, (cwd, env) => run(checks, null, cwd, { shell: true, timeout: 15 * 60 * 1000, env }));
    if (r.ok) say(`${PG}: checks passed in ${((Date.now() - t0) / 1000).toFixed(1)} s on ${sha.slice(0, 7)}: ${checks}`);
    else {
      block = true;
      say(lf(r.out + r.err).trimEnd().split('\n').slice(-30).join('\n'));
      say(`${PG}: checks: CLAUDE.md: Checks ${r.timedOut ? 'timed out' : `failed (exit ${r.code})`}: ${checks} → fix what failed; never narrow Checks:`);
    }
  }
  for (const [, sha, , rsha] of refs) {
    const base = baseOf(root, sha, rsha, remote), L = tree(sha), B = tree(base), pub = card(L.read('CLAUDE.md')).public;
    if (pub && !names && !seen.has('B7')) { seen.add('B7'); say(`${PG}: a public repo, but no ~/.claude/private-names.txt on this machine, so private names were not checked`); }
    const had = new Set(laws(B, root).map(f => f.key));
    for (const f of [...laws(L, root).filter(f => !had.has(f.key)), ...lost(B, L), ...overLimit(L, B).filter(f => f.block), ...ownerWords(root, base, sha, B, L), ...secrets(B, L), ...(pub && names ? privateHits(L, B, names) : [])]) {
      if (seen.has(f.key)) continue;
      seen.add(f.key); say(show(f)); block = true;
    }
  }
  if (block) { say(`${PG}: push refused. Fix the lines above, commit, push again.`); say(overrule('push')); }
  process.exitCode = block ? 1 : 0;
}
// The base card's Checks judge a push, so it can't narrow them. Changing the line would only wait a push for the narrow one
// to run, so B9 refuses that too. The one change that passes adds to the end ("<base> && <more>"), and all of it runs; a later
// ||, ; or lone & could swallow the base's failure, so those are not additions. With no base line (a first push) the pushed one runs.
const addsTo = (was, now) => now.startsWith(`${was} && `) && !/\|\||;|\n|(?:^|[^&])&(?:[^&]|$)/.test(now.slice(was.length + 4));
function whichChecks(was, now) {
  if (was == null || now === was) return { checks: now ?? was, narrowed: false };
  return now != null && addsTo(was, now) ? { checks: now, narrowed: false } : { checks: was, narrowed: true };
}
// The pushed commit in a tree of its own, so Checks judge what is leaving, not what the working tree or another open session
// holds. A linked worktree, so a Checks line that uses git sees that commit as HEAD; beside the checkout, so tests that read a
// sibling repo (../<name>) still find it, dotted so status passes over it. Git's hook variables would
// point it back here. If the tree can't be made nothing was judged, so that is a refusal.
const GIT_HOOK_ENV = /^GIT_(?:DIR|WORK_TREE|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|COMMON_DIR|PREFIX|QUARANTINE_PATH)$/i;
function inPushedTree(root, sha, fn) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !GIT_HOOK_ENV.test(k)));
  let cwd;
  try { cwd = fs.mkdtempSync(path.join(path.dirname(root), '.push-guard-')); } catch { cwd = fs.mkdtempSync(path.join(os.tmpdir(), '.push-guard-')); }
  try {
    const add = run('git', ['worktree', 'add', '--quiet', '--detach', cwd, sha], root, { env });
    return add.ok ? fn(cwd, env) : { ok: false, code: 'no pushed tree', out: '', err: add.err };
  } finally {
    run('git', ['worktree', 'remove', '--force', cwd], root, { env });
    try { fs.rmSync(cwd, { recursive: true, force: true, maxRetries: 3 }); } catch {}
    run('git', ['worktree', 'prune'], root, { env });
  }
}
function baseOf(root, sha, rsha, remote) {
  if (!/^0+$/.test(rsha) && run('git', ['cat-file', '-e', `${rsha}^{commit}`], root).ok) return rsha;
  for (const r of [`refs/remotes/${remote}/HEAD`, 'refs/remotes/origin/HEAD', `refs/remotes/${remote}/main`, `refs/remotes/${remote}/master`]) {
    const b = git(root, 'merge-base', sha, r); if (b) return b;
  }
  return run('git', ['hash-object', '-t', 'tree', '--stdin'], root, { input: '' }).out.trim();
}

// ---------- check: every law on the working tree ----------
function check() {
  const root = git(process.cwd(), 'rev-parse', '--show-toplevel');
  if (!root) { console.log('house: not in a git repo.'); process.exitCode = 1; return; }
  const { all } = findings(root), nb = all.filter(f => f.block).length;
  for (const f of all) console.log(show(f));
  console.log(all.length ? `house check: ${plural(all.length, 'finding')}, ${nb} blocking.` : 'house check: clean.');
  process.exitCode = nb ? 1 : 0;
}

// ---------- prove: the seen-to-fail self test lives in its own file ----------
async function prove() { (await import(new URL('./prove.mjs', import.meta.url))).prove(); }

// ---------- main ----------
const mode = process.argv[2];
if (!MODES[mode]) { console.error('usage: node .claude/house.mjs start|prompt|commit|push|check|prove'); process.exitCode = 2; }
else {
  try { await MODES[mode](); } catch (e) {
    if (mode === 'start' || mode === 'prompt') { process.stdout.write(`house: ${mode} error: ${e.message}\n`); process.exitCode = 0; }
    else { console.error(`house: ${mode} crashed: ${e.stack}`); process.exitCode = 1; }
  }
}

// .claude/parse.mjs: the readers house.mjs and laws.mjs share, kept beside house.mjs for its line limit: git and process
// calls, a tree (the working tree or a commit) as a file list plus an LF reader, logical units, card sections and the card's
// script lines. On its own it does nothing.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { esc as escN, names } from './names.mjs';

const N = names(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));
export const PROSE = /\.(md|txt|markdown|rst)$/i;
export const TEXT = /\.(md|txt|markdown|rst|js|mjs|cjs|json|html?|css|ya?ml|sh|csv|svg|xml|webmanifest)$|(^|\/)[^./]+$/i;
export const CODE = /\.(?:m?js|cjs|jsx?|tsx?|py|cs|swift|kt|java|go|rs|c|cc|cpp|h|hpp|rb|php|sh|ps1|gd|lua|shader|hlsl)$/i;
export const LIMIT = 600;
export const DEC = /^docs\/decisions[^/]*\.md$/i, ROW = /^- 20\d\d/;
export const TAG = new RegExp(`\\[(?:${escN(N.tag)}|confirmed|lesson)(?! date\\])|\\[check `), TAGEND = new RegExp(`\\[(?:${escN(N.tag)}|confirmed|lesson|check)\\b[^\\]]*\\]\\s*$`);
const BREAK = /^(?:[-*+] |\d+\. |#|\||---|```)/; // lines that never start or join a plain paragraph
export const BOARD = ['Next', N.needs, N.pieces.liveCheck, 'Open'];
// "- Board: sections": the repo keeps its own board shape (headed sections, for a repo that had one before the kit), so the
// digest lists its headings and nothing checks it against BOARD. "- Stale-check: own" / "- Doc-agree: own": the repo's Commit-check runs its own.
export const ownBoard = c => /^sections\b/i.test(c.board ?? ''), own = (c, k) => /^own\b/i.test(c[k] ?? '');

export const lf = s => String(s ?? '').replace(/\r\n/g, '\n');
export const norm = s => String(s).replace(/\s+/g, ' ').trim();
export const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
export const clip = (s, n) => (s.length <= n ? s : s.slice(0, Math.max(0, n - 1)) + '…'), esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const keyOf = s => norm(s.replace(/^\s*(?:[-*+]|\d+\.)\s+/, '')), show = f => `house: ${f.law}: ${f.file}: ${f.what} → ${f.fix}`;

// ---------- process helpers ----------
export function run(cmd, args, cwd, o = {}) {
  const opt = { cwd, input: o.input, timeout: o.timeout, env: o.env, encoding: o.raw ? undefined : 'utf8',
    maxBuffer: 1 << 30, windowsHide: true, shell: !!o.shell };
  const r = args ? spawnSync(cmd, args, opt) : spawnSync(cmd, opt);
  return { ok: r.status === 0, code: r.status, out: r.stdout ?? '', err: r.stderr ?? '', timedOut: r.error?.code === 'ETIMEDOUT' };
}
export function git(cwd, ...a) { const r = run('git', a, cwd); return r.ok ? r.out.replace(/\s+$/, '') : null; }

// ---------- trees: a file list plus an LF reader ----------
export function workTree(root) {
  const r = run('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], root);
  const files = [...new Set(r.out.split('\0').filter(Boolean))].filter(f => fs.existsSync(path.join(root, f)));
  const cache = new Map(), load = f => { try { return lf(fs.readFileSync(path.join(root, f), 'utf8')); } catch { return null; } };
  return { files, read: f => (cache.has(f) ? cache.get(f) : cache.set(f, load(f)).get(f)) };
}
export function commitTree(root, sha) {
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
export function units(text) {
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
export const items = lines => units((lines || []).join('\n')).filter(u => u.indent === 0 && /^- /.test(u.text));
export function sections(text) {
  const m = new Map(); let cur = null;
  for (const l of lf(text).split('\n')) {
    const h = /^## (.+?)\s*$/.exec(l);
    if (h) m.set(cur = h[1], []); else if (/^# /.test(l)) cur = null; else if (cur) m.get(cur).push(l);
  }
  return m;
}
export function globRe(g) {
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
export function scope(text) {
  const m = /^---\npaths:\n((?: {2}- "[^"\n]+"\n)+)---(?:\n|$)/.exec(text ?? '');
  return m ? [...m[1].matchAll(/"([^"]+)"/g)].map(x => x[1]) : null;
}
// Script lines. A "- Budget:" line (house v1) is no longer used: it is ignored, and check reports it once.
export function card(text) {
  const c = { checks: null, push: null, named: null, public: false, oldBudget: false, globs: [], count: {} };
  for (const u of units(text ?? '')) {
    const m = /^- (Checks|Commit-check|Push|Budget|Named|Public|Board|Stale-check|Doc-agree|Night report): (.*)$/.exec(u.text);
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
// Where a night run writes its report: the card's "- Night report: <path>" line, else the kit's wip/ path.
export const nightReport = c => (c['night report'] ?? '').replace(/[`'"]/g, '').trim() || 'wip/nightagent-N.md';

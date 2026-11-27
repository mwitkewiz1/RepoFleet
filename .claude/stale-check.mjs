#!/usr/bin/env node
// .claude/stale-check.mjs: the stale-check. Advisory only: it reads, prints, never blocks and always exits 0.
//   node .claude/stale-check.mjs                 the staged change (what the pre-commit hook runs)
//   node .claude/stale-check.mjs --commit <rev>  replay one commit against its parent
//   add --json for findings a machine can read (the self test uses it)
// Ported from a larger Python checker. Its audit found the failure was never noticing a change: it was finding
// the sibling sentence that still named the same token. So this is a commit-time sibling search, not a second judge.
// Given a diff, it finds live doc lines that still name what the diff changed:
//   VANISHED  a code name the diff removed exists nowhere in code any more
//   VALUE     a value changed, and a live line names the field beside the OLD value
// The larger checker's VERBATIM, ABSENCE, CONCEPT and HUNK signals aren't here: each there was paid for by a real miss.
// It can't see a statement that was never true, or one that needs judgment; those need a person.
// It works beside the push-guard and the doc-keeper and reads neither's output: the checks work together on items and
// never flag against each other. A finding lasts one commit: it comes from the diff, so nothing stays lit.
// Node 24, no dependencies, Windows and Linux.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { names } from './names.mjs';

const ME = names(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')).pieces.staleCheck.replace(/^the\s+/i, '').toLowerCase();

const T0 = Date.now(), BUDGET = 4000, MAX_PER_TOKEN = 3, MAX_TOTAL = 12, WINDOW = 160;
const EXT = 'mjs js cjs jsx ts tsx py cs swift kt java go rs c cc cpp h hpp rb php sh ps1 gd lua shader hlsl'.split(' ');
const CODE = new RegExp(`\\.(?:${EXT.join('|')})$`, 'i'), HASH = /\.(?:py|sh|rb|ps1|gd)$/i;
const DATA = /\.(?:unity|prefab|asset|mat|controller|anim)$/i, DATA_VALUE = /^\s*(\w+):\s*(-?\d+(?:\.\d+)?)\s*$/g; // Unity's serialized values
const VENDOR = /(?:^|\/)(?:node_modules|vendor|third_?party|packages|library)\/|\.min\.js$/i, ARCHIVE = /^_archive\//i;
const CODE_SPECS = EXT.map(e => `:(glob)**/*.${e}`);
const DELETED = /~~|\b(?:deleted|removed|retired|gone|archived|no longer exists?|was renamed|superseded|stale)\b/i;
const LOG_LINE = /^\s*[-*]\s*\*\*20\d\d-\d\d-\d\d/; // dated log entries are history by design
const IDENT = /\b[A-Za-z_][A-Za-z0-9_]{5,}\b/g, ANY_IDENT = /[A-Za-z_$][\w$]*/g;
const VALUE = /\b(\w+)\s*[=:]\s*(-?\d+(?:\.\d+)?)[fFdDmM]?\s*(?=[;,)}\]]|$)/g;
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const lf = s => String(s ?? '').replace(/\r\n/g, '\n');
const clip = (s, n) => (s.length <= n ? s : s.slice(0, Math.max(0, n - 3)) + '...');

let ROOT = process.cwd();
function git(...a) {
  const r = spawnSync('git', a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 30, windowsHide: true });
  return r.status === 0 ? r.stdout ?? '' : '';
}
const revArgs = rev => (rev == null ? ['--cached'] : [rev]);
const show = (rev, f) => lf(git('show', rev == null ? `:${f}` : `${rev}:${f}`));

// [path, line, text] for lines holding any fixed string, at rev (null: the index).
function grep(rev, patterns, specs, word = false) {
  if (!patterns.length) return [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stale-check-')), file = path.join(dir, 'p.txt');
  try {
    fs.writeFileSync(file, patterns.join('\n') + '\n');
    const out = git('grep', '-n', '-z', '-I', '-F', '-f', file, ...(word ? ['-w'] : []), ...revArgs(rev), '--', ...specs), res = [];
    for (const rec of out.split('\n')) {
      const p = rec.replace(/\r$/, '').split('\0');
      if (p.length < 3) continue;
      const f = rev != null && p[0].startsWith(rev + ':') ? p[0].slice(rev.length + 1) : p[0];
      res.push([f, +p[1], p.slice(2).join('\0')]);
    }
    return res;
  } finally { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} }
}
// A name that survives only in a comment or a string ("old_name was deleted") no longer exists.
function stripComment(f, line) {
  const s = line.trim();
  if (HASH.test(f)) return s.startsWith('#') ? '' : line.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""').replace(/#.*$/, '');
  if (/^(?:\/\/|\*|\/\*)/.test(s)) return '';
  if (/\.cs$/i.test(f)) line = line.replace(/^\s*(?:\[[^\]]*\]\s*)+/, '');
  return line.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""').replace(/\/\/.*$/, '');
}
function stillInCode(rev, tokens) {
  const want = new Set(tokens), found = new Set(), all = [...want].sort();
  for (let i = 0; i < all.length; i += 400) {
    for (const [f, , text] of grep(rev, all.slice(i, i + 400), CODE_SPECS, true)) {
      if (!VENDOR.test(f)) for (const m of stripComment(f, text).matchAll(ANY_IDENT)) if (want.has(m[0])) found.add(m[0]);
    }
  }
  return found;
}
// Shaped like a name someone chose: keeps `returnHole`, `old_value` and `BIG_LIMIT`; drops `screen` and `AROUND`, which are
// English first, the second as emphasis in a doc (seen on real commits).
const isSymbol = t => t.length >= 6 && /[a-z0-9][A-Z]|[A-Za-z0-9]_[A-Za-z]|^_[a-z]/.test(t);
const wordRe = t => new RegExp(`(?<![A-Za-z0-9_])${esc(t)}(?![A-Za-z0-9_])`, 'g');
const inStrike = (text, at) => [...text.matchAll(/~~.*?~~/g)].some(m => m.index <= at && at < m.index + m[0].length);
function* occurrences(text, token) {
  for (const m of text.matchAll(wordRe(token))) {
    if (!inStrike(text, m.index)) yield { at: m.index, from: Math.max(0, m.index - WINDOW), win: text.slice(Math.max(0, m.index - WINDOW), m.index + token.length + WINDOW) };
  }
}
const snippet = (text, at, width = 110) => {
  const a = Math.max(0, at - Math.floor(width / 2)), s = text.slice(a, a + width).replace(/\t/g, ' ').trim();
  return (a > 0 ? '...' : '') + s + (a + width < text.length ? '...' : '');
};
function differs(a, b) {
  const x = +a, y = +b;
  return Number.isNaN(x) || Number.isNaN(y) ? a !== b : Math.abs(x - y) > 1e-3 * Math.max(Math.abs(x), Math.abs(y), 1e-6);
}

function parseDiff(text) {
  const files = []; let cur = null, hunk = null, oldNo = 0, newNo = 0;
  for (const raw of lf(text).split('\n')) {
    if (raw.startsWith('diff --git ')) {
      const m = /^diff --git a\/(.*) b\/(.*)$/.exec(raw);
      files.push(cur = { path: m ? m[2] : '?', oldPath: m ? m[1] : '?', added: [], removed: [], hunks: [], deleted: false }); hunk = null;
    } else if (!cur) continue;
    else if (raw.startsWith('deleted file mode')) cur.deleted = true;
    else if (raw.startsWith('@@')) {
      const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw);
      if (m) { oldNo = +m[1]; newNo = +m[2]; cur.hunks.push(hunk = []); }
    } else if (!hunk || raw.startsWith('--- ') || raw.startsWith('+++ ')) continue;
    else if (raw[0] === '+') { cur.added.push(newNo); hunk.push(['+', raw.slice(1)]); newNo++; }
    else if (raw[0] === '-') { cur.removed.push(raw.slice(1)); hunk.push(['-', raw.slice(1)]); oldNo++; }
    else if (raw[0] === ' ') { hunk.push([' ', raw.slice(1)]); oldNo++; newNo++; }
  }
  return files;
}
// The card's "Skip:" folders and files are the owner's own: the stale-check leaves them alone too.
function skipList(cardText) {
  const out = [];
  for (const m of lf(cardText).matchAll(/^\s*(?:[-*]\s+)?Skip:\s*(.+)$/gim)) out.push(...m[1].replace(/\[[^\]]*\]/g, '').split(/[\s,]+/).map(w => w.replace(/[`'"]/g, '')).filter(Boolean));
  return out;
}

function scan(rev) {
  const diff = rev == null ? git('-c', 'core.quotepath=off', 'diff', '--cached', '-U3', '--no-color', '--no-ext-diff', '-M')
    : git('-c', 'core.quotepath=off', 'show', '--format=', '-U3', '--no-color', '--no-ext-diff', '-M', '--first-parent', rev);
  const skip = skipList(show(rev, 'CLAUDE.md')), skipped = f => ARCHIVE.test(f) || skip.some(w => (w.endsWith('/') ? f.startsWith(w) : f === w));
  const files = parseDiff(diff).filter(f => !skipped(f.path)), code = files.filter(f => CODE.test(f.path) && !VENDOR.test(f.path));
  const touched = new Map(files.map(f => [f.path, new Set(f.added)]));
  const docSpecs = [...['md', 'txt', 'markdown', 'rst'].map(e => `:(glob)**/*.${e}`), ':(exclude,glob)_archive/**', ':(exclude,glob)_Archive/**',
    ...skip.map(w => (w.endsWith('/') ? `:(exclude,glob)${w}**` : `:(exclude)${w}`))];
  const findings = [], cache = new Map();
  const docHits = tokens => { const k = [...new Set(tokens)].sort(), key = k.join('\n'); if (!cache.has(key)) cache.set(key, grep(rev, k, docSpecs, true)); return cache.get(key); };
  const add = (rule, token, why, f, line, text, at, source) => {
    if (touched.get(f)?.has(line) || LOG_LINE.test(text) || findings.some(x => x.path === f && x.line === line && x.rule === rule)) return; // the committer already edited this line
    findings.push({ rule, token, why, path: f, line, snippet: snippet(text, at), source });
  };
  const rules = {
    vanished() {
      const removed = new Map();
      for (const f of code) {
        for (const l of f.removed) for (const m of stripComment(f.path, l).matchAll(IDENT)) if (isSymbol(m[0]) && !removed.has(m[0])) removed.set(m[0], f.oldPath);
        const stem = path.posix.basename(f.oldPath).replace(/\.[^.]+$/, '');
        if (f.deleted && isSymbol(stem) && !removed.has(stem)) removed.set(stem, f.oldPath);
      }
      if (!removed.size) return;
      const hits = docHits([...removed.keys()]), named = new Map();
      for (const h of hits) for (const t of removed.keys()) if (h[2].includes(t)) (named.get(t) ?? named.set(t, []).get(t)).push(h);
      if (!named.size) return;
      const still = stillInCode(rev, [...named.keys()]);
      for (const [t, list] of [...named].sort(([a], [b]) => a.localeCompare(b))) {
        if (still.has(t)) continue;
        for (const [f, n, text] of list) for (const o of occurrences(text, t)) {
          if (!DELETED.test(o.win)) { add('VANISHED', t, 'no longer exists anywhere in code', f, n, text, o.at, removed.get(t)); break; }
        }
      }
    },
    value() {
      const changes = [];
      for (const f of [...code, ...files.filter(x => DATA.test(x.path))]) for (const hunk of f.hunks) {
        const olds = new Map(), data = DATA.test(f.path);
        for (const [kind, text] of hunk) {
          if (kind === ' ') continue;
          for (const m of data ? text.matchAll(DATA_VALUE) : stripComment(f.path, text).trimEnd().matchAll(VALUE)) {
            if (!isSymbol(m[1]) || (data && m[1].startsWith('m_'))) continue;
            if (kind === '-') olds.set(m[1], m[2]);
            else if (olds.has(m[1]) && differs(olds.get(m[1]), m[2])) changes.push([m[1], olds.get(m[1]), m[2], f.path]);
          }
        }
      }
      if (!changes.length) return;
      const hits = docHits(changes.map(c => c[0]));
      for (const [token, old, now, src] of changes) {
        const oldRe = new RegExp(`${old.startsWith('-') ? '(?<![\\w.])' : '(?<![\\w.\\-−+])'}\\+?${esc(old)}(?!\\d)`), nowRe = new RegExp(`(?<![\\w.])${esc(now)}(?!\\d)`);
        for (const [f, n, text] of hits) {
          if (!text.includes(token)) continue;
          for (const o of occurrences(text, token)) {
            const m = oldRe.exec(o.win);
            if (!m || inStrike(text, o.from + m.index) || nowRe.test(o.win)) continue;
            add('VALUE', token, `was ${old}, now ${now}`, f, n, text, o.from + m.index, src);
            break;
          }
        }
      }
    },
  };
  const left = [];
  for (const [name, rule] of Object.entries(rules)) {
    if (rev == null && Date.now() - T0 > BUDGET) { left.push(name); continue; }
    try { rule(); } catch (e) { findings.push({ rule: 'ERROR', token: name, why: clip(String(e?.message ?? e), 160), path: '', line: 0, snippet: '', source: '' }); }
  }
  return { findings, left };
}

function report({ findings, left }) {
  const stale = findings.filter(f => f.rule !== 'ERROR'), say = s => console.log(s);
  if (stale.length) {
    say(`${ME}: ${stale.length} line${stale.length === 1 ? '' : 's'} may still describe what this commit changed. Advisory: nothing is blocked. Fix each true one in this commit.`);
    const groups = new Map(); let shown = 0;
    for (const f of stale) { const k = `${f.rule}|${f.token}|${f.why}`; (groups.get(k) ?? groups.set(k, []).get(k)).push(f); }
    for (const list of groups.values()) {
      if (shown >= MAX_TOTAL) { say(`  ... ${stale.length - shown} more. After committing: node .claude/stale-check.mjs --commit HEAD`); break; }
      say(`  ${list[0].rule.padEnd(8)} ${clip(list[0].token, 60)}: ${list[0].why}`);
      for (const f of list.slice(0, MAX_PER_TOKEN)) { say(`           ${f.path}:${f.line}  ${f.snippet}`); shown++; }
      if (list.length > MAX_PER_TOKEN) say(`           ... ${list.length - MAX_PER_TOKEN} more with this name`);
    }
  }
  if (left.length) say(`${ME}: stopped at ${BUDGET / 1000} s on a large commit (skipped ${left.join(', ')}). After committing: node .claude/stale-check.mjs --commit HEAD`);
}

try {
  const argv = process.argv.slice(2), json = argv.includes('--json'), at = argv.indexOf('--commit'), rev = at >= 0 ? argv[at + 1] ?? 'HEAD' : null;
  const top = git('rev-parse', '--show-toplevel').trim();
  if (top) {
    ROOT = top;
    const r = scan(rev);
    if (json) console.log(JSON.stringify({ rev, seconds: (Date.now() - T0) / 1000, findings: r.findings, left: r.left }));
    else report(r);
  } else if (json) console.log(JSON.stringify({ rev, findings: [], left: [] }));
} catch (e) {
  console.log(`${ME}: skipped (${clip(String(e?.message ?? e), 160)}); advisory only, nothing blocked.`);
}
process.exitCode = 0;

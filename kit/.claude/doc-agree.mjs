#!/usr/bin/env node
// .claude/doc-agree.mjs: the doc-agree check. Advisory only: it reads, prints, never blocks and always exits 0.
//   node .claude/doc-agree.mjs                 the staged change (what the pre-commit hook runs, after the stale-check)
//   node .claude/doc-agree.mjs --commit <rev>  replay one commit against its parent
//   node .claude/doc-agree.mjs --falsify       plant a disagreement over this repo's real docs and show it is caught
//   add --json for findings a machine can read (the self test uses it)
// Ported from a larger Python checker, kept apart from the stale-check on purpose: nothing was checking that docs agree
// with each other, and the stale-check starts from a code diff, so a commit that changes only a doc gave it nothing.
// One signal:
//   AGREE  a doc line in the diff changes the value written right after a name (`fitScaleMul` 1.15 -> 1.2), and other live
//          doc lines still write that name with the old value. Each is named.
// Skipped: lines this commit edited, dated log lines and dated table rows (history by design), ~~struck~~ text, _archive/,
// and the card's "Skip:" folders and files. A card line "- Doc-agree: own" leaves this to the repo's own Commit-check.
// It can't see a claim with no old value, a disagreement in words, or docs already out of step before this commit; those
// need a person. It reads neither the stale-check's nor the doc-keeper's output. A finding lasts one commit.
// Node 24, no dependencies, Windows and Linux.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { names } from './names.mjs';

const ME = names(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')).pieces.docAgree.replace(/^the\s+/i, '').toLowerCase();

const T0 = Date.now(), MAX_TOTAL = 12, MAX_PER_NAME = 4;
const DOC = /\.(?:md|mdc|txt|markdown|rst)$/i, ARCHIVE = /^_archive\//i;
const LOG_LINE = /^\s*[-*]\s*(?:\*\*)?20\d\d-\d\d-\d\d/, DATED_ROW = /^\s*\|.{0,40}?20\d\d-\d\d-\d\d/; // history by design
const NAME = /(?<![\w`])`?([A-Za-z_]\w{3,})`?(?!\w)/g;
const VALUE = /^[`*\s]*(?:[:=]|\bis\b|\bto\b|\bat\b)?[`*\s]*(\d+(?:\.\d+)*%?)(?![\w-]|\.\d)/;
const lf = s => String(s ?? '').replace(/\r\n/g, '\n');
const clip = (s, n) => (s.length <= n ? s : s.slice(0, Math.max(0, n - 3)) + '...');

let ROOT = process.cwd();
function git(...a) {
  const r = spawnSync('git', a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 30, windowsHide: true });
  return r.status === 0 ? r.stdout ?? '' : '';
}
const show = (rev, f) => lf(git('show', rev == null ? `:${f}` : `${rev}:${f}`));
function skipList(cardText) {
  const out = [];
  for (const m of lf(cardText).matchAll(/^\s*(?:[-*]\s+)?Skip:\s*(.+)$/gim)) out.push(...m[1].replace(/\[[^\]]*\]/g, '').split(/[\s,]+/).map(w => w.replace(/[`'"]/g, '')).filter(Boolean));
  return out;
}
const specsFor = skip => [...['md', 'mdc', 'txt', 'markdown', 'rst'].map(e => `:(glob)**/*.${e}`), ':(exclude,glob)_archive/**', ':(exclude,glob)_Archive/**',
  ...skip.map(w => (w.endsWith('/') ? `:(exclude,glob)${w}**` : `:(exclude)${w}`))];
const skipped = (skip, f) => ARCHIVE.test(f) || skip.some(w => (w.endsWith('/') ? f.startsWith(w) : f === w));

// A name someone chose: in backticks, camelCase or snake_case. `screen` in prose is English.
const isName = (whole, t) => whole.startsWith('`') || whole.endsWith('`') || (t.length >= 6 && /[a-z0-9][A-Z]|[A-Za-z0-9]_[A-Za-z]/.test(t));
const struck = (text, at) => [...text.matchAll(/~~.*?~~/g)].some(m => m.index <= at && at < m.index + m[0].length);
// [name, value, start, end] for every name in the line written with a value right after it.
function pairs(text) {
  const out = [];
  for (const m of text.matchAll(NAME)) {
    if (!isName(m[0], m[1]) || struck(text, m.index)) continue;
    const end = m.index + m[0].length, v = VALUE.exec(text.slice(end, end + 24));
    if (v) { const at = end + v.index + v[0].length - v[1].length; out.push([m[1], v[1], at, at + v[1].length]); }
  }
  return out;
}
function same(a, b) {
  const x = a.replace(/%$/, ''), y = b.replace(/%$/, '');
  return (x.split('.').length <= 2 && y.split('.').length <= 2) ? +x === +y : x === y;
}
const history = text => LOG_LINE.test(text) || DATED_ROW.test(text);

// {path: [[removed texts], [[newLine, added text]]]} for doc files, from a -U0 diff.
function parseDiff(text) {
  const files = new Map(); let cur = null, hunk = null, n = 0;
  for (const raw of lf(text).split('\n')) {
    if (raw.startsWith('diff --git ')) { const m = /^diff --git a\/(.*) b\/(.*)$/.exec(raw); cur = m && DOC.test(m[2]) ? m[2] : null; hunk = null; }
    else if (cur == null) continue;
    else if (raw.startsWith('@@')) { const m = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(raw); n = m ? +m[1] : 0; hunk = [[], []]; (files.get(cur) ?? files.set(cur, []).get(cur)).push(hunk); }
    else if (!hunk || raw.startsWith('--- ') || raw.startsWith('+++ ')) continue;
    else if (raw[0] === '+') hunk[1].push([n++, raw.slice(1)]);
    else if (raw[0] === '-') hunk[0].push(raw.slice(1));
    else if (raw[0] === ' ') n++;
  }
  return files;
}
// [name, old, new, path, line] where a hunk rewrote the value after a name. Per name the values taken away and the values
// written pair up as multisets, so a value on both sides did not change and a line that writes a name twice pairs exactly.
function changes(files) {
  const out = [], seen = new Set();
  for (const [p, hunks] of files) for (const [removed, added] of hunks) {
    const before = new Map(), after = new Map();
    for (const t of removed) if (!history(t)) for (const [nm, v] of pairs(t)) (before.get(nm) ?? before.set(nm, []).get(nm)).push(v);
    for (const [n, t] of added) if (!history(t)) for (const [nm, v] of pairs(t)) (after.get(nm) ?? after.set(nm, []).get(nm)).push([v, n]);
    for (const [nm, olds] of before) {
      const news = [...(after.get(nm) ?? [])], gone = [];
      for (const o of olds) { const i = news.findIndex(([v]) => same(o, v)); if (i < 0) gone.push(o); else news.splice(i, 1); }
      gone.forEach((o, i) => {
        if (!news[i] || seen.has(`${nm}|${o}|${news[i][0]}`)) return;
        seen.add(`${nm}|${o}|${news[i][0]}`); out.push([nm, o, news[i][0], p, news[i][1]]);
      });
    }
  }
  return out;
}
// Live doc lines (rev null: the index) that still write `name` with the old value.
function siblings(rev, specs, name, old, touched) {
  const out = git('grep', '-n', '-z', '-I', '-w', '-F', '-e', name, ...(rev == null ? ['--cached'] : [rev]), '--', ...specs), hits = [];
  for (const rec of out.split('\n')) {
    const p = rec.replace(/\r$/, '').split('\0');
    if (p.length < 3) continue;
    const f = rev != null && p[0].startsWith(rev + ':') ? p[0].slice(rev.length + 1) : p[0], n = +p[1], text = p.slice(2).join('\0');
    if (touched.get(f)?.has(n) || history(text)) continue;
    const hit = pairs(text).find(([nm, v]) => nm === name && same(v, old));
    if (hit) hits.push({ path: f, line: n, snippet: clip(text.slice(Math.max(0, hit[2] - 60), hit[3] + 50).replace(/\t/g, ' ').trim(), 120) });
  }
  return hits;
}
function find(rev, specs, files) {
  const touched = new Map([...files].map(([p, hs]) => [p, new Set(hs.flatMap(h => h[1].map(([n]) => n)))])), findings = [];
  for (const [name, old, now, p, n] of changes(files)) {
    for (const s of siblings(rev, specs, name, old, touched)) findings.push({ rule: 'AGREE', token: name, old, now, source: `${p}:${n}`, ...s });
  }
  return findings;
}
function scan(rev) {
  const skip = skipList(show(rev, 'CLAUDE.md')), specs = specsFor(skip);
  const diff = rev == null ? git('-c', 'core.quotepath=off', 'diff', '--cached', '-U0', '--no-color', '--no-ext-diff', '--', ...specs)
    : git('-c', 'core.quotepath=off', 'show', '--format=', '-U0', '--no-color', '--no-ext-diff', '--first-parent', rev, '--', ...specs);
  const files = new Map([...parseDiff(diff)].filter(([p]) => !skipped(skip, p)));
  return find(rev, specs, files);
}

function report(findings) {
  if (!findings.length) return;
  const say = s => console.log(s), groups = new Map(); let shown = 0;
  say(`${ME}: ${findings.length} live doc line${findings.length === 1 ? '' : 's'} still write${findings.length === 1 ? 's' : ''} a value this commit changed in another doc. Advisory: nothing is blocked. Which is the truth? Fix each in this commit.`);
  for (const f of findings) { const k = `${f.token}|${f.old}|${f.now}`; (groups.get(k) ?? groups.set(k, []).get(k)).push(f); }
  for (const list of groups.values()) {
    if (shown >= MAX_TOTAL) { say(`  ... ${findings.length - shown} more. After committing: node .claude/doc-agree.mjs --commit HEAD`); break; }
    const f = list[0];
    say(`  AGREE    \`${clip(f.token, 60)}\` ${f.old} -> ${f.now} in ${f.source}. Still ${f.old}:`);
    for (const x of list.slice(0, MAX_PER_NAME)) { say(`           ${x.path}:${x.line}  ${x.snippet}`); shown++; }
    if (list.length > MAX_PER_NAME) say(`           ... ${list.length - MAX_PER_NAME} more with this name`);
  }
}

// A checker nobody has seen fail is not a guard: plant a disagreement over the real docs and watch it named, then plant a
// change nothing else writes and watch it stay quiet.
function falsify(json) {
  const skip = skipList(show(null, 'CLAUDE.md')), specs = specsFor(skip), index = new Map();
  for (const rec of git('grep', '-n', '-z', '-I', '--cached', '-E', '[A-Za-z_][A-Za-z0-9_]{3,}`?[ *:=]*[0-9]', '--', ...specs).split('\n')) {
    const p = rec.replace(/\r$/, '').split('\0');
    if (p.length < 3 || history(p[2]) || skipped(skip, p[0])) continue;
    for (const [nm, v, a, b] of pairs(p[2])) if (!v.endsWith('%')) (index.get(`${nm}|${v}`) ?? index.set(`${nm}|${v}`, []).get(`${nm}|${v}`)).push([p[0], +p[1], p[2], a, b]);
  }
  const score = [], say = s => json || console.log(s); let at = null;
  const plant = [...index].sort(([a], [b]) => a.localeCompare(b)).find(([, locs]) => new Set(locs.map(l => l[0])).size >= 2);
  if (!plant) say('NOTFOUND  no name and value is written in two docs here, so there is nothing to plant (not scored)');
  else {
    const [key, locs] = plant, [name, old] = key.split('|'), [p, n, text, a, b] = locs[0], now = old + '9';
    const found = find(null, specs, new Map([[p, [[[text], [[n, text.slice(0, a) + now + text.slice(b)]]]]]]));
    const ok = found.some(f => f.path !== p || f.line !== n);
    at = { path: p, line: n, name, old, now, others: found.length };
    score.push(ok);
    say(`${ok ? 'CAUGHT  ' : 'SURVIVED'}  planted \`${name}\` ${old} -> ${now} at ${p}:${n}; ${found.length} other line${found.length === 1 ? '' : 's'} named`);
  }
  const lonely = find(null, specs, new Map([['wip.md', [[['`docAgreeProbeZq` 3'], [[1, '`docAgreeProbeZq` 4']]]]]]));
  score.push(!lonely.length);
  say(`${lonely.length ? 'NOISY   ' : 'SILENT  '}  a value change nothing else writes stays quiet`);
  const r = { planted: !!plant, at, passed: score.filter(Boolean).length, of: score.length };
  if (json) console.log(JSON.stringify(r)); else say(`${ME} falsify: ${r.passed}/${r.of}`);
}

try {
  const argv = process.argv.slice(2), json = argv.includes('--json'), at = argv.indexOf('--commit'), rev = at >= 0 ? argv[at + 1] ?? 'HEAD' : null;
  const top = git('rev-parse', '--show-toplevel').trim();
  if (!top) { if (json) console.log(JSON.stringify({ rev, findings: [] })); }
  else {
    ROOT = top;
    if (argv.includes('--falsify')) falsify(json);
    else if (rev != null && !git('rev-parse', '--verify', '-q', `${rev}^{commit}`).trim()) console.log(json ? JSON.stringify({ rev, findings: [], error: 'unknown revision' }) : `librarian: unknown revision ${rev}; nothing was checked.`);
    else {
      const findings = scan(rev);
      if (json) console.log(JSON.stringify({ rev, seconds: (Date.now() - T0) / 1000, findings })); else report(findings);
    }
  }
} catch (e) {
  console.log(`${ME}: skipped (${clip(String(e?.message ?? e), 160)}); advisory only, nothing blocked.`);
}
process.exitCode = 0;

// .claude/doc-keeper-text.mjs: the doc-keeper's tuning, plumbing and text parsing, split out of doc-keeper.mjs to keep
// each file under the 600-line limit. doc-keeper.mjs imports it; nothing else does.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { esc as escN, names } from './names.mjs';

const N = names(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));

// Internal tuning: when a note is worth the doc-keeper's time. Never printed as a rule.
export const GROW = 2000, STALE_DAYS = 30, SPLIT_TOPICS = 5, SPLIT_SPARE = 10000, BIG_SECTION = 16000, NEAR = 0.6, WORDS = 8;
export const FAR = 20, CODE_MAX = 2 << 20, IDS_PER_PASS = 150;
export const SHOW = 15; // text output only: notes listed per kind per file before "… N more"
export const KINDS = ['history', 'duplicate', 'status', 'ruling', 'dead-name', 'board', 'growth', 'split'];
export const HOME = {
  history: 'git (the commit says it), or _archive/ word for word with a pointer',
  duplicate: 'one home, a pointer elsewhere',
  status: 'the board, wip.md',
  ruling: `a row in docs/decisions.md, ${N.owner}'s words`,
  'dead-name': `fix it from the code, or ask ${N.owner} once`,
  board: `delete it (git keeps it), or ask ${N.owner} once`,
  growth: 'each new note to its home (the table in house.md)',
  split: 'its own docs/<topic>.md, listed in the card',
};
export const CODE = /\.(?:m?js|cjs|jsx?|tsx?|py|cs|swift|kt|java|go|rs|c|cc|cpp|h|hpp|m|mm|rb|php|sh|ps1|gd|lua|html?|css|shader|hlsl)$/i;
// Text the code names live in besides code: Unity scenes and assets, settings files.
export const CODE_TEXT = /\.(?:asset|unity|prefab|json|ya?ml|xml|plist|gradle|csproj|asmdef|uxml|uss|inputactions|toml|ini|cfg)$/i;
export const CODE_SPECS = ['*.cs', '*.js', '*.mjs', '*.cjs', '*.ts', '*.tsx', '*.jsx', '*.py', '*.swift', '*.kt', '*.java', '*.go', '*.rs',
  '*.c', '*.cc', '*.cpp', '*.h', '*.hpp', '*.m', '*.mm', '*.rb', '*.php', '*.sh', '*.ps1', '*.gd', '*.lua', '*.html', '*.css', '*.shader', '*.hlsl'];
export const EXT = /\.(?:md|txt|m?js|cjs|jsx?|tsx?|json|html?|css|ya?ml|sh|ps1|py|cs|swift|gd|csv|svg|png|jpe?g|blend|docx|xlsx|webmanifest)$/i;
// Names that look like files but no code holds: keys, certificates, build outputs, media.
export const NOTCODE = /\.(?:key|pem|p12|p8|cer|crt|mobileprovision|keystore|jks|plist|asset|unity|prefab|meta|zip|log|bak|env|lock|tmp|dll|so|exe|apk|aab|ipa|pdf|mp3|wav|ogg|mp4|ttf|otf|woff2?)$/i;
export const SKIP = /(?:^|\/)(?:_?archive[^/]*|node_modules|vendor|third_?party|packages|library|sandbox|scratch|te?mp|logs?|worktrees|app|\.git|\.github)(?:\/|$)/i;
export const NOTDOC = /^(?:CHANGELOG|LICENSE|NOTICE|COPYING|CODE_OF_CONDUCT|SECURITY)\b/i;
export const TAG = new RegExp(`\\[(?:${escN(N.tag)}|confirmed|lesson|claude)\\b[^\\]]*\\]|\\[check [^\\]]*\\]`, 'i'), ROW = /^- 20\d\d/;
export const STOP = new Set(('that this with from what when where which there their they them then than have been were will ' +
  'would could should into only also each every about after before over under more most some such just your ' +
  'yours here does done make made said says call ruling owner his him he her she their them they the and for not but').split(' ').concat(N.owner.toLowerCase().split(/\s+/), N.tag));

// ---------- plumbing ----------
export function run(cmd, args, cwd, o = {}) {
  const r = spawnSync(cmd, args, { cwd, input: o.input, encoding: o.raw ? undefined : 'utf8', maxBuffer: 1 << 30, windowsHide: true });
  return { ok: r.status === 0, out: r.stdout ?? '', err: r.stderr ?? '' };
}
export const git = (cwd, ...a) => { const r = run('git', a, cwd); return r.ok ? r.out.replace(/\s+$/, '') : null; };
export const lf = s => String(s ?? '').replace(/\r\n/g, '\n');
export const bytes = s => Buffer.byteLength(lf(s), 'utf8');
export const clip = (s, n) => (s.length <= n ? s : s.slice(0, Math.max(0, n - 1)) + '…');
export const n0 = n => n.toLocaleString('en-US');
export const kb = n => `${Math.max(1, Math.round(n / 1000))} KB`;
export const words = s => lf(s).toLowerCase().replace(/[`*_~>#|]/g, ' ').replace(/[^\p{L}\p{N}' ]+/gu, ' ').split(/\s+/).filter(Boolean);
export const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const globRe = g => new RegExp('^' + g.split(/(\*\*\/?|\*)/).map(p => (p === '**/' ? '(?:.*/)?' : p === '**' ? '.*' : p === '*' ? '[^/]*' : escRe(p))).join('') + '$');

// Live = every tracked or new .md, plus CLAUDE/AGENTS .txt, outside archives, scratch, vendored code and the
// card's "Skip:" list (data folders, files that are the owner's own).
export function isLive(f, skip = []) {
  if (SKIP.test(f) || NOTDOC.test(path.posix.basename(f)) || skip.some(r => r.test(f))) return false;
  return /\.md$/i.test(f) || /(?:^|\/)(?:CLAUDE|AGENTS)\.txt$/i.test(f);
}
// "Skip: players/ leagues/ my-notes.md" anywhere in the card (or --skip on the command line): folders end
// in /, globs may use *.
export function skipList(read, extra = '') {
  const lists = [extra];
  for (const f of ['CLAUDE.md', 'AGENTS.md']) for (const m of lf(read(f)).matchAll(/^\s*(?:[-*]\s+)?Skip:\s*(.+)$/gim)) lists.push(m[1]);
  return lists.flatMap(s => s.replace(/\s*\[[^\]]*\]\s*$/, '').split(/[\s,;]+/)).map(g => g.replace(/[`'"]/g, '').replace(/^\.\//, ''))
    .filter(p => p && !/^none$/i.test(p)).map(p => globRe(p.endsWith('/') ? p + '**' : p));
}
export function role(f) {
  if (f === 'wip.md') return 'board';
  if (/^(?:CLAUDE|AGENTS)\.md$/i.test(f)) return 'card';
  if (/(?:^|\/)(?:CLAUDE|AGENTS)\.txt$/i.test(f)) return 'catchall';
  if (/(?:^|\/)decisions[^/]*\.md$/i.test(f)) return 'decisions';
  if (f === '.claude/rules/house.md') return 'house';
  if (f.startsWith('.claude/rules/') || /\/(?:CLAUDE|AGENTS)\.md$/i.test(f)) return 'area';
  if (/^\.(?:claude|cursor)\/skills\//.test(f)) return 'skill';
  if (f.startsWith('wip/')) return 'brief';
  if (/^README\.md$/i.test(f)) return 'readme';
  return 'ref';
}
// Which copy of a duplicate is the home: the most specific file wins; a catch-all file never does.
export const RANK = ['decisions', 'area', 'ref', 'house', 'card', 'skill', 'brief', 'board', 'readme', 'catchall'];

export function tree(root) {
  const r = run('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], root);
  const files = [...new Set(r.out.split('\0').filter(Boolean))].filter(f => fs.existsSync(path.join(root, f)));
  const cache = new Map();
  const read = f => {
    if (!cache.has(f)) { let s = null; try { s = lf(fs.readFileSync(path.join(root, f), 'utf8')); } catch {} cache.set(f, s); }
    return cache.get(f);
  };
  return { files, read };
}
export function readAt(root, sha, files) {
  const map = new Map();
  if (!files.length) return map;
  const r = run('git', ['cat-file', '--batch'], root, { raw: true, input: files.map(f => `${sha}:${f}`).join('\n') + '\n' });
  const buf = r.out; let i = 0;
  for (const f of files) {
    const nl = buf.indexOf(10, i);
    if (nl < 0) break;
    const head = buf.toString('utf8', i, nl); i = nl + 1;
    if (/ missing$/.test(head)) continue;
    const size = +head.split(' ')[2];
    map.set(f, lf(buf.toString('utf8', i, i + size)));
    i += size + 1;
  }
  return map;
}

// A log section: its heading says status, history, changelog, builds or log. It is noted once, at the heading.
// The heading's numbering and emoji ("## 12. Session log") don't count.
export const LOGRE = /^(?!.*\bdecision)(?:(?:Status(?!\s*(?:&|and)\s)|Change ?log|History|Updates?|Updated)\b|(?:[\w'’ -]{0,40}\s)?(?:Change ?log|History|Log|Builds|Build log)\**\s*(?:\([^)]*\))?\s*$)/i;
export const LOGHEAD = { test: t => /^#{1,6}\s/.test(t) && LOGRE.test(t.replace(/^#{1,6}\s+/, '').replace(/^[^A-Za-z]+/, '')) };
// Lines of a doc, with what never counts as prose (frontmatter, fenced code), each heading's level and size,
// and for a line inside a log section, that section's heading line (log).
export function lines(text) {
  const L = lf(text).split('\n'), out = [], stack = [], open = [];
  let fence = false, front = L[0] === '---';
  L.forEach((raw, i) => {
    const t = raw.trim();
    let skip = fence || front;
    if (front && i > 0 && t === '---') front = false;
    if (/^(```|~~~)/.test(t)) { fence = !fence; skip = true; }
    const h = !skip && /^(#{1,6})\s+\S/.exec(t), lv = h ? h[1].length : 0;
    if (h) {
      while (stack.length && stack.at(-1).lv >= lv) stack.pop();
      while (open.length && open.at(-1).head >= lv) open.pop().end = i;
    }
    const l = { n: i + 1, raw, t, skip, head: lv, log: stack.find(s => s.log)?.n ?? 0, start: i, end: L.length };
    if (h) { stack.push({ lv, n: i + 1, log: LOGHEAD.test(t) }); open.push(l); }
    out.push(l);
  });
  const cum = [0];
  for (const l of out) cum.push(cum.at(-1) + bytes(l.raw) + 1);
  for (const l of out) if (l.head) l.size = cum[l.end] - cum[l.start];
  return out;
}
// Paragraphs and bullets (a bullet keeps its continuation lines). Headings, tables and rules stand apart;
// lines inside a log section are left to the note at its heading.
export const blocks = (L, logToo = false) => units(L).filter(u => !u.table && (logToo || !u.lines[0].log))
  .map(u => ({ n: u.lines[0].n, text: u.lines.map(l => l.t).join(' ').replace(/^(?:[-*+]|\d+\.)\s+/, '') }));
// Prose without tags (a date right after a tag belongs to it), code spans, link targets and URLs.
export const bare = t => t.replace(/\[[^\]]*\](?:\([^)]*\))?(?:\s*\d{4}-\d\d-\d\d)?/g, ' ').replace(/`[^`]*`/g, ' ').replace(/https?:\/\/\S+/g, ' ');
// The same, blanked in place (every offset still points at the same character).
export const blank = (s, re) => s.replace(re, m => m.replace(/[^\n]/g, ' '));
export const unCode = s => blank(blank(s, /`[^`\n]*`|https?:\/\/\S+/g), /\]\([^)\n]*\)/g);
export const QUOTE = /["“][^"”]{0,600}["”]/g, spans = (s, re) => [...s.matchAll(re)].map(m => [m.index, m.index + m[0].length]);
export const within = (rs, i) => rs.some(([a, b]) => i >= a && i < b);
export const TODAY = new Date().toISOString().slice(0, 10);
export const plan = l => /^\s*[-*+] \[[ xX]\]/.test(l.raw), table = l => /^\|/.test(l.t);
export const POINTER = /(?:^|[\s(`"'])_?archive\/\S/i;
// A sentence that says a name went: deleted, renamed, absorbed, moved from, left the disk, no longer, used to, was.
export const GONE = /\b(?:delet(?:e[sd]?|ing)|remov(?:e[sd]?|ing)|retir(?:e[sd]?|ing)|archiv(?:e[sd]?|ing)|renam(?:e[sd]?|ing)|absorb(?:s|ed)?|dropped|superseded|replaced|gone|former(?:ly)?|previously|moved (?:here |in |out )?from|(?:merged|folded) into|left the (?:disk|repo|code|tree|project)|(?:does|did) ?n[o']t exist|no longer|(?<!\b(?:is|are|be|been|being|gets?|got|was|were)\s)used to|was|were)\b/i;
export const WENT = /\b(?:deleted|removed|retired|archived|dropped|superseded|replaced|gone|no longer exists?)\b/i;
// Units: a paragraph, or a bullet with its wrapped lines; a nested bullet keeps its parent bullet as top; a table
// row stands alone. text is the raw lines joined by \n, at[k] where line k starts in it.
export function units(L) {
  const out = []; let cur = null, top = null;
  for (const l of L) {
    if (!l.t || l.skip || l.head || /^-{3,}$/.test(l.t)) { cur = top = null; continue; }
    const bullet = /^(?:[-*+]|\d+\.)\s/.test(l.t), ind = l.raw.search(/\S/);
    if (table(l) || bullet || !cur || cur.table) {
      out.push(cur = { lines: [], table: table(l) });
      cur.top = bullet && ind > 0 && top ? top : cur.table ? ((top = null), cur) : (top = cur);
    }
    cur.lines.push(l);
  }
  for (const u of out) {
    let o = 0; u.at = u.lines.map(l => (o += l.raw.length + 1) - l.raw.length - 1); u.text = u.lines.map(l => l.raw).join('\n');
  }
  return out;
}
export const lineAt = (u, i) => u.lines[u.at.findLastIndex(a => a <= i)];
// The sentence around offset i: ends at . ! ? before a space, at "; ", or where a nested bullet starts.
export function sentence(s, i) {
  let a = 0, b = s.length;
  for (const m of s.matchAll(/[.!?](?=[*_"”')\]]*(?:\s|$))|;\s|\n(?=\s*(?:[-*+]|\d+\.)\s)/g)) {
    const e = m.index + m[0].length;
    if (e <= i) a = e; else if (m.index >= i) { b = m.index; break; }
  }
  return s.slice(a, b);
}

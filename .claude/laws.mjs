// .claude/laws.mjs: the push-guard's laws, kept beside house.mjs for its line limit; house.mjs runs them (check, the
// digest's findings, push). On its own it does nothing. Each takes a tree (as parse.mjs reads it) and returns findings in the
// push-guard's shape: { law, file, what, fix, block, key }.
//   B3 closed file set, B4 area note frontmatter, B6 one script line each   laws(); with reported, R3 card and board shape
//       and R4 uncovered code too, which never block.
//   B5 protected line       lost(): a protected unit at base still exists, whitespace-normalized, somewhere at local.
//   B7 private names        privateNames(), privateHits(): a public repo never takes a name from ~/.claude/private-names.txt.
//   B8 line limit           overLimit(), exemptions(): the owner's 600-line limit on code files; limits() and caps() read its raises.
// B10 and B11 judge only what this push adds, so a repo's old lines never trip them:
//   B10 owner tag, owner words  a new unit tagged [<tag> date] (the owner's tag from names.json) in the card, a rules
//       file or decisions carries the owner's quoted words, in the unit itself or in the message of a pushed commit that
//       touched that file. Why: an agent's own self test once planted a tagged line the owner never said, and nothing noticed.
//   B11 no secrets          a pushed file shaped like a signing key, certificate, provisioning profile or env file is
//       refused; an encrypted copy (*.enc), a public key and an example env file are not. A .gitignore block made into a
//       law, after a real signing-key exposure.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { esc as escN, names } from './names.mjs';
import { BOARD, CODE, DEC, LIMIT, PROSE, ROW, TAG, TEXT, card, clip, esc, globRe, items, keyOf, lf, ownBoard, plural, scope, sections, units } from './parse.mjs';

const N = names(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));
const KEBAB = '[a-z0-9]+(?:-[a-z0-9]+)*';
const ALLOWED = new RegExp(`^(?:CLAUDE\\.md|README\\.md|wip\\.md|wip/${KEBAB}\\.md|docs/${KEBAB}\\.md|_[Aa]rchive/.+` +
  `|\\.claude/rules/${KEBAB}\\.md|\\.claude/skills/${KEBAB}/SKILL\\.md)$`);

const HIS = new RegExp(`\\[${esc(N.tag)} 20\\d\\d-\\d\\d-\\d\\d\\]\\s*$`);
const WHERE = /^(?:CLAUDE\.md|\.claude\/rules\/[^/]+\.md|docs\/decisions[^/]*\.md)$/i;
// Words in quotes: straight or curly, three words or more, so a quoted `name` or "yes" alone doesn't pass for the owner's words.
const QUOTE = /["“][^"“”\n]*\S\s+\S+\s+\S[^"“”\n]*["”]/;
const SECRET = /(?:\.(?:p8|p12|pfx|mobileprovision|provisionprofile|cer|certSigningRequest|keystore|jks|pem|key)|(?:^|\/)\.env(?:\.[\w-]+)?|(?:^|\/)id_(?:rsa|ed25519|ecdsa))$/i;
const NOT_SECRET = /\.enc$|(?:^|\/)\.env\.(?:example|sample|template)$|\.pub$/i;
const BULLET = /^\s*(?:[-*+]|\d+\.)\s+/;
const clip3 = (s, n) => (s.length <= n ? s : s.slice(0, Math.max(0, n - 3)) + '...');
const flat = t => t.replace(BULLET, '').replace(/\s+/g, ' ').trim();

function git(root, ...a) {
  const r = spawnSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, windowsHide: true });
  return r.status === 0 ? r.stdout ?? '' : '';
}
const isCommit = (root, rev) => !!git(root, 'rev-parse', '--verify', '-q', `${rev}^{commit}`).trim();

export function ownerWords(root, base, sha, B, L) {
  const out = [], msgs = new Map();
  // A first push to an empty remote has no base to say which lines are new: every old line would look new, so it judges none.
  if (!isCommit(root, base)) return out;
  const said = f => {
    if (!msgs.has(f)) msgs.set(f, lf(git(root, 'log', '--format=%B%x00', `${base}..${sha}`, '--', f)).split('\0').some(m => QUOTE.test(m)));
    return msgs.get(f);
  };
  // A unit the repo already had, moved or re-wrapped (whitespace aside, from any doc at base), is not new. A tag ends a unit: a
  // bullet and its indented continuation lines, so a quote on the bullet's first line counts for the tag on its last.
  const had = flat(B.files.filter(x => /\.(?:md|txt)$/i.test(x)).map(x => lf(B.read(x) ?? '')).join(' '));
  for (const f of L.files.filter(x => WHERE.test(x))) {
    const lines = lf(L.read(f) ?? '').split('\n');
    lines.forEach((line, i) => {
      if (!HIS.test(line.trim())) return;
      let j = i;
      while (j > 0 && /^\s+\S/.test(lines[j]) && !BULLET.test(lines[j])) j--;
      const unit = flat(lines.slice(j, i + 1).join(' '));
      if (had.includes(unit) || QUOTE.test(unit) || said(f)) return;
      out.push({ law: 'B10 owner tag, owner words', file: `${f}:${i + 1}`, what: `"${clip3(unit, 90)}" is tagged ${N.tag} with no words of ${N.owner}'s`,
        fix: `quote ${N.owner}'s words in it, or in this commit's message as owner: "..."; if ${N.owner} gave a yes and no words, tag it confirmed`, block: true, key: `B10|${f}|${unit}` });
    });
  }
  return out;
}

export function secrets(B, L) {
  const had = new Set(B.files);
  return L.files.filter(f => SECRET.test(f) && !NOT_SECRET.test(f) && !had.has(f)).map(f => ({ law: 'B11 no secrets', file: f,
    what: 'a key, certificate, profile or env file is in the push', fix: 'take it out of the commit and keep it outside the repo (git rm --cached, then .gitignore it); if it was ever pushed, rotate it', block: true, key: `B11|${f}` }));
}

// ---------- laws ----------
export function laws(t, root, reported = false) {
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
export function lost(base, local) {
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
export function privateNames() {
  const t = (() => { try { return fs.readFileSync(process.env.HOUSE_PRIVATE_NAMES || path.join(os.homedir(), '.claude', 'private-names.txt'), 'utf8'); } catch { return null; } })();
  if (t == null) return null;
  return lf(t).split('\n').map(s => s.trim()).filter(s => s && !s.startsWith('#')).map(n => ({ n, re: new RegExp(`(?<!\\w)${esc(n)}(?!\\w)`, 'gi') }));
}
// Each file where a name shows up more often than in base (base null: any at all).
export function privateHits(local, base, names) {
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
// "Skip:" folders and files and vendored code have none. "- Owner raised: <file> to <n>" raises one file; a type, "*.py",
// or a folder, "lab/", raises every file in it: to <n>, or with no number, no limit. A card rule that says so in words
// raises too: "Code files in `lab/` and `tools/` have no 600-line limit (owner raised). [confirmed 2026-11-01]". Either
// counts only with the owner's tag, [<tag> date] or [confirmed date]: a tagged line in the card is the owner's ruling, so
// the kit reads it as written and never asks for it again; untagged, it raises nothing. Every exemption prints in the
// digest and at each push: an invisible exemption is indistinguishable from a hole.
const VENDOR = /(?:^|\/)(?:node_modules|vendor|third_?party|packages|library)\/|\.min\.js$/i;
const OWNER_TAG = new RegExp(`\\[(?:${escN(N.tag)}|confirmed) \\d{4}-\\d{2}-\\d{2}\\b`);
const lineCount = s => (s ? lf(s).replace(/\n$/, '').split('\n').length : 0);
export function limits(cardText) {
  const t = lf(cardText ?? ''), skip = [], raised = new Map();
  for (const m of t.matchAll(/^\s*(?:[-*]\s+)?Skip:\s*(.+)$/gim)) skip.push(...m[1].replace(/\[[^\]]*\]/g, '').split(/[\s,]+/).map(w => w.replace(/[`'"]/g, '')).filter(Boolean));
  for (const [, tag, rest] of t.matchAll(/^\s*-\s+(Owner raised:)?\s*(.+)$/gim)) {
    if (!OWNER_TAG.test(rest)) continue;
    const words = rest.replace(/\[[^\]]*\]/g, '');
    if (!tag) { if (new RegExp(`\\bno ${LIMIT}-line limit\\b`, 'i').test(words)) for (const [, f] of words.matchAll(/`(\*\.\w+|[\w.-][\w./-]*\/|[^\s`]+\.\w+)`/g)) raised.set(f, Infinity); continue; }
    for (const [, f, n] of words.matchAll(/`?([^\s`,;]+)`? to (\d+)/g)) raised.set(f, +n);
    for (const [, f] of words.matchAll(/(?:^|[\s,;])`?(\*\.\w+|[\w.-][\w./-]*\/)(?![\w/])(?!`?\s+to\s+\d)/g)) raised.set(f, Infinity);
  }
  return { skip, raised };
}
export function caps(cardText, limit = LIMIT) {
  const { skip, raised } = limits(cardText);
  const byType = f => [...raised].find(([k]) => (k.endsWith('/') ? f.startsWith(k) : k.startsWith('*.') && f.toLowerCase().endsWith(k.slice(1).toLowerCase())))?.[1];
  return f => (VENDOR.test(f) || skip.some(w => (w.endsWith('/') ? f.startsWith(w) : f === w)) ? Infinity : raised.get(f) ?? byType(f) ?? limit);
}
export function exemptions(cardText) {
  const { skip, raised } = limits(cardText), named = card(cardText).named, out = [];
  if (named && !/^none$/i.test(named)) out.push(`Named ${named}`);
  if (skip.length) out.push(`Skip ${skip.join(' ')}`);
  if (raised.size) out.push(`raised ${[...raised].map(([f, n]) => (n === Infinity ? `${f}, no limit` : `${f} to ${n}`)).join(', ')}`);
  return out.length ? out.join(' · ') : '';
}
export function overLimit(local, base) {
  const cap = caps(local.read('CLAUDE.md'), LIMIT), out = [];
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
    const marks = [[/^\W*(?:last )?updated\b.{0,12}\d/i, 'an "Updated <date>" line'], [/\bapp (?:version )?v?\d+\b|(?<![\w/.-])(?!house-v)[a-z]+-v\d+\b(?![\w.-])/i, 'an app-version line']];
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

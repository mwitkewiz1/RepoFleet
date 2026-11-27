// .claude/laws.mjs: two of the push-guard's laws, kept beside house.mjs (which sits near the 600-line limit). The
// push-guard loads it; on its own it does nothing. Each takes the pushed tree L and its base B (as house.mjs reads them)
// and returns findings in the push-guard's shape. Both judge only what this push adds, so a repo's old lines never trip them.
//   B10 owner tag, owner words  a new unit tagged [<tag> date] (the owner's tag from names.json) in the card, a rules
//       file or decisions carries the owner's quoted words, in the unit itself or in the message of a pushed commit that
//       touched that file. Why: an agent's own self test once planted a tagged line the owner never said, and nothing noticed.
//   B11 no secrets          a pushed file shaped like a signing key, certificate, provisioning profile or env file is
//       refused; an encrypted copy (*.enc), a public key and an example env file are not. A .gitignore block made into a
//       law, after a real signing-key exposure.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { esc, names } from './names.mjs';

const N = names(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));

const lf = s => String(s ?? '').replace(/\r\n/g, '\n');
const clip = (s, n) => (s.length <= n ? s : s.slice(0, Math.max(0, n - 3)) + '...');
const HIS = new RegExp(`\\[${esc(N.tag)} 20\\d\\d-\\d\\d-\\d\\d\\]\\s*$`);
const WHERE = /^(?:CLAUDE\.md|\.claude\/rules\/[^/]+\.md|docs\/decisions[^/]*\.md)$/i;
// Words in quotes: straight or curly, three words or more, so a quoted `name` or "yes" alone doesn't pass for the owner's words.
const QUOTE = /["“][^"“”\n]*\S\s+\S+\s+\S[^"“”\n]*["”]/;
const SECRET = /(?:\.(?:p8|p12|pfx|mobileprovision|provisionprofile|cer|certSigningRequest|keystore|jks|pem|key)|(?:^|\/)\.env(?:\.[\w-]+)?|(?:^|\/)id_(?:rsa|ed25519|ecdsa))$/i;
const NOT_SECRET = /\.enc$|(?:^|\/)\.env\.(?:example|sample|template)$|\.pub$/i;
const BULLET = /^\s*(?:[-*+]|\d+\.)\s+/;
const norm = t => t.replace(BULLET, '').replace(/\s+/g, ' ').trim();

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
  const had = norm(B.files.filter(x => /\.(?:md|txt)$/i.test(x)).map(x => lf(B.read(x) ?? '')).join(' '));
  for (const f of L.files.filter(x => WHERE.test(x))) {
    const lines = lf(L.read(f) ?? '').split('\n');
    lines.forEach((line, i) => {
      if (!HIS.test(line.trim())) return;
      let j = i;
      while (j > 0 && /^\s+\S/.test(lines[j]) && !BULLET.test(lines[j])) j--;
      const unit = norm(lines.slice(j, i + 1).join(' '));
      if (had.includes(unit) || QUOTE.test(unit) || said(f)) return;
      out.push({ law: 'B10 owner tag, owner words', file: `${f}:${i + 1}`, what: `"${clip(unit, 90)}" is tagged ${N.tag} with no words of ${N.owner}'s`,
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

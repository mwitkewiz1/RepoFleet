// .claude/compact.mjs: the PreCompact bookmark, kept beside house.mjs for its line limit. house.mjs loads it in two
// modes: compact (PreCompact) calls save(), and the compact start prints bookmark() under the digest.
// The file is per session and never committed (its folder ignores itself): only the same session reads it, straight
// after its own compaction. save()'s return is instructions to the compaction summary. It never blocks a compaction.
// It reads git and the clock with parse.mjs and names.mjs, as house.mjs does, so both say the same branch and time.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { clock, names } from './names.mjs';
import { clip, git, norm } from './parse.mjs';

const N = names(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')), O = N.owner;
const SAVE = '.claude/compact', KEEP = 14 * 864e5, SAID = 1500, ASK = 600;
const SUMMARY = 'House kit, for this summary: keep the job in progress, what is done and its very next step; every ruling,' +
  ` yes, no or choice ${O} made this session, in ${O}'s exact words; questions still open to ${O}; ideas ${O} raised that are` +
  ' not yet filed; the branch, worktree, files and commands in use. Leave out tool output and process narration.' +
  ` A bookmark with ${O}'s last prompts, the branch and the uncommitted files prints after the summary.\n`;
const saved = (root, id) => path.join(root, SAVE, (String(id ?? '').replace(/[^\w-]/g, '') || 'session') + '.md');
export function save(inp) {
  try {
    const cwd = typeof inp.cwd === 'string' && inp.cwd ? inp.cwd : process.cwd();
    const root = git(cwd, 'rev-parse', '--show-toplevel');
    if (root) {
      const dir = path.join(root, SAVE), c = clock(N), t = turns(inp.transcript_path);
      const dirty = (git(root, 'status', '--porcelain') || '').split('\n').filter(Boolean);
      const text = ['# Bookmark before compaction',
        `Saved ${c.date} ${c.hm} ${N.city} (${inp.trigger || 'compact'}). Branch ${git(root, 'rev-parse', '--abbrev-ref', 'HEAD') || '?'}` +
        ` at ${git(root, 'log', '-1', '--format=%h %s') || 'no commits'}.`,
        '', `## Uncommitted (${dirty.length})`, ...(dirty.length ? dirty.slice(0, 30).map(l => '- ' + l) : ['none']),
        ...(dirty.length > 30 ? [`+${dirty.length - 30} more`] : []),
        '', `## ${O}'s last prompts, oldest first`, ...(t.asks.length ? t.asks.map(a => '- ' + clip(norm(a), ASK)) : ['none found']),
        '', '## Your last reply', t.said ? clip(t.said.trim(), SAID) : 'none found', ''].join('\n');
      fs.mkdirSync(dir, { recursive: true });
      if (!fs.existsSync(path.join(dir, '.gitignore'))) fs.writeFileSync(path.join(dir, '.gitignore'), '*\n');
      for (const f of fs.readdirSync(dir)) {
        const p = path.join(dir, f);
        try { if (f.endsWith('.md') && Date.now() - fs.statSync(p).mtimeMs > KEEP) fs.rmSync(p); } catch {}
      }
      fs.writeFileSync(saved(root, inp.session_id), text);
    }
  } catch {}
  return SUMMARY;
}
// The owner's last three prompts and the last reply, from the transcript's tail. Tool results, command echoes and earlier
// compaction summaries (isCompactSummary) are not prompts.
function turns(p, n = 3) {
  const out = { asks: [], said: '' };
  if (!p || typeof p !== 'string') return out;
  let fd;
  try {
    fd = fs.openSync(p, 'r');
    const size = fs.fstatSync(fd).size, len = Math.min(size, 8 * 1024 * 1024), buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, size - len);
    const lines = buf.toString('utf8').split('\n');
    if (len < size) lines.shift();
    for (let i = lines.length - 1; i >= 0 && (out.asks.length < n || !out.said); i--) {
      if (!lines[i].includes('"message"')) continue;
      let o; try { o = JSON.parse(lines[i]); } catch { continue; }
      if (o.isSidechain || o.isMeta || o.isCompactSummary) continue;
      const c = o.message?.content, parts = typeof c === 'string' ? [{ type: 'text', text: c }] : Array.isArray(c) ? c : [];
      const text = parts.filter(x => x?.type === 'text').map(x => x.text).join('\n').trim();
      if (!text) continue;
      if (o.type === 'assistant' && !out.said) out.said = text;
      if (o.type === 'user' && out.asks.length < n && !parts.some(x => x?.type === 'tool_result') &&
        !/^<(?:command-|local-command|system-reminder|task-notification)/.test(text)) out.asks.unshift(text);
    }
  } catch {} finally { if (fd !== undefined) try { fs.closeSync(fd); } catch {} }
  return out;
}
export function bookmark(root, id) {
  try {
    const t = fs.readFileSync(saved(root, id), 'utf8');
    return `Bookmark from before this compaction (${SAVE}/, never committed). Pick up from it:\n${clip(t, 6000)}\n`;
  } catch { return 'No bookmark was saved before this compaction.\n'; }
}

// .claude/prove.mjs: the kit's seen-to-fail self test; `node .claude/house.mjs prove` runs it.
// It builds a temp repo with a bare remote and a copy of the kit, then plants one defect per push law and per
// doc-keeper detector and checks that each is caught, and that clean work passes. Node 24, no dependencies.
// --names <file> (or PROVE_NAMES) runs every case under that names.json, so a custom set of names is proven too.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { clock, esc, isNight, names } from './names.mjs';

const DIGEST = 3000; // the start digest's own output cap in house.mjs; never a rule
const HOOK = '#!/bin/sh\nexec node .claude/house.mjs push "$@"\n';
const lf = s => String(s ?? '').replace(/\r\n/g, '\n');
const norm = s => String(s).replace(/\s+/g, ' ').trim();
const clip = (s, n) => (s.length <= n ? s : s.slice(0, Math.max(0, n - 1)) + '…');
function run(cmd, args, cwd, o = {}) {
  const opt = { cwd, input: o.input, env: o.env, encoding: 'utf8', maxBuffer: 1 << 30, windowsHide: true, shell: !!o.shell };
  const r = args ? spawnSync(cmd, args, opt) : spawnSync(cmd, opt);
  return { ok: r.status === 0, code: r.status, out: r.stdout ?? '', err: r.stderr ?? '' };
}

export function prove() {
  const t0 = Date.now(), kit = path.dirname(fileURLToPath(import.meta.url)), kitRoot = path.dirname(kit);
  const house = path.join(kit, 'house.mjs');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'house-prove-'));
  const remote = path.join(tmp, 'remote.git'), repo = path.join(tmp, 'clone'), env = { ...process.env };
  for (const k of Object.keys(env)) if (/^GIT_(DIR|WORK_TREE|INDEX_FILE|OBJECT_DIRECTORY|COMMON_DIR|PREFIX)$/.test(k)) delete env[k];
  const at = process.argv.indexOf('--names'), NF = at > 0 ? path.resolve(process.argv[at + 1] ?? '') : process.env.PROVE_NAMES ? path.resolve(process.env.PROVE_NAMES) : null;
  // Every child reads the names this run prints: with no --names, a names file that isn't there, so the plain defaults,
  // even for the kit's own house.mjs in a repo with its own .claude/names.json (the copy-tree prove).
  env.HOUSE_NAMES = NF ?? path.join(tmp, 'no-names.json');
  const N = names(tmp, NF ?? path.join(tmp, 'no-names.json')), bare = s => s.replace(/^the\s+/i, '');
  const PG = N.pieces.pushGuard, ME = bare(N.pieces.docKeeper), me = ME.toLowerCase(), LC = N.pieces.liveCheck;
  const SC = bare(N.pieces.staleCheck).toLowerCase(), DA = bare(N.pieces.docAgree).toLowerCase(), OVR = 'explicit words overrule this check';
  console.log(`names: ${NF ? NF : 'the plain defaults'} (owner ${N.owner}, tag ${N.tag}, ${N.city})`);
  const sh = cmd => run(cmd, null, repo, { shell: true, env }), g = (...a) => run('git', a, repo, { env });
  const W = (f, s) => { fs.mkdirSync(path.dirname(path.join(repo, f)), { recursive: true }); fs.writeFileSync(path.join(repo, f), s); };
  const R = f => fs.readFileSync(path.join(repo, f), 'utf8');
  const tip = () => run('git', ['--git-dir', remote, 'rev-parse', '--verify', '-q', 'main'], tmp, { env }).out.trim();
  const pad = (p, n) => { let s = '', i = 0; while (s.length < n) s += `${p} ${i++}.\n`; return s; }, crlf = s => lf(s).replace(/\n/g, '\r\n');
  const results = [];
  const record = (name, fn) => {
    g('reset', '-q', '--hard', 'origin/main'); g('clean', '-fdq');
    let res; try { res = fn(); } catch (e) { res = e.message; }
    results.push(res === true);
    console.log(`${res === true ? 'PASS' : 'FAIL'}  ${name}${res === true ? '' : ': ' + clip(norm(res), 400)}`);
  };
  const push = (name, plant, want, mark, msg = 'x') => record(name, () => {
    plant();
    const before = tip(), r = sh(`git add -A && git commit -q -m ${JSON.stringify(msg)} && git push -q`), moved = tip() !== before, text = r.out + r.err;
    if (want) return (r.ok && moved) || `push was refused: ${text}`;
    return (!r.ok && !moved && text.includes(mark)) || `expected a refusal naming "${mark}", got exit ${r.code}: ${text}`;
  });
  const CARD = [
    '# Demo repo', '', 'A made-up repo for the house self test.', 'Nobody uses it.', 'Nothing in it is real.', '',
    '## Rules',
    '- Never write item.qty outside applyTxn. [confirmed 2026-10-13]',
    '- Ask before deleting a bin;', `  a bin can hold demo parts. [${N.tag} 2026-10-13]`,
    `- Checks: node -e "process.exitCode = +require('fs').existsSync('FAIL')"`, // FAIL stands in for a failing test
    '- Push: main once Checks pass [confirmed 2026-10-13]',
    '- Named: none', '',
    '## Where things live', '| File | Read when |', '|---|---|',
    '| wip.md | the digest shows its Next, Needs and Open |', '| docs/decisions.md | you need a past owner ruling |',
    '| docs/old-topic.md | never; self test |', ''].join('\n');
  const BOARD_TEXT = ['# wip.md — the board', '', 'Open work only. Done items are deleted (git keeps them).', '',
    '## Next', '**Demo job**', 'Stopped at step 2. Next: label the test bin.', '',
    `## ${N.needs}`, '- N1 Keep the demo bin? — default: keep it [2026-10-13]', '',
    `## ${LC}`, '- Scan the demo bin → wip.md Open [2026-10-12]', '',
    '## Open', '- **Demo item** [2026-10-13] → docs/decisions.md', '  Body line.', ''].join('\n');
  try {
    run('git', ['init', '-q', '--bare', '--initial-branch=main', remote], tmp, { env });
    run('git', ['init', '-q', '--initial-branch=main', repo], tmp, { env });
    for (const [k, v] of [['user.name', 'house prove'], ['user.email', 'prove@example.invalid'], ['commit.gpgsign', 'false'],
      ['core.autocrlf', 'false'], ['core.hooksPath', '.githooks'], ['push.default', 'simple']]) g('config', k, v);
    g('remote', 'add', 'origin', remote);
    W('.claude/house.mjs', fs.readFileSync(house));
    for (const f of ['names.mjs', 'doc-keeper.mjs', 'doc-keeper-text.mjs', 'stale-check.mjs', 'doc-agree.mjs', 'laws.mjs', 'parse.mjs', 'compact.mjs']) if (fs.existsSync(path.join(kit, f))) W(`.claude/${f}`, fs.readFileSync(path.join(kit, f)));
    for (const [h, fallback] of [['pre-push', HOOK], ['pre-commit', HOOK.replace(' push ', ' commit ')]]) {
      const src = path.join(kitRoot, '.githooks', h);
      W(`.githooks/${h}`, fs.existsSync(src) ? lf(fs.readFileSync(src, 'utf8')) : fallback);
      fs.chmodSync(path.join(repo, '.githooks', h), 0o755);
    }
    W('.gitattributes', '.githooks/* text eol=lf\n');
    if (NF) W('.claude/names.json', fs.readFileSync(NF, 'utf8'));
    W('CLAUDE.md', CARD);
    W('wip.md', BOARD_TEXT);
    // A made-up private name; the real list lives in ~/.claude/private-names.txt, never in a repo.
    fs.writeFileSync(env.HOUSE_PRIVATE_NAMES = path.join(tmp, 'private-names.txt'), '# names\nAcme Widgets\n');
    W('docs/decisions.md', 'Read when: you need a past owner ruling. Grep by area; never read whole.\n' +
      `- 2026-10-13 · demo · Every bin gets a label · "label every bin" · fewer lost parts · [${N.tag}]\n`);
    W('docs/old-topic.md', 'Read when: never; self test.\n\n' + pad('Shelf fact', 5000)); // here before the doc-keeper's baseline
    W('.claude/rules/house.md', '# House rules\n\nAnswer first. Ask before deleting.\n');
    W('.claude/rules/demo.md', '---\npaths:\n  - "src/**"\n---\n# demo\n\nDon\'t: rename the demo bin;\nits labels point at it. [lesson 2026-10-13]\n');
    W('src/demo.js', 'export const demo = 1;\n');
    W('app/sw.js', "const VERSION = 'demo-v1';\n");
    const init = sh('git add -A && git commit -q -m init && git push -q -u origin main');
    console.log(`${init.ok && tip() ? 'PASS' : 'FAIL'}  first push to an empty remote passes${init.ok ? '' : ': ' + clip(norm(init.out + init.err), 400)}`);
    results.push(init.ok && !!tip());
    const ask = /^- Ask before[^\n]*\n {2}[^\n]*\n/m.exec(CARD)[0], gone = CARD.replace(ask, '');
    push('clean push passes', () => W('wip.md', R('wip.md').replace('Body line.', 'Body line, edited.')), true);
    push('B3 closed file set refuses', () => W('notes.md', 'A stray note.\n'), false, 'house: B3');
    push('B3 _Archive/ is the archive too (some repos spell it so)', () => W('_Archive/2026-10-old.md', 'Old text.\n'), true);
    push('B4 area note frontmatter refuses', () => W('.claude/rules/scan.md', '---\npaths: src/**\n---\n# scan\n'), false, 'house: B4');
    push('B5 protected line refuses', () => W('CLAUDE.md', gone), false, 'house: B5');
    push('B5 moving the line to _archive/ passes', () => { W('CLAUDE.md', gone); W('_archive/2026-10-moved.md', ask.replace('\n  ', ' ')); }, true);
    const demo = '.claude/rules/demo.md';
    push('B5 a wrapped lesson losing its first line refuses', () => W(demo, R(demo).replace("Don't: rename the demo bin;\n", '')), false, 'house: B5');
    push('B5 re-wrapping a lesson passes', () => W(demo, R(demo).replace(';\n', '; ')), true);
    push('CRLF copies pass', () => {
      for (const f of ['CLAUDE.md', 'wip.md', 'docs/decisions.md', '.claude/rules/demo.md', '.claude/rules/house.md']) W(f, crlf(R(f)));
    }, true);
    push('Checks failure refuses', () => W('FAIL', 'a failing test\n'), false, 'Checks failed');
    push('B6 a decoy Checks line above the real one refuses', () => {
      W('FAIL', 'a failing test\n'); W('CLAUDE.md', CARD.replace('- Checks:', '- Checks: node -e "process.exit(0)"\n- Checks:'));
    }, false, 'house: B6');
    push('moving the card to _archive/ still runs Checks', () => { W('FAIL', 'a failing test\n'); g('mv', 'CLAUDE.md', '_archive/2026-10-old-card.md'); }, false, 'Checks failed');
    const pub = () => W('CLAUDE.md', R('CLAUDE.md').replace('- Named: none', '- Named: none\n- Public: yes'));
    push('B7 a private name in a public repo refuses, and states the overrule rule', () => { pub(); W('src/about.js', '// made at acme widgets\n'); }, false, OVR);
    push('B7 says which name and file', () => { pub(); W('src/about.js', '// made at Acme Widgets\n'); }, false, 'house: B7 private name in a public repo: src/about.js: "Acme Widgets"');
    const rule = l => W('CLAUDE.md', R('CLAUDE.md').replace(/^## Rules\r?\n/m, `## Rules\n${l}\n`));
    push('B10 a new rule with the owner tag and no words of the owner\'s refuses', () => rule(`- Agents may push main. [${N.tag} 2026-11-14]`), false, 'house: B10 owner tag, owner words: CLAUDE.md:');
    push('B10 the owner\'s words in the rule pass, also on the first line of a wrapped one', () => rule(`- Pushing: "agents may push their own branches,\n  never main" [${N.tag} 2026-11-14]`), true);
    record('B10 re-wrapping one of the owner\'s lines, or moving it to a rules file, passes', () => {
      rule(`- Label every demo bin by hand, front and back. [${N.tag} 2026-10-20]`); sh('git add -A && git commit -q -m seed');
      const seed = run('git', ['-c', 'core.hooksPath=no-hooks', 'push', '-q'], repo, { env });
      W('CLAUDE.md', R('CLAUDE.md').replace('by hand, front', 'by hand,\n  front')); const before = tip(), a = sh('git add -A && git commit -q -m x && git push -q');
      W('CLAUDE.md', R('CLAUDE.md').replace(/^- Label every demo bin[^\n]*\n {2}[^\n]*\n/m, ''));
      W('.claude/rules/bins.md', `---\npaths:\n  - "src/**"\n---\n# Bins\n\n- Label every demo bin by hand, front and back. [${N.tag} 2026-10-20]\n`);
      const b = sh('git add -A && git commit -q -m x && git push -q');
      // Leave the repo as the later cases expect it: the line goes to _archive/, the area note goes.
      fs.rmSync(path.join(repo, '.claude', 'rules', 'bins.md')); W('_archive/2026-10-bins.md', `- Label every demo bin by hand, front and back. [${N.tag} 2026-10-20]\n`);
      const c = sh('git add -A && git commit -q -m x && git push -q');
      return (seed.ok && a.ok && tip() !== before && b.ok && c.ok) || `seed ${seed.ok}, re-wrap: ${a.out + a.err} move: ${b.out + b.err} archive: ${c.out + c.err}`;
    });
    record('B10 the owner\'s words in the pushing commit\'s message pass', () => {
      rule(`- Agents may push their own branches. [${N.tag} 2026-11-14]`);
      const before = tip(), r = sh('git add -A && git commit -q -m "Card: branch pushes (owner: \\"agents may push their own branches\\")" && git push -q');
      return (r.ok && tip() !== before) || `refused: ${r.out + r.err}`;
    });
    push('B11 a tracked signing key refuses', () => W('keys/AuthKey_DEMO.p8', 'not a key\n'), false, 'house: B11 no secrets: keys/AuthKey_DEMO.p8');
    push('B11 an encrypted key, a public key and an example env file pass', () => { W('keys/AuthKey_DEMO.p8.enc', 'x\n'); W('keys/id_ed25519.pub', 'x\n'); W('.env.example', 'X=\n'); }, true);
    record('check flags a private name in a public repo, not in a private one', () => {
      W('src/about.js', '// Acme Widgets\n');
      const a = run('node', ['.claude/house.mjs', 'check'], repo, { env }); pub();
      const b = run('node', ['.claude/house.mjs', 'check'], repo, { env });
      return (a.code === 0 && !a.out.includes('B7') && b.code === 1 && b.out.includes('house: B7')) || `private exit ${a.code}: ${a.out} public exit ${b.code}: ${b.out}`;
    });
    record('check flags an uncommitted defect', () => {
      W('notes.md', 'A stray note.\n');
      const r = run('node', ['.claude/house.mjs', 'check'], repo, { env });
      return (r.code === 1 && r.out.includes('house: B3')) || `exit ${r.code}: ${r.out}`;
    });
    record('digest reads card and board', () => {
      const r = run('node', [path.join(repo, '.claude', 'house.mjs'), 'start'], repo, { env, input: JSON.stringify({ source: 'resume', cwd: repo }) });
      const miss = ['Demo job', 'N1 Keep the demo bin', `${LC}: 1. Oldest: Scan the demo bin`, 'App version: demo-v1', 'Open (1): Demo item',
        'Area notes: demo.', 'Findings: ', 'branch main, 0 ahead, 0 behind origin/main', ` ${N.city} · `].filter(x => !r.out.includes(x));
      return (r.ok && r.out.length <= DIGEST && !miss.length && !r.out.includes(`${N.cap(ME)}:`)) || `missing ${miss.join(' | ')} (or a ${ME} line) in: ${r.out}`;
    });
    record('start and prompt finish when stdin stays open (an agent running "No digest?" from a shell)', () => {
      const js = `const {spawn}=require('child_process'),t=Date.now(),c=spawn(process.execPath,[process.argv[1],process.argv[2]],{stdio:['pipe','pipe','ignore']});` +
        `let o='';c.stdout.on('data',d=>o+=d);const k=setTimeout(()=>{c.kill();console.log('hung');process.exit(0)},10000);` +
        `c.on('exit',code=>{clearTimeout(k);console.log(JSON.stringify({code,o}));process.exit(0)})`;
      const got = ['start', 'prompt'].map(m => { const r = run('node', ['-e', js, path.join(repo, '.claude', 'house.mjs'), m], repo, { env, timeout: 20000 }); let g = {}; try { g = JSON.parse(r.out); } catch { g = { out: r.out }; } return [m, g]; });
      const bad = got.filter(([m, g]) => g.code !== 0 || !(m === 'start' ? g.o?.includes('Findings: ') : g.o?.startsWith(N.city + ' ')));
      return !bad.length || bad.map(([m, g]) => `${m}: ${JSON.stringify(g)}`).join(' | ');
    });
    record('prompt line and meter', () => {
      const tr = path.join(tmp, 'transcript.jsonl'), use = (a, b, c) => ({ type: 'assistant', message: { usage: { input_tokens: a, cache_read_input_tokens: b, cache_creation_input_tokens: c } } });
      fs.writeFileSync(tr, [{ type: 'user', message: { content: 'hi' } }, use(10, 1000, 0), use(5, 340000, 10000), { type: 'user', message: { content: 'next' } }].map(o => JSON.stringify(o)).join('\n') + '\n');
      const a = run('node', [house, 'prompt'], tmp, { env, input: JSON.stringify({ prompt: 'fix the scan', transcript_path: tr, session_id: 'x' }) }).out;
      const b = run('node', [house, 'prompt'], tmp, { env, input: JSON.stringify({ prompt: 'More detail please' }) }).out;
      const ok = new RegExp(`^${esc(N.city)} \\w{3} \\d\\d:\\d\\d\\.`).test(a) && a.includes(`Reply temper for ${N.owner}`) && a.includes('one-line plan') && a.includes('about 350K') &&
        !/\d+ words|at most \d/.test(a) && !b.includes('Reply temper');
      return ok || `got: ${a} || ${b}`;
    });
    record('night mode: the prompt line names the card\'s "- Night report:" path, else wip/nightagent-N.md', () => {
      const at = night => { for (let h = 0; h < 24; h++) { const d = new Date(Date.UTC(2026, 10, 30, h, 30)); if (isNight(N, clock(N, d).hour) === night) return d.toISOString(); } };
      const card = path.join(repo, 'CLAUDE.md'), was = fs.readFileSync(card, 'utf8');
      const say = (when, input) => run('node', [path.join(repo, '.claude', 'house.mjs'), 'prompt'], repo, { env: { ...env, HOUSE_NOW: at(when) }, input }).out;
      const go = JSON.stringify({ prompt: 'go', cwd: repo }), plain = say(true, go);
      let carded;
      try { fs.writeFileSync(card, was.replace(/^## Rules\r?\n/m, '## Rules\n- Night report: `Sandbox/nightagentN.md`\n')); carded = say(true, go); } finally { fs.writeFileSync(card, was); }
      const day = say(false, '{}');
      return (plain.includes('its report is wip/nightagent-N.md.') && carded.includes('its report is Sandbox/nightagentN.md.') && !day.includes('applies: run the night skill')) ||
        `plain: ${plain} || carded: ${carded} || day: ${day}`;
    });
    record('no names.json: the digest and prompt line read the machine\'s own zone (TZ set to one this machine isn\'t in)', () => {
      const z = ['Pacific/Auckland', 'Atlantic/Reykjavik'].find(x => x !== Intl.DateTimeFormat().resolvedOptions().timeZone), city = z.split('/').pop();
      const e = { ...env, TZ: z, HOUSE_NAMES: path.join(tmp, 'no-names.json') };
      const d = run('node', [path.join(repo, '.claude', 'house.mjs'), 'start'], repo, { env: e, input: JSON.stringify({ source: 'resume', cwd: repo }) }).out;
      const p = run('node', [house, 'prompt'], tmp, { env: e, input: JSON.stringify({ prompt: 'fix the scan' }) }).out;
      return (d.includes(` ${city} · `) && p.startsWith(`${city} `)) || `TZ ${z}: digest ${d} || prompt ${p}`;
    });
    // The doc-keeper: a clean fixture has no work; one planted target per detector is reported, and the digest says so.
    const keeper = (cwd = repo, ...a) => { const r = run('node', [path.join(repo, '.claude', 'doc-keeper.mjs'), 'detect', '--json', ...a], cwd, { env }); return JSON.parse(r.out || '{}'); };
    record('doc-keeper: the clean fixture has nothing to file (--root from outside)', () => {
      const r = keeper(tmp, '--root', repo); return r.count === 0 || `count ${r.count}: ${JSON.stringify(r.findings)}`;
    });
    const old = { ...env, GIT_AUTHOR_DATE: '2025-01-02T12:00:00Z', GIT_COMMITTER_DATE: '2025-01-02T12:00:00Z' };
    const ghost = ['ghost', 'Helper'].join(''); // built here, so the kit's own code never holds the name
    const commit = msg => { g('add', '-A'); g('commit', '-q', '-m', msg); };
    const none = file => r => !r.findings.some(x => x.file === file) || `wanted no notes in ${file}, got ${JSON.stringify(r.findings)}`;
    const targets = [
      ['history: a changelog section is reported', 'docs/history-demo.md', () => W('docs/history-demo.md', 'Read when: never.\n\n## Changelog\n- ~~Bins were blue~~ now green.\n')],
      ['history: a Status section in a nested topic doc is reported', 'engines/demo/demo.md',
        () => W('engines/demo/demo.md', '# demo engine\n\n## Status\n- Build 3: the oil group.\n\n## Parts\nThe pan is cast iron.\n')],
      ['history: a date that only says who measured it, or when, is not', 'docs/prov-demo.md',
        () => W('docs/prov-demo.md', `Read when: never.\n\nAisle 9 runs from the office wall (measured 2026-10-08, ${N.owner}).\nBins are blue (2026-07-11).\n`), none('docs/prov-demo.md')],
      ['duplicate: a sentence in two docs is reported', 'docs/dup-b.md', () => { for (const f of ['docs/dup-a.md', 'docs/dup-b.md']) W(f, 'Read when: never.\n\nEvery demo bin keeps its label facing the walk aisle at eye height.\n'); }],
      ['status: open work in a reference doc is reported', 'docs/status-demo.md', () => W('docs/status-demo.md', 'Read when: never.\n\nThe scan fix is already shipped, and the label tool is pending.\n')],
      ['ruling: the owner\'s words with no decisions row are reported', 'docs/ruling-demo.md', () => W('docs/ruling-demo.md', `Read when: never.\n\n${N.owner} said "paint the floor lines yellow" after the walk.\n`)],
      ['dead-name: a deleted path, and with --deep a code name that left, are reported', 'docs/dead-demo.md', () => {
        W('src/scanner.js', `export function ${ghost}() { return 1; }\n`); commit('add the scanner');
        fs.rmSync(path.join(repo, 'src/scanner.js')); commit('drop the scanner');
        W('docs/dead-demo.md', `Read when: never.\n\nThe scanner lives in \`src/scanner.js\` and calls \`${ghost}()\`.\n`);
      }, 2, ['--deep']],
      ['dead-name: a path no commit ever held (a plan) is not', 'docs/plan-demo.md',
        () => W('docs/plan-demo.md', 'Read when: never.\n\nThe label tool will live in `src/labels.js`.\n'), none('docs/plan-demo.md')],
      // Each of these was seen to fail on an earlier doc-keeper: the doc's own word that a name went; status words only as open
      // work, one note a paragraph; a strikethrough on the board is a correction, not done; his words are a ruling.
      ['dead-name: a name the doc says went (moved from, a done delete row, under an archive pointer, struck, said elsewhere) is not', 'docs/gone-demo.md', () => {
        const gone = ['a', 'b', 'c', 'd', 'e'].map(x => `src/old-${x}.js`);
        for (const f of gone) W(f, '// demo\n'); commit('add demo tools');
        for (const f of gone) fs.rmSync(path.join(repo, f)); commit('drop demo tools');
        W('docs/gone-demo.md', ['Read when: never.', '', 'This note was moved here from `src/old-a.js`.', '',
          '| Step | Done |', '|---|---|', '| Delete `src/old-b.js` | ✅ Done |', '',
          '- The old demo tools went to `_archive/tools/`:', '  - `src/old-c.js`, dormant since the first commit.', '',
          'The tool is ~~`src/old-d.js`~~ the scanner.', '', 'An agent once added `src/old-e.js` to the demo build.', '',
          'Both `src/old-e.js` copies were deleted.', ''].join('\n'));
      }, r => !r.findings.some(x => x.kind === 'dead-name') || `got ${JSON.stringify(r.findings.filter(x => x.kind === 'dead-name'))}`],
      ['status: his words, a design note, a negation and a phrase are not open work; a wrapped paragraph is one note', 'docs/status-quiet.md', () => {
        W('docs/status-quiet.md', ['Read when: never.', '', 'Owner: *"the bins stay in progress until spring"* and that is final.', '',
          'The label printer is a design, not built.', '', 'The scan fix is not built, deliberately.', '', 'No device check is pending.', '',
          'A micro-win in progress is the reward loop.', '', `The bin move is pending a label (${N.owner}, 2026-10-13).`, ''].join('\n'));
        W('docs/status-wrap.md', 'Read when: never.\n\nThe label tool is pending a fix, and the\nprinter is still pending review.\n');
      }, r => {
        const s = f => r.findings.filter(x => x.kind === 'status' && x.file === f).length;
        return (s('docs/status-quiet.md') === 0 && s('docs/status-wrap.md') === 1) || `got ${JSON.stringify(r.findings.filter(x => x.kind === 'status'))}`;
      }],
      ['board: a struck correction is history, not done; an item marked done but still open is not done', 'wip.md', () => {
        W('wip.md', R('wip.md') + '- **Demo shelf** [2026-10-13] → docs/decisions.md\n  It sits on ~~shelf 3~~ shelf 4.\n' +
          '- **Glass check ✅ READY FOR GLASS** [2026-10-13] → docs/decisions.md\n');
      }, r => {
        const done = r.findings.filter(x => x.kind === 'board' && /marked done/.test(x.text)), struck = r.findings.filter(x => x.kind === 'history' && x.file === 'wip.md');
        return (!done.length && struck.length === 1) || `got ${JSON.stringify(r.findings.filter(x => x.file === 'wip.md'))}`;
      }],
      ['history: a line with his words is a ruling, never history to delete', 'docs/his-demo.md', () => {
        W('docs/his-demo.md', `Read when: never.\n\n- ~~Blue bins~~ green bins (${N.owner}, 2026-10-11: "paint the demo bins green").\n`);
      }, r => {
        const mine = r.findings.filter(x => x.file === 'docs/his-demo.md');
        return (!mine.some(x => x.kind === 'history') && mine.some(x => x.kind === 'ruling')) || `got ${JSON.stringify(mine)}`;
      }],
      ['history: his verdicts, "the owner ruled" and his idea in quotes are his words, never history', 'docs/verdict-demo.md', () => {
        W('docs/verdict-demo.md', ['Read when: never.', '', '✅ **Owner verdicts on the carried items, 2026-09-16:** *"confirm the scan step on the demo shelf"*', '',
          '- ~~Shelf 3~~ shelf 4: the owner ruled the top shelf stays clear.', '',
          '✅ Done: his idea, *"a demo bin for every size"*, is on the floor.', ''].join('\n'));
      }, r => {
        const mine = r.findings.filter(x => x.file === 'docs/verdict-demo.md');
        return !mine.some(x => x.kind === 'history') || `got ${JSON.stringify(mine)}`;
      }],
      ['history: a check mark for emphasis, a named dated event and a "was … which now" are not; a done mark is', 'docs/hist-loud.md', () => {
        W('docs/hist-quiet.md', ['Read when: never.', '', '✅ That makes the demo fix cheap.', '',
          'The rim reads gray, the failure the 2026-08-09 playtest found.', '',
          'The carve was an invisible dimple (fixed by the ring cap, which the well now needs).', ''].join('\n'));
        W('docs/hist-loud.md', 'Read when: never.\n\n✅ Done 2026-10-01: the label tool.\n');
      }, r => (!r.findings.some(x => x.file === 'docs/hist-quiet.md') && r.findings.some(x => x.kind === 'history' && x.file === 'docs/hist-loud.md')) ||
        `got ${JSON.stringify(r.findings.filter(x => /hist-/.test(x.file)))}`],
      ['board: a done mark, and old Open items as one note; an old Needs item never', 'wip.md', () => {
        W('wip.md', R('wip.md').replace(`## ${LC}`, `- N2 Paint the old bins? — default: no [2025-01-02]\n\n## ${LC}`) +
          '- **Stale demo item** [2025-01-02] → docs/decisions.md\n  Nobody touched it.\n');
        run('git', ['commit', '-q', '-am', 'old items'], repo, { env: old });
        W('wip.md', R('wip.md') + '- **Finished demo item ✅** [2026-10-13] → docs/decisions.md\n');
      }, r => {
        const b = r.findings.filter(x => x.kind === 'board');
        return (b.length === 2 && b.some(x => /Open items untouched/.test(x.text)) && b.some(x => /marked done/.test(x.text))) || `got ${JSON.stringify(b)}`;
      }],
      ['growth: counted since the last doc-keeper commit', '.claude/rules/house.md', () => {
        g('commit', '-q', '--allow-empty', '-m', `${me}: filed the demo`);
        W('.claude/rules/house.md', R('.claude/rules/house.md') + pad('A new house note about demo bins', 3000));
      }, r => r.findings.some(x => x.kind === 'growth' && x.text.includes(`since ${me}: `)) || `got ${JSON.stringify(r.findings)}`],
      ['growth: with no doc-keeper commit, counted from its arrival; an older 5 KB doc is not growth', 'docs/new-topic.md',
        () => W('docs/new-topic.md', 'Read when: never.\n\n' + pad('New shelf fact', 5000)),
        r => (r.findings.some(x => x.kind === 'growth' && x.file === 'docs/new-topic.md' && x.text.includes(`the ${ME} arrived`)) &&
          !r.findings.some(x => x.file === 'docs/old-topic.md')) || `got ${JSON.stringify(r.findings)}`],
      ['split: an oversized section is named', 'docs/big-section.md', () => W('docs/big-section.md', 'Read when: never.\n\n## Small\n' + pad('Demo aisle fact', 11000) + '\n## Big\n' + pad('Demo rack fact', 20000))],
    ];
    for (const [name, file, plant, want = 1, args = []] of targets) record(`doc-keeper ${name}`, () => {
      plant();
      const r = keeper(repo, ...args);
      if (typeof want === 'function') return want(r);
      const k = name.split(':')[0], hit = (r.findings || []).filter(x => x.kind === k && x.file === file);
      return hit.length >= want || `wanted ${want} ${k} in ${file}, got ${JSON.stringify(r.findings)}`;
    });
    record('doc-keeper growth: with no doc-keeper commit and no doc-keeper in the history, a 5 KB doc is not growth', () => {
      const plain = path.join(tmp, 'plain');
      run('git', ['init', '-q', '--initial-branch=main', plain], tmp, { env });
      fs.mkdirSync(path.join(plain, 'docs')); fs.writeFileSync(path.join(plain, 'docs', 'topic.md'), 'Read when: never.\n\n' + pad('Plain fact', 5000));
      run('git', ['-c', 'user.name=p', '-c', 'user.email=p@example.invalid', 'commit', '-q', '--allow-empty', '-m', 'empty'], plain, { env });
      const r = keeper(tmp, '--root', plain);
      return (r.since === null && r.byKind?.growth === 0) || `since ${JSON.stringify(r.since)}, growth ${r.byKind?.growth}`;
    });
    record('doc-keeper ruling: with no decisions file, rulings in prose are one question, answered by a card "- Rulings:" line or any Decisions heading', () => {
      const plain = path.join(tmp, 'no-rows'), said = `# Plain\n\n${N.owner} said "paint the floor lines yellow" after the walk.\n`;
      run('git', ['init', '-q', '--initial-branch=main', plain], tmp, { env });
      fs.writeFileSync(path.join(plain, 'CLAUDE.md'), said);
      const asked = () => (keeper(tmp, '--root', plain).findings || []).some(x => /rulings sit in prose/.test(x.text));
      const before = asked();
      fs.appendFileSync(path.join(plain, 'CLAUDE.md'), '\n## Rules\n- Rulings: CLAUDE.md, the tagged lines\n');
      const carded = asked();
      fs.writeFileSync(path.join(plain, 'CLAUDE.md'), said);
      fs.mkdirSync(path.join(plain, 'docs')); fs.writeFileSync(path.join(plain, 'docs', 'design.md'), 'Read when: never.\n\n## Locked Design Decisions\n- Bins stay blue.\n');
      const after = asked();
      return (before && !carded && !after) || `asked with no heading: ${before}; asked with "- Rulings:": ${carded}; asked with "## Locked Design Decisions": ${after}`;
    });
    record('digest names the doc-keeper when it has work', () => {
      targets[0][2]();
      const r = run('node', [path.join(repo, '.claude', 'house.mjs'), 'start'], repo, { env, input: JSON.stringify({ source: 'resume', cwd: repo }) });
      return new RegExp(`^${esc(N.cap(ME))}: \\d+ notes? to file \\(say "${esc(me)}"\\)\\.$`, 'm').test(r.out) || `no ${ME} line in: ${r.out}`;
    });
    record('R3 an app version on the board is flagged; a kit version, a branch or a file name is not', () => {
      const b0 = R('wip.md'), chk = extra => {
        W('wip.md', b0 + `- **Version note** [2026-11-29] → app/sw.js\n  ${extra}\n`);
        const o = run('node', ['.claude/house.mjs', 'check'], repo, { env }).out; W('wip.md', b0); return o.includes('an app-version line');
      };
      const app = chk('The phones run demo-v2 now.'), kit = chk('On kit/house-v2, then house-v3; see _archive/2026-11-wip-v2-item.md.');
      return (app && !kit) || `app version flagged: ${app}; kit names flagged: ${kit}`;
    });
    record('a board in its own shape ("- Board: sections"): check and the doc-keeper leave it be, the digest lists its headings; without the line both flag it', () => {
      W('wip.md', '# wip.md — the AI work board\n\n**Updated 2026-11-05.**\n\n## 📱 NEEDS GLASS — build 9\n- ✅ **Bin label passed**\n\n## 🅿 PARKED\n| 1 | the ~~blue~~ green bin | → docs/decisions.md |\n');
      const chk = () => run('node', ['.claude/house.mjs', 'check'], repo, { env }).out, mine = () => (keeper().findings || []).filter(x => x.file === 'wip.md').length;
      const off = chk(), offKeeper = mine();
      W('CLAUDE.md', R('CLAUDE.md').replace('- Named: none', '- Named: none\n- Board: sections'));
      const on = chk(), onKeeper = mine(), d = run('node', [path.join(repo, '.claude', 'house.mjs'), 'start'], repo, { env, input: JSON.stringify({ source: 'resume', cwd: repo }) }).out;
      return (off.includes('R3 board shape') && offKeeper > 0 && !on.includes('R3 board shape') && onKeeper === 0 && d.includes('Board, its own shape (2 sections') &&
        d.includes('- 📱 NEEDS GLASS — build 9') && !new RegExp(`${esc(N.needs)}|Board headings missing|Open: none`).test(d)) || `off: ${off} (${offKeeper}) on: ${on} (${onKeeper}) digest: ${d}`;
    });
    // Commit time: the card's Commit-check refuses, the stale-check only warns. Each is seen both ways.
    const tryCommit = () => sh('git add -A && git commit -q -m x');
    const withCheck = cmd => W('CLAUDE.md', R('CLAUDE.md').replace('- Named:', `- Commit-check: ${cmd} [confirmed 2026-11-04]\n- Named:`));
    const badCheck = `node -e "process.exitCode = +require('fs').existsSync('BAD')"`;
    record('Commit-check passing lets the commit through; failing refuses it, states the overrule rule and never prints the command', () => {
      withCheck(badCheck);
      const a = tryCommit(); W('BAD', 'x\n'); const b = tryCommit(), said = a.out + a.err, t = b.out + b.err;
      return (a.ok && said.includes('Commit-check passed') && !b.ok && t.includes('Commit-check failed') && t.includes(OVR) && !t.includes('hooksPath')) || `first: ${said} second, exit ${b.code}: ${t}`;
    });
    record('a commit that removes its Commit-check line is still judged by it', () => {
      withCheck(badCheck); tryCommit();
      W('CLAUDE.md', R('CLAUDE.md').replace(/- Commit-check:.*\r?\n/, '')); W('BAD', 'x\n');
      const b = tryCommit(), t = b.out + b.err;
      return (!b.ok && t.includes('Commit-check failed')) || `exit ${b.code}: ${t}`;
    });
    record('a Commit-check that cannot run says UNVERIFIED, never a pass, and the commit goes on', () => {
      withCheck('no-such-command-at-all');
      const a = tryCommit(), t = a.out + a.err;
      return (a.ok && t.includes('UNVERIFIED') && !t.includes('Commit-check passed')) || `exit ${a.code}: ${t}`;
    });
    record('a Commit-check that exits 0 but says it is unverified is UNVERIFIED, and its own words print', () => {
      withCheck(`node -e "console.log('standing: G2'); if (require('fs').existsSync('NOPY')) console.error('no python: this commit is unverified')"`);
      const a = tryCommit(), ta = a.out + a.err; W('NOPY', 'x\n'); const b = tryCommit(), tb = b.out + b.err;
      return (a.ok && ta.includes('standing: G2') && ta.includes('Commit-check passed') && b.ok && tb.includes('this commit is unverified') &&
        tb.includes('UNVERIFIED, it says so itself') && !tb.includes('Commit-check passed')) || `first: ${ta} second: ${tb}`;
    });
    const hist = (...a) => JSON.parse(run('node', ['.claude/stale-check.mjs', '--json', ...a], repo, { env }).out || '{}');
    const tally = 'export function tallyBins() { return 1; }\nexport function keptHelper() { return 2; }\nexport const AROUND = 1;\nexport const SHELF_COUNT = 40;\n';
    const live = 'Read when: never.\n\nThe label tool calls `tallyBins` every hour.\n';
    record('stale-check VANISHED names the line a change made false; the commit goes through, and --commit replays it', () => {
      W('src/tally.js', tally); W('docs/live-demo.md', live); commit('seed');
      W('src/tally.js', tally.replace(/^.*tallyBins.*\n/m, '')); g('add', '-A');
      const hit = r => (r.findings || []).filter(f => f.rule === 'VANISHED' && f.token === 'tallyBins' && f.path === 'docs/live-demo.md' && f.line === 3).length;
      const staged = hit(hist()), c = sh('git commit -q -m drop'), t = c.out + c.err, replay = hit(hist('--commit', 'HEAD'));
      return (staged === 1 && replay === 1 && c.ok && t.includes(`${SC}: 1 line`) && t.includes('docs/live-demo.md:3') && t.includes('nothing is blocked')) || `staged ${staged}, replay ${replay}, exit ${c.code}: ${t}`;
    });
    record('stale-check VANISHED stays quiet on a line edited in the same commit, struck, said gone, skipped, a name still in code, or a word in capitals; the live control fires', () => {
      W('docs/caps-demo.md', 'Read when: never.\n\nTHE TRAP IT IS BUILT AROUND.\n');
      W('src/tally.js', tally); W('src/other.js', 'export const also = keptHelper;\n');
      W('docs/live-demo.md', live); W('docs/edit-demo.md', 'Read when: never.\n\nIt calls `tallyBins`.\n');
      W('docs/struck-demo.md', 'Read when: never.\n\nIt calls ~~`tallyBins`~~ the scanner.\n');
      W('docs/gone-demo.md', 'Read when: never.\n\nThe old `tallyBins` was removed.\n');
      W('docs/kept-demo.md', 'Read when: never.\n\nIt calls `keptHelper`.\n');
      W('README.md', 'It calls `tallyBins`.\n');
      W('CLAUDE.md', R('CLAUDE.md').replace('- Named:', '- Skip: README.md\n- Named:')); commit('seed');
      W('src/tally.js', 'export const SHELF_COUNT = 40;\n'); W('docs/edit-demo.md', 'Read when: never.\n\nIt calls `tallyBins` no more; the scanner took over.\n'); g('add', '-A');
      const got = (hist().findings || []).filter(f => f.rule === 'VANISHED').map(f => f.path).sort().join(',');
      return got === 'docs/live-demo.md' || `wanted only docs/live-demo.md, got ${got}`;
    });
    record('"- Stale-check: own": the repo\'s own Commit-check keeps the history, so the kit\'s stale-check stays quiet', () => {
      W('src/tally.js', tally); W('docs/live-demo.md', live); W('CLAUDE.md', R('CLAUDE.md').replace('- Named:', '- Stale-check: own\n- Named:')); commit('seed');
      W('src/tally.js', tally.replace(/^.*tallyBins.*\n/m, ''));
      const c = sh('git add -A && git commit -q -m drop'), t = c.out + c.err;
      return (c.ok && !t.includes(`${SC}:`)) || `exit ${c.code}: ${t}`;
    });
    record('stale-check VALUE names a line beside the old value, in JS, Python and Unity data; a line with the new value and Unity\'s own m_ fields stay quiet', () => {
      W('src/tally.js', tally); W('src/tally.py', 'BIN_WIDTH = 12\n'); W('src/wave.asset', '  minSpacing: 0.12\n  m_Hidden_Flag: 1\n');
      W('docs/value-demo.md', 'Read when: never.\n\nSHELF_COUNT is 40 today.\n\nBIN_WIDTH is 12 today.\n\nminSpacing is 0.12 today.\n\nm_Hidden_Flag is 1 today.\n');
      W('docs/value-new.md', 'Read when: never.\n\nSHELF_COUNT went from 40 to 44.\n');
      W('docs/value-none.md', 'Read when: never.\n\nSHELF_COUNT is whatever the code says.\n'); commit('seed');
      W('src/tally.js', tally.replace('= 40', '= 44')); W('src/tally.py', 'BIN_WIDTH = 13\n'); W('src/wave.asset', '  minSpacing: 0.09\n  m_Hidden_Flag: 2\n'); g('add', '-A');
      const got = (hist().findings || []).filter(f => f.rule === 'VALUE').map(f => `${f.path}:${f.line}:${f.why}`).sort().join(' | ');
      return got === 'docs/value-demo.md:3:was 40, now 44 | docs/value-demo.md:5:was 12, now 13 | docs/value-demo.md:7:was 0.12, now 0.09' || `got ${got}`;
    });
    record('stale-check always exits 0: outside a repo and on a bad rev', () => {
      const a = run('node', [path.join(repo, '.claude', 'stale-check.mjs')], tmp, { env }), b = run('node', ['.claude/stale-check.mjs', '--commit', 'nosuchrev'], repo, { env });
      return (a.ok && b.ok) || `outside exit ${a.code}, bad rev exit ${b.code}`;
    });
    const lib = (...a) => JSON.parse(run('node', ['.claude/doc-agree.mjs', '--json', ...a], repo, { env }).out || '{}');
    const scale = 'Read when: never.\n\nThe shelf uses `binScale` 1.15 for the wide bins.\n';
    record('doc-agree AGREE names a doc that still writes the old value another doc just changed; the commit goes through, and --commit replays it', () => {
      W('docs/scale-a.md', scale); W('docs/scale-b.md', 'Read when: never.\n\nWide bins: `binScale` is **1.15** (his call).\n'); commit('seed');
      W('docs/scale-a.md', scale.replace('1.15', '1.2')); g('add', '-A');
      const hit = r => (r.findings || []).filter(f => f.rule === 'AGREE' && f.token === 'binScale' && f.old === '1.15' && f.now === '1.2' && f.path === 'docs/scale-b.md' && f.line === 3).length;
      const staged = hit(lib()), c = sh('git commit -q -m bend'), t = c.out + c.err, replay = hit(lib('--commit', 'HEAD'));
      return (staged === 1 && replay === 1 && c.ok && t.includes(`${DA}: 1 live doc line`) && t.includes('docs/scale-b.md:3') && t.includes('nothing is blocked')) || `staged ${staged}, replay ${replay}, exit ${c.code}: ${t}`;
    });
    record('doc-agree stays quiet on a line edited in the same commit, a dated log line or row, struck text, _archive/, a Skip file, prose words and the new value; the live control fires', () => {
      const doc = body => `Read when: never.\n\n${body}\n`;
      W('docs/scale-a.md', scale); W('docs/live-b.md', doc('Still `binScale` 1.15 here.'));
      W('docs/edit-b.md', doc('Edited: `binScale` 1.15.')); W('docs/log-b.md', doc('- **2026-11-01** `binScale` 1.15 shipped.\n\n| 2026-11-02 | `binScale` 1.15 |'));
      W('docs/struck-b.md', doc('It was ~~`binScale` 1.15~~ once.')); W('_archive/2026-11-old.md', '`binScale` 1.15\n'); W('README.md', '`binScale` 1.15\n');
      W('docs/prose-b.md', doc('The scale 1.15 and the binscale word 1.15 in prose.')); W('docs/new-b.md', doc('Already `binScale` 1.2.'));
      W('CLAUDE.md', R('CLAUDE.md').replace('- Named:', '- Skip: README.md\n- Named:')); commit('seed');
      W('docs/scale-a.md', scale.replace('1.15', '1.2')); W('docs/edit-b.md', doc('Edited: `binScale` 1.15 until today.')); g('add', '-A');
      const got = (lib().findings || []).map(f => `${f.path}:${f.line}`).sort().join(',');
      return got === 'docs/live-b.md:3' || `wanted only docs/live-b.md:3, got ${got}`;
    });
    record('"- Doc-agree: own": the repo\'s own Commit-check keeps doc agreement, so the kit\'s doc-agree stays quiet', () => {
      W('docs/scale-a.md', scale); W('docs/live-b.md', 'Read when: never.\n\nStill `binScale` 1.15 here.\n'); W('CLAUDE.md', R('CLAUDE.md').replace('- Named:', '- Doc-agree: own\n- Named:')); commit('seed');
      W('docs/scale-a.md', scale.replace('1.15', '1.2'));
      const c = sh('git add -A && git commit -q -m bend'), t = c.out + c.err;
      return (c.ok && !t.includes(`${DA}:`)) || `exit ${c.code}: ${t}`;
    });
    record('doc-agree --falsify catches a planted disagreement over the real docs and stays quiet on a lone change; it always exits 0', () => {
      W('docs/scale-a.md', scale); W('docs/live-b.md', 'Read when: never.\n\nStill `binScale` 1.15 here.\n'); commit('seed');
      const f = JSON.parse(run('node', ['.claude/doc-agree.mjs', '--falsify', '--json'], repo, { env }).out || '{}');
      const a = run('node', [path.join(repo, '.claude', 'doc-agree.mjs')], tmp, { env }), b = run('node', ['.claude/doc-agree.mjs', '--commit', 'nosuchrev'], repo, { env });
      return (f.planted && f.passed === 2 && f.of === 2 && a.ok && b.ok && b.out.startsWith(`${DA}: unknown revision`)) || `falsify ${JSON.stringify(f)}, outside exit ${a.code}, bad rev exit ${b.code}: ${b.out}`;
    });
    record('settings ask before the overrule path and deny force-push, a hard reset and a skipped hook, in Bash and PowerShell alike', () => {
      const p = JSON.parse(fs.readFileSync(path.join(kit, 'settings.json'), 'utf8')).permissions ?? {}, miss = [];
      if (!(p.ask ?? []).includes('Bash(git * core.hooksPath=*)')) miss.push('ask overrule');
      for (const w of ['Bash(git push * --force*)', 'Bash(git push * -f*)', 'Bash(git reset --hard*)', 'Bash(git commit -n*)', 'Bash(git reset * --hard*)']) if (!(p.deny ?? []).includes(w)) miss.push(w);
      for (const k of ['deny', 'ask']) for (const w of (p[k] ?? []).filter(x => x.startsWith('Bash('))) if (!p[k].includes(w.replace(/^Bash\(/, 'PowerShell('))) miss.push(`${k} has no PowerShell twin of ${w}`);
      return !miss.length || `settings.json lacks ${miss.join(', ')}`;
    });
    record('compact saves a never-committed bookmark, skipping earlier compaction summaries, and the compact start prints it', () => {
      const tr = path.join(tmp, 'compact.jsonl'), line = (type, content, x = {}) => JSON.stringify({ type, message: { role: type, content }, ...x });
      fs.writeFileSync(tr, [line('user', 'paint the bins blue'), line('user', [{ type: 'tool_result', content: 'noise' }]),
        line('user', 'This session is being continued', { isCompactSummary: true }),
        line('user', 'side ask', { isSidechain: true }), line('assistant', [{ type: 'text', text: 'Bins are blue now.' }])].join('\n') + '\n');
      const h = (m, o) => run('node', [path.join(repo, '.claude', 'house.mjs'), m], repo, { env, input: JSON.stringify({ cwd: repo, ...o }) });
      const c = h('compact', { session_id: 'prove-1', transcript_path: tr, trigger: 'manual' });
      const s = h('start', { session_id: 'prove-1', source: 'compact' }).out, other = h('start', { session_id: 'prove-2', source: 'compact' }).out;
      const clean = !run('git', ['status', '--porcelain'], repo, { env }).out.includes('compact');
      const ok = c.code === 0 && /^House kit, for this summary/.test(c.out) && c.out.includes(`${N.owner}'s exact words`) && s.includes('- paint the bins blue') &&
        s.includes('Bins are blue now.') && s.includes(`## ${N.owner}'s last prompts`) && !s.includes('side ask') && !s.includes('noise') && !s.includes('being continued') &&
        other.includes('No bookmark') && clean;
      fs.rmSync(path.join(repo, '.claude', 'compact'), { recursive: true, force: true });
      return ok || `compact exit ${c.code}: ${c.out} start: ${s} other: ${other} untracked clean: ${clean}`;
    });
    // Last, since a push that passes becomes every later case's base.
    push('a 40,000-byte doc in docs/ pushes fine', () => W('docs/big-topic.md', 'Read when: never; self test.\n' + pad('Filler line about demo shelves', 40000)), true);
    push('B7 a private name in a private repo passes', () => W('src/about.js', '// Acme Widgets\n'), true);
    record('B5 a line that only names the tag placeholder is not protected', () => {
      W('docs/tag-demo.md', `Read when: never.\n\nA raise counts only with a \`[${N.tag} date]\` tag.\n`);
      const a = sh('git add -A && git commit -q -m x && git push -q');
      W('docs/tag-demo.md', 'Read when: never.\n');
      const b = sh('git add -A && git commit -q -m x && git push -q');
      return (a.ok && b.ok) || `first exit ${a.code}, second exit ${b.code}: ${b.out + b.err}`;
    });
    record('a leftover Budget: line never blocks; check calls it no longer used', () => {
      W('CLAUDE.md', R('CLAUDE.md').replace('- Named:', '- Budget: start 10 · doc 10 [confirmed 2026-10-13]\n- Named:'));
      const c = run('node', ['.claude/house.mjs', 'check'], repo, { env }), p = sh('git add -A && git commit -q -m x && git push -q');
      return (c.code === 0 && c.out.includes('no longer used') && p.ok) || `check exit ${c.code}: ${c.out} push: ${p.out + p.err}`;
    });
    const code = n => Array.from({ length: n }, (_, i) => `export const a${i} = ${i};`).join('\n') + '\n';
    push('B8 a code file crossing 600 lines refuses', () => W('src/big.js', code(601)), false, 'house: B8 line limit: src/big.js: 601 lines, over 600');
    push('B8 600 lines, and a raised file under its raise, pass', () => {
      W('src/big.js', code(600)); W('src/raised.js', code(700));
      W('CLAUDE.md', R('CLAUDE.md').replace('- Named:', `- Owner raised: src/raised.js to 750 [${N.tag} 2026-11-02]\n- Named:`));
    }, true, null, 'Card: the raise (owner: "raise raised.js to 750")');
    push('B8 a raise with no owner tag raises nothing', () => {
      W('src/unsigned.js', code(700)); W('CLAUDE.md', R('CLAUDE.md').replace('- Named:', '- Owner raised: src/unsigned.js to 750\n- Named:'));
    }, false, 'house: B8 line limit: src/unsigned.js: 700 lines, over 600');
    record('every exemption prints, in the digest and at the push, with the record of who last changed the checker', () => {
      W('CLAUDE.md', R('CLAUDE.md').replace('- Named: none', '- Skip: engines/\n- Named: none'));
      const d = run('node', [path.join(repo, '.claude', 'house.mjs'), 'start'], repo, { env, input: JSON.stringify({ source: 'resume', cwd: repo }) }).out;
      const p = sh(`git add -A && git commit -q -m ${JSON.stringify('x (owner: "keep the raise as it is")')} && git push -q`), t = p.out + p.err;
      const want = [`${PG}: exempt: Skip engines/ · raised src/raised.js to 750`, `${PG}: house v`, 'last changed'];
      return (d.includes('Exempt: Skip engines/ · raised src/raised.js to 750') && p.ok && want.every(w => t.includes(w))) || `digest: ${d} push, exit ${p.code}: ${t}`;
    });
    record('B8 a file already over may shrink; growing it refuses', () => {
      W('src/old.js', code(700)); sh('git add -A && git commit -q -m old');
      const o = run('git', ['-c', 'core.hooksPath=no-hooks', 'push', '-q'], repo, { env });
      W('src/old.js', code(701)); const before = tip(), grow = sh('git add -A && git commit -q -m x && git push -q'), refused = !grow.ok && tip() === before;
      g('reset', '-q', '--hard', 'origin/main'); W('src/old.js', code(650)); const shrink = sh('git add -A && git commit -q -m x && git push -q');
      return (o.ok && refused && (grow.out + grow.err).includes('701 lines, over 600 (was 700)') && shrink.ok) || `overrule ${o.ok}, grow: ${grow.out + grow.err} shrink: ${shrink.out + shrink.err}`;
    });
    record('B8 a type or folder raised in the owner\'s words lifts it only; "to <n>" caps it; no tag raises nothing', () => {
      const py = n => Array.from({ length: n }, (_, i) => `x${i} = ${i}`).join('\n') + '\n', card0 = R('CLAUDE.md');
      const check = raise => {
        W('tools/feed.py', py(900)); W('src/other.js', code(700)); W('CLAUDE.md', card0.replace('- Named:', `- Owner raised: ${raise}\n- Named:`));
        g('add', '-A'); const c = run('node', [path.join(repo, '.claude', 'house.mjs'), 'check'], repo, { env }); g('reset', '-q', '--hard', 'HEAD');
        return c.out + c.err;
      };
      const open = check(`*.py [${N.tag} 2026-11-08]`), capped = check(`\`*.py\` to 800 [${N.tag} 2026-11-08]`), bare = check('*.py');
      const folder = check(`\`tools/\` [${N.tag} 2026-11-11]`);
      const ok = !open.includes('tools/feed.py') && open.includes('src/other.js: 700 lines') &&
        !folder.includes('tools/feed.py') && folder.includes('src/other.js: 700 lines') &&
        capped.includes('tools/feed.py: 900 lines, over 800') && bare.includes('tools/feed.py: 900 lines, over 600');
      return ok || `open: ${open} | capped: ${capped} | bare: ${bare}`;
    });
    record('B8 a tagged card rule saying "no 600-line limit" lifts its folders as written; untagged it lifts nothing', () => {
      const py = n => Array.from({ length: n }, (_, i) => `x${i} = ${i}`).join('\n') + '\n', card0 = R('CLAUDE.md');
      const check = rule => {
        W('lab/core.py', py(765)); W('src/other.js', code(700)); W('CLAUDE.md', card0.replace('- Named:', `- ${rule}\n- Named:`));
        g('add', '-A'); const c = run('node', [path.join(repo, '.claude', 'house.mjs'), 'check'], repo, { env }); g('reset', '-q', '--hard', 'HEAD');
        return c.out + c.err;
      };
      const rule = 'Code files in `lab/` and `tools/` have no 600-line limit (owner raised).';
      const confirmed = check(`${rule} [confirmed 2026-11-01]`), owner = check(`${rule} [${N.tag} 2026-11-01]`), bare = check(rule);
      const ok = !confirmed.includes('lab/core.py') && confirmed.includes('src/other.js: 700 lines') && !owner.includes('lab/core.py') &&
        bare.includes('lab/core.py: 765 lines, over 600');
      return ok || `confirmed: ${confirmed} | ${N.tag}: ${owner} | untagged: ${bare}`;
    });
    // Checks judge the pushed commit. Passing pushes here go to a new branch, so main, the base of every later case, stays put.
    const baseChecks = /^- Checks: (.*)$/m.exec(CARD)[1], setChecks = line => W('CLAUDE.md', R('CLAUDE.md').replace(`- Checks: ${baseChecks}`, line == null ? '' : `- Checks: ${line}`));
    const pushTo = (ref, from = 'HEAD') => { const before = tip(), r = sh(`git push -q origin ${from}:refs/heads/${ref}`); return { ...r, text: r.out + r.err, mainMoved: tip() !== before }; };
    const oneTree = () => g('worktree', 'list').out.trim().split('\n').length === 1;
    const noWay = `node -e "process.exit(0)"`;
    record('a commit made while Checks run refuses the push: nothing leaves that was not judged', () => {
      const late = `git -C "${repo.replace(/\\/g, '/')}" -c core.hooksPath=no-hooks commit -q --allow-empty -m late`;
      setChecks(`${baseChecks} && ${late}`); commit('x');
      const was = g('rev-parse', '--short=7', 'HEAD').out.trim(), bad = [];
      for (const from of ['main', 'HEAD']) {
        const r = pushTo(`moved-${from}`, from), there = run('git', ['--git-dir', remote, 'rev-parse', '--verify', '-q', `moved-${from}`], tmp, { env }).ok;
        if (r.ok || there || !r.text.includes('moved while this push was checked') || !r.text.includes('push refused')) bad.push(`${from}: exit ${r.code}, on the remote ${there}: ${r.text}`);
        if (from === 'main' && !r.text.includes(was)) bad.push(`does not name ${was}: ${r.text}`);
      }
      return (!bad.length && oneTree()) || bad.join(' | ');
    });
    record('Checks: a failure committed, then gone from the working tree, refuses; the pushed tree leaves nothing behind', () => {
      W('FAIL', 'a failing test\n'); commit('x'); fs.rmSync(path.join(repo, 'FAIL'));
      const before = tip(), r = sh('git push -q'), t = r.out + r.err;
      return (!r.ok && tip() === before && t.includes('Checks failed') && oneTree()) || `exit ${r.code}, one tree ${oneTree()}: ${t}`;
    });
    record('Checks: an uncommitted failure in the working tree does not refuse a clean pushed commit', () => {
      W('wip.md', R('wip.md').replace('Body line.', 'Body line, for a2.')); commit('x'); W('FAIL', 'not committed\n');
      const r = pushTo('case-a2');
      return r.ok || `exit ${r.code}: ${r.text}`;
    });
    record('Checks: run in a tree of the pushed commit, with git reading that commit, when a later one is checked out', () => {
      setChecks(`${baseChecks} && node -e "process.exitCode = +!String(require('child_process').execSync('git log -1 --oneline')).includes('pushed-one')"`);
      commit('pushed-one'); W('wip.md', R('wip.md').replace('Body line.', 'Body line, later.')); commit('later');
      const r = pushTo('case-a3', 'HEAD~1');
      return (r.ok && oneTree()) || `exit ${r.code}, one tree ${oneTree()}: ${r.text}`;
    });
    record('Checks: a repo beside the checkout can still be read', () => {
      fs.writeFileSync(path.join(tmp, 'sibling.txt'), 'x\n');
      setChecks(`${baseChecks} && node -e "process.exitCode = +!require('fs').existsSync('../sibling.txt')"`); commit('x');
      const r = pushTo('case-sib');
      return r.ok || `exit ${r.code}: ${r.text}`;
    });
    record('Checks: adding to the base line passes, and the addition runs at that push', () => {
      setChecks(`${baseChecks} && node -e "process.exitCode = +require('fs').existsSync('FAIL2')"`);
      W('FAIL2', 'a failing new test\n'); commit('x');
      const a = pushTo('case-w1'); fs.rmSync(path.join(repo, 'FAIL2')); commit('y');
      const b = pushTo('case-w1');
      return (!a.ok && a.text.includes('Checks failed') && b.ok) || `first exit ${a.code}: ${a.text} second exit ${b.code}: ${b.text}`;
    });
    record('Checks: a changed tag is not a changed line', () => { setChecks(`${baseChecks} [proposed 2026-11-08]`); commit('x'); const r = pushTo('case-tag'); return r.ok || `exit ${r.code}: ${r.text}`; });
    record('Checks: a new branch can\'t narrow them either', () => {
      setChecks(noWay); W('FAIL', 'a failing test\n'); commit('x');
      const r = pushTo('case-new');
      return (!r.ok && r.text.includes('Checks failed') && r.text.includes('house: B9')) || `exit ${r.code}: ${r.text}`;
    });
    push('B9 an "addition" that ends in || refuses', () => setChecks(`${baseChecks} && ${noWay} || ${noWay}`), false, 'house: B9');
    // These move main on a push-guard without the fix, so they come after every case that needs main's Checks whole.
    push('Checks: the base card\'s line runs, not the narrower one the push brings', () => { setChecks(noWay); W('FAIL', 'a failing test\n'); }, false, 'Checks failed');
    push('B9 narrowing Checks with every test green still refuses, or the next push would run the narrow line', () => setChecks(noWay), false, 'house: B9');
    push('B9 removing the Checks line refuses', () => setChecks(null), false, 'house: B9');
    // Last of all: the overrule push leaves a B3 stray in the base.
    record('a refused push states the overrule rule and never prints the command', () => {
      W('notes.md', 'A stray note.\n');
      const r = sh('git add -A && git commit -q -m x && git push -q'), t = r.out + r.err;
      return (!r.ok && t.includes(OVR) && !/hooksPath|no-hooks/.test(t)) || `exit ${r.code}: ${t}`;
    });
    record('only the overrule path gets a refused push past the push-guard', () => {
      W('notes.md', 'A stray note.\n');
      const before = tip(), r = sh('git add -A && git commit -q -m x && git push -q'), refused = !r.ok && tip() === before;
      const o = run('git', ['-c', 'core.hooksPath=no-hooks', 'push', '-q'], repo, { env });
      return (refused && (r.out + r.err).includes(OVR) && o.ok && tip() !== before) || `refused ${refused}: ${r.out + r.err} overrule: ${o.err}`;
    });
  } catch (e) { results.push(false); console.log(`FAIL  setup: ${e.message}`); }
  const pass = results.filter(Boolean).length, ok = pass === results.length;
  console.log(`prove: ${pass}/${results.length} PASS in ${((Date.now() - t0) / 1000).toFixed(1)} s.${ok ? '' : ` Kept ${tmp} for a look.`}`);
  if (ok) try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }); } catch {}
  process.exitCode = ok ? 0 : 1;
}

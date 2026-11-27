// .claude/names.mjs: your names for the kit's pieces, read from .claude/names.json in the repo.
// File names, modes and skill folders stay plain and fixed, so a kit update never fights your names; every heading,
// tag, message and digest line the kit prints uses the names here. No names.json: the plain defaults below.
// The kit never writes names.json: the fleet tool copies your copy into a repo at birth, and sync leaves it alone.
import fs from 'node:fs';
import path from 'node:path';

// This machine's own zone, so the clock is the owner's local time; UTC if the system can't name one.
function localZone() {
  try {
    const z = Intl.DateTimeFormat().resolvedOptions().timeZone;
    new Intl.DateTimeFormat('en-US', { timeZone: z });
    return z || 'UTC';
  } catch { return 'UTC'; }
}

export const DEFAULTS = {
  owner: 'Owner',            // who directs the repo: "Needs Owner", "Reply temper for Owner"
  tag: 'owner',              // the tag on rules in the owner's own quoted words: [owner 2026-01-31]
  timezone: localZone(),     // the clock the digest, the prompt line and night mode read (an IANA zone): this machine's
  city: '',                  // the label printed with the time; empty: the zone's last part (America/New_York -> New York)
  nightFrom: 23, nightTo: 5, // night mode hours on that clock
  pieces: {
    fleet: 'fleet',              // the fleet tool: one status screen for every repo, the kit's rollout
    kit: 'kit',                  // the shared rules and checks every repo carries
    pushGuard: 'push-guard',     // the pre-push check
    docKeeper: 'doc-keeper',     // files the docs' growth into one home per kind of note
    staleCheck: 'stale-check',   // at commit: doc lines a code change just made false
    docAgree: 'doc-agree',       // at commit: docs that still say the value another doc just changed
    hooks: 'hooks',              // the user-level hooks that run outside any repo
    night: 'night mode',         // unattended work while the owner sleeps
    liveCheck: 'Live check',     // the board section for work waiting on the owner's own real-world check
  },
};

const cache = new Map();
// The repo's names, merged over the defaults. HOUSE_NAMES names another file (the self test uses it).
export function names(root = process.cwd(), file = process.env.HOUSE_NAMES || path.join(root, '.claude', 'names.json')) {
  if (cache.has(file)) return cache.get(file);
  let got = {};
  try { got = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')) || {}; } catch {}
  const n = { ...DEFAULTS, ...got, pieces: { ...DEFAULTS.pieces, ...(got.pieces || {}) } };
  for (const k of ['owner', 'tag', 'timezone', 'city']) n[k] = String(n[k] ?? DEFAULTS[k]).trim() || DEFAULTS[k];
  n.tag = n.tag.toLowerCase();
  try { new Intl.DateTimeFormat('en-US', { timeZone: n.timezone }); } catch { n.timezone = DEFAULTS.timezone; }
  n.city ||= n.timezone.split('/').pop().replace(/_/g, ' ');
  n.needs = `Needs ${n.owner}`;
  n.cap = s => s.charAt(0).toUpperCase() + s.slice(1); // "the Cooler" -> "The Cooler" at a sentence start
  cache.set(file, n);
  return n;
}
export const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// The owner's name and tag as a regex alternation, with the word "owner" always in it, for the patterns that spot
// the owner's words in prose.
export const ownerAlt = n => [...new Set([n.owner, n.tag, 'owner'].map(s => s.toLowerCase()))].map(esc).join('|');

// The time on the owner's clock.
export function clock(n, d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: n.timezone, weekday: 'short',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(d).map(x => [x.type, x.value]));
  return { day: p.weekday, date: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour}:${p.minute}`, hour: +p.hour };
}
export const isNight = (n, hour) => (n.nightFrom > n.nightTo ? hour >= n.nightFrom || hour < n.nightTo : hour >= n.nightFrom && hour < n.nightTo);

// The digest's line naming every piece whose name differs from the plain one, so a session knows "the Borg" means
// the doc-keeper skill. Empty when every name is plain.
export function nameLine(n) {
  const own = Object.entries(n.pieces).filter(([k, v]) => v !== DEFAULTS.pieces[k]).map(([k, v]) => `${v} = ${DEFAULTS.pieces[k]}`);
  return own.length ? `Names: ${own.join(' · ')}.` : '';
}

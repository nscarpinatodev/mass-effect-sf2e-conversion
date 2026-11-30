// Records, on every NPC, creature, vehicle and ship stat block in src/packs, each embedded item the
// module has ever shipped on it:
//   flags.mass-effect-sf2e-conversion.itemHistory = { itemId: { names: [...], since: 'ISO date' | null } }
// names: every name the item has had; since: when it was first committed on that stat block, or
// null if it is not committed yet (new in the work being released).
// Run: node scripts/generate-npc-item-history.mjs   (reads this repository's git history)
//
// Why: when a world loads, scripts/shield-system.js makes each NPC that came from this compendium
// match its current entry. An item on the world copy whose ID and name the module once shipped is the
// module's (replaced, or deleted if the module has since dropped it); anything else was added or
// renamed by the GM and is kept. An item the entry has and the world copy lacks is added only if the
// module first had it after the world copy was created; otherwise the GM deleted it, and it stays
// deleted. The first commit is used rather than the first release because it errs that way: an item
// committed before the copy was made but released after it is left out rather than brought back.
// Run this again before a release whenever an NPC gains, loses or renames an item. If it is stale,
// a dropped item is kept and a new one counts as uncommitted (added).
import { execFileSync } from 'child_process';
import { readFileSync, writeFileSync, readdirSync } from 'fs';
import { join } from 'path';

const MOD = 'mass-effect-sf2e-conversion';
const DIRS = ['src/packs/me-npcs', 'src/packs/me-creatures', 'src/packs/me-vehicles', 'src/packs/me-ships'];
const git = (args, input) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 30, input });
const treeBlobs = (rev) => git(['ls-tree', '-r', rev, '--', ...DIRS]).trim().split('\n')
  .map((line) => line.match(/^\d+ blob ([0-9a-f]+)\t(.+\.json)$/)?.[1]).filter(Boolean);

// every commit that touched the stat blocks, oldest first, with what each one held
const commits = git(['log', '--reverse', '--format=%H %cI', '--', ...DIRS]).trim().split('\n').filter(Boolean)
  .map((l) => { const [hash, date] = l.split(' '); return { hash, date, list: treeBlobs(hash) }; });
const blobs = new Set(commits.flatMap((c) => c.list));

// parse each blob once: blob → { actorId, items: [[id, name]] }
const parsed = new Map();
const out = Buffer.from(git(['cat-file', '--batch'], [...blobs].join('\n') + '\n'), 'utf8');
for (let at = 0; at < out.length;) {
  const nl = out.indexOf(10, at);
  const [sha, type, size] = out.subarray(at, nl).toString('utf8').split(' ');
  const body = out.subarray(nl + 1, nl + 1 + Number(size)).toString('utf8');
  at = nl + 1 + Number(size) + 1;
  if (type !== 'blob') continue;
  try {
    const actor = JSON.parse(body);
    if (actor._id && Array.isArray(actor.items)) parsed.set(sha, { actorId: actor._id, items: actor.items.map((i) => [i._id, i.name]) });
  } catch { /* not a stat block */ }
}

// actor id → item id → { names, since }
const history = new Map();
const entry = (actorId, itemId) => {
  if (!history.has(actorId)) history.set(actorId, new Map());
  const items = history.get(actorId);
  if (!items.has(itemId)) items.set(itemId, { names: new Set(), since: null });
  return items.get(itemId);
};
for (const { date, list } of commits) {           // oldest first: the first commit to have an item sets its date
  for (const sha of list) {
    const p = parsed.get(sha);
    if (!p) continue;
    for (const [id, name] of p.items) {
      if (!id) continue;
      const e = entry(p.actorId, id);
      if (name) e.names.add(name);
      if (!e.since) e.since = new Date(date).toISOString();
    }
  }
}

// write it onto the current stat blocks (current items included, so the record is complete)
const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : e.name.endsWith('.json') ? [join(d, e.name)] : []));
let written = 0, dropped = 0, uncommitted = 0;
for (const file of DIRS.flatMap(walk)) {
  const raw = readFileSync(file, 'utf8');
  const actor = JSON.parse(raw);
  if (!actor._id || !Array.isArray(actor.items)) continue;
  for (const item of actor.items) if (item._id && item.name) entry(actor._id, item._id).names.add(item.name);
  const items = history.get(actor._id) ?? new Map();
  const current = new Set(actor.items.map((i) => i._id));
  dropped += [...items.keys()].filter((id) => !current.has(id)).length;
  uncommitted += [...items.values()].filter((e) => !e.since).length;
  const itemHistory = Object.fromEntries([...items].sort(([a], [b]) => a.localeCompare(b))
    .map(([id, e]) => [id, { names: [...e.names].sort(), since: e.since }]));
  actor.flags ??= {};
  actor.flags[MOD] = { ...(actor.flags[MOD] ?? {}), itemHistory };
  const crlf = raw.includes('\r\n');
  const indent = (raw.replace(/\r/g, '').match(/^([ \t]+)"/m) ?? [, '  '])[1];
  let text = JSON.stringify(actor, null, indent) + (/\n$/.test(raw) ? '\n' : '');
  if (crlf) text = text.replace(/\r?\n/g, '\r\n');
  if (text !== raw) { writeFileSync(file, text); written++; }
}
console.log(`${commits.length} commits read (${parsed.size} stat block versions); ${written} file(s) updated; `
  + `${dropped} dropped item(s) on record; ${uncommitted} item(s) not committed yet.`);

// The owner's progress through the library (wave 2): which items are covered,
// their priority (1, 2, 3), and which were opened when and how often (for
// "Continue", Recent, Most visited and the "visited" mark on ideas). Pure: no
// DOM, no IndexedDB, so it runs under `node --test`. The records live in two
// owner stores (db.js), kept apart because one is set by hand and one by the app:
//   marks  { id: "<kind>:<itemId>", kind, itemId, covered, coveredAt?, priority (0-3), prioritizedAt?, createdAt, editedAt }
//   visits { id: "<kind>:<itemId>", kind, itemId, visitedAt (first open), lastOpenedAt, openCount, createdAt, editedAt }
// Both back up and sync like notes (merge.js); visits merge field by field
// (combineVisits), so opening a page on one phone never undoes anything.
// Scroll positions stay on the device (localStorage, below).
import { hrefFor } from "./router.js";
import { mineHref } from "./notes.js";
import { combineDays } from "./today.js";
import { combineSongs } from "./music.js";

export const MARK_KINDS = ["area", "theme", "idea"];
export const VISIT_KINDS = ["area", "theme", "idea", "discussion", "myIdea"];
export const PRIORITIES = [1, 2, 3];
// Opens of the same item closer together than this count once (going back
// and forth between a theme and its ideas is one visit, not ten).
export const OPEN_GAP_MS = 30 * 60 * 1000;

export const markId = (kind, itemId) => `${kind}:${itemId}`;

const ms = (v) => { const t = Date.parse(v ?? ""); return Number.isNaN(t) ? 0 : t; };
const prio = (p) => (PRIORITIES.includes(p) ? p : 0);

// The item a route stands for ({ kind, id }), or null for a list or a tab's top.
export function routeItem(route) {
  if (!route || route.id == null) return null;
  if (route.tab === "mine") return route.level === "idea" ? { kind: "myIdea", id: route.id } : null;
  return VISIT_KINDS.includes(route.level) ? { kind: route.level, id: route.id } : null;
}

// A mark after a change ({ covered } and/or { priority }); prev may be null.
export function markRecord(prev, kind, itemId, change, now = new Date()) {
  const at = now.toISOString();
  const r = { id: markId(kind, itemId), kind, itemId, covered: !!prev?.covered, priority: prio(prev?.priority), createdAt: prev?.createdAt ?? at };
  if (prev?.coveredAt) r.coveredAt = prev.coveredAt;
  if (prev?.prioritizedAt) r.prioritizedAt = prev.prioritizedAt;
  if ("covered" in change) {
    r.covered = !!change.covered;
    if (r.covered) r.coveredAt = at; else delete r.coveredAt;
  }
  if ("priority" in change) {
    const p = prio(change.priority);
    if (p !== r.priority) { if (p) r.prioritizedAt = at; else delete r.prioritizedAt; }
    r.priority = p;
  }
  return r;
}

// A visit after one more open at `now`. The count goes up only when the last
// open was at least OPEN_GAP_MS ago.
export function visitRecord(prev, kind, itemId, now = new Date()) {
  const at = now.toISOString();
  const fresh = !prev || now.getTime() - ms(prev.lastOpenedAt) >= OPEN_GAP_MS;
  return {
    id: markId(kind, itemId), kind, itemId,
    visitedAt: prev?.visitedAt ?? at,
    lastOpenedAt: at,
    openCount: (Number.isFinite(prev?.openCount) ? prev.openCount : 0) + (fresh ? 1 : 0),
    createdAt: prev?.createdAt ?? at,
  };
}

// The sync merge for visits (merge.js resolvers): the first open is the
// earlier, the last open and the count the larger of the two sides. Max, not
// sum, so merging the same copy again changes nothing. Returns `a` itself
// when it already holds everything.
export function combineVisits(a, b) {
  const first = [a.visitedAt, b.visitedAt].filter(ms).sort((x, y) => ms(x) - ms(y))[0] ?? a.visitedAt;
  const last = ms(b.lastOpenedAt) > ms(a.lastOpenedAt) ? b.lastOpenedAt : a.lastOpenedAt;
  const edited = ms(b.editedAt) > ms(a.editedAt) ? b.editedAt : a.editedAt;
  const count = Math.max(Number(a.openCount) || 0, Number(b.openCount) || 0);
  const out = { ...a, visitedAt: first, lastOpenedAt: last, openCount: count, editedAt: edited };
  return JSON.stringify(out) === JSON.stringify(a) ? a : out;
}
// days: today.js combineDays (the newer pick wins, the ideas shown add up).
// songs: music.js combineSongs (the newer edit wins, plays never go down).
export const RESOLVERS = { visits: combineVisits, days: combineDays, songs: combineSongs };

// What one item is, for a row or a card: { kind, id, title, href, context,
// retired } or null when it is not in the library (or not on this device).
// mine: the owner's content (for own ideas), may be null.
export function resolveItem(ix, mine, kind, id) {
  if (kind === "myIdea") {
    const m = mine?.idea?.(id);
    return m ? { kind, id, title: m.text, href: mineHref(id), context: "Your idea", retired: false } : null;
  }
  if (!ix) return null;
  if (kind === "area") { const a = ix.area(id); return a ? { kind, id, title: a.name, href: hrefFor("area", id), context: "Area", retired: false } : null; }
  if (kind === "theme") {
    const t = ix.theme(id);
    return t ? { kind, id, title: t.name, href: hrefFor("theme", id), context: ix.area(t.areaId)?.name ?? "Theme", retired: false } : null;
  }
  if (kind === "idea") {
    const i = ix.idea(id);
    if (!i) return null;
    const { theme, area } = ix.parentsOf(id);
    return { kind, id, title: i.claim, href: hrefFor("idea", id), context: [area?.name, theme?.name].filter(Boolean).join(" › ") || "Idea", retired: i.status === "retired" };
  }
  if (kind === "discussion") { const d = ix.discussion(id); return d ? { kind, id, title: d.title, href: hrefFor("discussion", id), context: "Claude's discussion", retired: false } : null; }
  return null;
}

// The most recently opened items, newest first, that still resolve.
// exclude: mark ids to leave out (the Continue item).
export function recentOf(visits, resolve, { max = 5, exclude = [] } = {}) {
  const out = [];
  for (const v of [...(visits || [])].sort((a, b) => ms(b.lastOpenedAt) - ms(a.lastOpenedAt))) {
    if (out.length >= max) break;
    if (exclude.includes(v.id)) continue;
    const item = resolve(v.kind, v.itemId);
    if (item) out.push({ ...item, visit: v });
  }
  return out;
}

// The items opened most often (at least `min` times), most first; a tie goes
// to the one opened last.
export function mostVisited(visits, resolve, { max = 5, min = 2 } = {}) {
  const out = [];
  const list = (visits || []).filter((v) => (Number(v.openCount) || 0) >= min)
    .sort((a, b) => b.openCount - a.openCount || ms(b.lastOpenedAt) - ms(a.lastOpenedAt));
  for (const v of list) {
    if (out.length >= max) break;
    const item = resolve(v.kind, v.itemId);
    if (item) out.push({ ...item, visit: v });
  }
  return out;
}

// Items sorted priority first (1, 2, 3, then none), otherwise in their own
// order. priorityOf(item) -> 0-3.
export function prioritySort(items, priorityOf) {
  const rank = (x) => prio(priorityOf(x)) || 4;
  return items.map((x, i) => [x, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([x]) => x);
}

// The queue in Mine: every mark with a priority, grouped P1, P2, P3; in each
// group what is not covered yet first (oldest priority first, like a queue),
// then what is covered (last covered first). An item no longer in the library
// stays, as { missing: true }, so it can be removed. Empty groups are left out.
export function queueGroups(marks, resolve) {
  const groups = PRIORITIES.map((p) => ({ priority: p, items: [] }));
  for (const m of marks || []) {
    const p = prio(m.priority);
    if (!p || !MARK_KINDS.includes(m.kind)) continue;
    const item = resolve(m.kind, m.itemId);
    groups[p - 1].items.push({ mark: m, item, missing: !item });
  }
  for (const g of groups) {
    const open = g.items.filter((x) => !x.mark.covered).sort((a, b) => ms(a.mark.prioritizedAt || a.mark.editedAt) - ms(b.mark.prioritizedAt || b.mark.editedAt));
    const done = g.items.filter((x) => x.mark.covered).sort((a, b) => ms(b.mark.coveredAt) - ms(a.mark.coveredAt));
    g.items = [...open, ...done];
  }
  return groups.filter((g) => g.items.length);
}

// ---------- scroll positions (this device only) ----------
// { "<kind>:<id>": y } in localStorage, newest last, capped; every read and
// write in a try, so blocked storage just means "start at the top".
export const SCROLL_KEY = "tane.scroll";
export const MAX_SCROLLS = 60;

export function readScrolls(getStorage) {
  try {
    const o = JSON.parse(getStorage()?.getItem(SCROLL_KEY) ?? "{}");
    return o && typeof o === "object" && !Array.isArray(o) ? o : {};
  } catch { return {}; }
}

export function saveScroll(getStorage, key, y) {
  if (!key) return false;
  const all = readScrolls(getStorage);
  delete all[key];
  if (y > 0) all[key] = Math.round(y);
  const keys = Object.keys(all);
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX_SCROLLS))) delete all[k];
  try { getStorage()?.setItem(SCROLL_KEY, JSON.stringify(all)); return true; } catch { return false; }
}

export const scrollOf = (getStorage, key) => { const y = readScrolls(getStorage)[key]; return Number.isFinite(y) ? y : 0; };

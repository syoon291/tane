// Today (wave 3): the day's idea and its rotation. Pure functions (no DOM, no
// IndexedDB), unit-tested under `node --test`.
//
// The day's idea is picked once per local day and kept in the owner's `days`
// store, so it stays the same all day and on every synced device:
//   days { id: "YYYY-MM-DD", ideaId, reason, shown: [idea ids, in order], editedAt }
// `shown` is every idea shown that day ("Another" adds the next one); ideaId
// is the one showing now. Whether the day was answered is not stored: it is
// any note about the idea written that day (answeredOn).
//
// The rotation, in order (pickToday):
//   1. "Go deeper", now and then (every DEEPER_EVERY days): an idea the owner
//      wrote about at least DEEPER_AFTER_DAYS ago, the oldest writing first.
//   2. Priority 1: ideas marked P1, then the ideas of P1 themes, then of P1
//      areas, not covered yet.
//   3. Not touched yet: nothing written about it and not covered, going
//      through the life areas one per day, unopened ideas first.
//   4. "Go deeper" on any other day, when 2 and 3 have nothing left.
//   5. Anything else, the longest unseen first.
// An idea shown in the last RECENT_DAYS days waits (except in step 5), and
// "relatable" (SKIP_FOLDERS) never comes up here, though it stays in Explore.

export const RECENT_DAYS = 14;
export const DEEPER_AFTER_DAYS = 21;
export const DEEPER_EVERY = 4;
export const SKIP_FOLDERS = ["relatable"];
export const REASONS = ["deeper", "priority", "fresh", "any"];

const DAY_MS = 24 * 60 * 60 * 1000;
const pad = (n) => String(n).padStart(2, "0");

// The local day of a date, "YYYY-MM-DD".
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// Whole days since 1970-01-01 for a day key (calendar days, so no DST drift).
export function dayNumber(key) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key));
  return m ? Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY_MS) : 0;
}

// The local day key of an ISO time, or "" for none.
export function dayOf(iso) {
  const t = Date.parse(iso ?? "");
  return Number.isNaN(t) ? "" : dayKey(new Date(t));
}

// A small stable hash (FNV-1a), for picking a quote or question per day.
export function hash(s) {
  let h = 0x811c9dc5;
  for (const c of String(s)) { h ^= c.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h;
}

// The ideas Today can show: active, in a theme that exists, outside "relatable".
export function eligibleIdeas(ix) {
  if (!ix) return [];
  return ix.activeIdeas().filter((i) => {
    const t = ix.theme(i.themeId);
    return t && !SKIP_FOLDERS.includes(String(t.folder || "").toLowerCase());
  });
}

// What the owner wrote about an idea (notes and own ideas, its videos and
// quotes included): { count, latest (ISO or "") }.
export function writingOf(mine, ideaId) {
  const r = mine?.about?.("idea", ideaId) ?? { notes: [], ideas: [] };
  const all = [...r.notes, ...r.ideas];
  const latest = all.map((x) => x.createdAt || "").sort().at(-1) || "";
  return { count: all.length, latest };
}

// Notes about the idea written on that day (the day's answer), newest first.
export function answeredOn(mine, ideaId, key) {
  const notes = mine?.about?.("idea", ideaId)?.notes ?? [];
  return notes.filter((n) => dayOf(n.createdAt) === key).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

// idea id -> the latest day it was shown before `key` (today left out).
export function lastShown(days, key) {
  const out = new Map();
  for (const d of days || []) {
    if (!d || typeof d.id !== "string" || d.id >= key) continue;
    for (const id of [...(Array.isArray(d.shown) ? d.shown : []), d.ideaId]) {
      if (typeof id === "string" && !(out.get(id) >= d.id)) out.set(id, d.id);
    }
  }
  return out;
}

const markOf = (mine, kind, id) => mine?.mark?.(kind, id) ?? null;
const prioAt = (m) => Date.parse(m?.prioritizedAt ?? "") || 0;

// The candidate lists for a day, each in the order it is offered.
// mine: the owner's content (mark, visit, about); days: the days records.
export function candidates(ix, mine, days, key) {
  const today = dayNumber(key);
  const seen = lastShown(days, key);
  const recent = (id, n) => seen.has(id) && today - dayNumber(seen.get(id)) < n;
  const ideas = eligibleIdeas(ix);
  const order = new Map(ideas.map((i, n) => [i.id, n]));
  const covered = (i) => !!markOf(mine, "idea", i.id)?.covered;

  // Priority 1: the idea's own mark first, then its theme's, then its area's.
  const prio = [];
  for (const i of ideas) {
    if (covered(i) || recent(i.id, RECENT_DAYS)) continue;
    const t = ix.theme(i.themeId);
    const levels = [markOf(mine, "idea", i.id), markOf(mine, "theme", t.id), markOf(mine, "area", t.areaId)];
    const lvl = levels.findIndex((m) => m?.priority === 1);
    if (lvl >= 0) prio.push({ i, lvl, at: prioAt(levels[lvl]) });
  }
  prio.sort((a, b) => a.lvl - b.lvl || a.at - b.at || order.get(a.i.id) - order.get(b.i.id));

  const writing = new Map(ideas.map((i) => [i.id, writingOf(mine, i.id)]));
  const fresh = ideas.filter((i) => !writing.get(i.id).count && !covered(i) && !recent(i.id, RECENT_DAYS));

  const deeper = ideas
    .filter((i) => { const w = writing.get(i.id); return w.count && w.latest && today - dayNumber(dayOf(w.latest)) >= DEEPER_AFTER_DAYS && !recent(i.id, DEEPER_AFTER_DAYS); })
    .sort((a, b) => writing.get(a.id).latest.localeCompare(writing.get(b.id).latest) || order.get(a.id) - order.get(b.id));

  // Anything: never shown first, then the longest ago, then library order.
  const any = [...ideas].sort((a, b) => (seen.get(a.id) ?? "").localeCompare(seen.get(b.id) ?? "") || order.get(a.id) - order.get(b.id));

  return { priority: prio.map((p) => p.i), fresh, deeper, any, writing };
}

// Untouched ideas, one life area per day: the area turns with the day (and
// with each "Another"), and inside it unopened ideas come first.
function freshPick(ix, mine, fresh, turn) {
  if (!fresh.length) return null;
  const areaIds = [];
  for (const a of ix.areas) if (fresh.some((i) => ix.theme(i.themeId)?.areaId === a.id)) areaIds.push(a.id);
  const areaId = areaIds[((turn % areaIds.length) + areaIds.length) % areaIds.length];
  const inArea = fresh.filter((i) => ix.theme(i.themeId)?.areaId === areaId);
  return inArea.find((i) => !mine?.visit?.("idea", i.id)) ?? inArea[0];
}

// The day's idea: { ideaId, reason } or null when the library has none.
// exclude: ideas already shown today, in order (for "Another"). When
// everything has been shown, it goes round again: the one shown longest ago
// today comes back, never the one showing now.
export function pickToday(ix, mine, days, key, { exclude = [] } = {}) {
  const c = candidates(ix, mine, days, key);
  const skip = new Set(exclude);
  const ok = (list) => list.filter((i) => !skip.has(i.id));
  const n = dayNumber(key);
  const deeper = ok(c.deeper), prio = ok(c.priority), fresh = ok(c.fresh);
  let pick = null, reason = "";
  if (!exclude.length && n % DEEPER_EVERY === 0 && deeper.length) [pick, reason] = [deeper[0], "deeper"];
  else if (prio.length) [pick, reason] = [prio[0], "priority"];
  else if (fresh.length) [pick, reason] = [freshPick(ix, mine, fresh, n + exclude.length), "fresh"];
  else if (deeper.length) [pick, reason] = [deeper[0], "deeper"];
  else {
    const rest = ok(c.any);
    if (rest.length) [pick, reason] = [rest[0], "any"];
    else {
      const last = exclude.at(-1);
      const byId = new Map(c.any.map((i) => [i.id, i]));
      const again = exclude.map((id) => byId.get(id)).find((i) => i && i.id !== last);
      if (again) [pick, reason] = [again, "any"];
    }
  }
  return pick ? { ideaId: pick.id, reason } : null;
}

// The day record after showing `pick` (prev: today's record, or null).
export function dayRecord(prev, key, pick) {
  const shown = [...(Array.isArray(prev?.shown) ? prev.shown : []).filter((id) => id !== pick.ideaId), pick.ideaId];
  return { id: key, ideaId: pick.ideaId, reason: pick.reason, shown };
}

// Is a saved day record still usable (its idea still in the rotation)?
export function dayValid(rec, ix) {
  return !!rec && typeof rec.ideaId === "string" && eligibleIdeas(ix).some((i) => i.id === rec.ideaId);
}

// The merge resolver for days: the newer edit wins, and the ideas shown that
// day add up from both devices, so "Another" on one never brings back an idea
// the other already skipped. A planned day (planAhead) was never shown, so its
// idea is not added to the other side's.
export function combineDays(a, b) {
  const t = (r) => Date.parse(r?.editedAt ?? "") || 0;
  // A day really shown on one device beats a day only planned on another, whatever the clocks say.
  const [win, lose] = !a.planned !== !b.planned ? (a.planned ? [b, a] : [a, b]) : t(b) > t(a) ? [b, a] : [a, b];
  const listOf = (r) => (r.planned ? [] : r.shown || []);
  const shown = [...new Set([...listOf(lose), ...listOf(win)].filter((x) => typeof x === "string" && x !== win.ideaId)), win.ideaId];
  const out = { ...win, shown };
  // Unchanged for this device: hand back its own record, so a sync sees no change.
  return JSON.stringify(out) === JSON.stringify(a) ? a : out;
}

// ---------- planning ahead (the home screen widget) ----------

// How many days, today included, are planned ahead for the widget.
export const PLAN_DAYS = 7;

// The day key n days after `key`.
export function addDays(key, n) {
  const d = new Date((dayNumber(key) + n) * DAY_MS);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

// The days from `key` on, picked ahead, so the widget can show the day's quote
// before tane is opened that day, and Today then shows the same idea.
//   today: a valid saved day stays as it is (it may already have been shown);
//          none yet is picked now and saved as planned.
//   later days: planned again every time, each one counting the days before it
//          as shown, so the plan follows new marks and notes. A day that is not
//          planned (shown on another phone with a fast clock) stays.
// Returns { plan: [day records, in order], changed: [records to save] }; a
// planned record is { id, ideaId, reason, shown: [ideaId], planned: true }.
export function planAhead(ix, mine, days, key, n = PLAN_DAYS) {
  const list = (days || []).filter((d) => d && typeof d.id === "string");
  const plan = [], changed = [];
  for (let k = 0; k < n; k++) {
    const day = addDays(key, k);
    const had = list.find((d) => d.id === day) ?? null;
    let rec = had;
    if (!dayValid(had, ix) || (k > 0 && had.planned)) {
      const pick = pickToday(ix, mine, list.filter((d) => d.id !== day), day);
      if (!pick) break;
      rec = { id: day, ideaId: pick.ideaId, reason: pick.reason, shown: [pick.ideaId], planned: true };
      if (!had || had.ideaId !== rec.ideaId || had.reason !== rec.reason || !had.planned) {
        changed.push(rec);
        const i = list.indexOf(had);
        if (i >= 0) list[i] = rec; else list.push(rec);
      } else rec = had;
    }
    plan.push(rec);
  }
  return { plan, changed };
}

// What the day shows: the quote (with its video), or else Claude's take, and
// the question. Picked from the idea's own lists, the same all day.
export function dayContent(ix, ideaId, key) {
  const i = ix?.idea(ideaId);
  if (!i) return null;
  const h = hash(`${key}:${ideaId}`);
  const videos = ix.videosOf(ideaId).filter(Boolean);
  const quotes = videos.flatMap((v) => v.quotes.map((q) => ({ quote: q, video: v })));
  const take = ix.perspectiveOf(ideaId);
  const q = quotes.length ? quotes[h % quotes.length] : null;
  const prompt = i.prompts.length ? i.prompts[h % i.prompts.length] : null;
  const question = prompt ? { text: prompt.text, promptId: prompt.id } : take?.question ? { text: take.question, promptId: null } : null;
  const { theme, area } = ix.parentsOf(ideaId);
  return { idea: i, theme, area, quote: q?.quote ?? null, video: q?.video ?? videos[0] ?? null, take: q ? null : take, question, videoCount: videos.length };
}

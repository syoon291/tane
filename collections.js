// Collections (wave 4): the owner's own folders. An idea, a video, a quote,
// a note or an own idea can sit in any number of them. Pure functions (no DOM,
// no IndexedDB), so they run under `node --test`.
//
// Two owner stores, so two phones never undo each other's adds:
//   collections      { id: "col-…", name, createdAt, editedAt }
//   collectionItems  { id: "<collectionId>|<type>:<itemId>", collectionId, type, itemId, addedAt, editedAt }
// Each membership is its own record: adding an item on one phone and another
// item on the other both survive the merge, and a removal travels as a
// tombstone like any delete (merge.js). Deleting a collection deletes its
// memberships too. Collections never enter the library.
import { hrefFor } from "./router.js";
import { mineHref } from "./notes.js";

export const COLLECTABLE = ["idea", "video", "quote", "myIdea", "note"];
export const TYPE_WORD = { idea: "Idea", video: "Video", quote: "Quote", myIdea: "Your idea", note: "Note" };
// The map's collection filter value for ideas in no collection at all.
export const NOT_COLLECTED = "none";
export const NAME_MAX = 60;

// A name as it is stored: trimmed, inner spaces collapsed, at most NAME_MAX characters.
export function cleanName(s) {
  return String(s ?? "").replace(/\s+/g, " ").trim().slice(0, NAME_MAX).trim();
}

const rand = () => Math.random().toString(36).slice(2, 8);

// A new collection, or { error } with a message fit to show.
export function newCollection(name, existing = [], now = new Date()) {
  const n = cleanName(name);
  if (!n) return { error: "Give the collection a name." };
  if (nameTaken(n, existing)) return { error: `You already have a collection called “${n}”.` };
  const at = now.toISOString();
  return { record: { id: `col-${now.getTime().toString(36)}-${rand()}`, name: n, createdAt: at } };
}

// Is the name used by another collection (case and spacing aside)? except: an id to leave out (a rename).
export function nameTaken(name, existing = [], except = null) {
  const key = cleanName(name).toLocaleLowerCase();
  return existing.some((c) => c.id !== except && cleanName(c.name).toLocaleLowerCase() === key);
}

export const memberId = (collectionId, type, itemId) => `${collectionId}|${type}:${itemId}`;

export function memberRecord(collectionId, type, itemId, now = new Date()) {
  return { id: memberId(collectionId, type, itemId), collectionId, type, itemId, addedAt: now.toISOString() };
}

// Collections by name (then by id, so the order is stable).
export function sortCollections(list = []) {
  return [...list].sort((a, b) => String(a.name).localeCompare(String(b.name), undefined, { sensitivity: "base" }) || String(a.id).localeCompare(String(b.id)));
}

// The ids of the collections one item is in.
export function collectionsOf(members = [], type, itemId) {
  return members.filter((m) => m.type === type && m.itemId === itemId).map((m) => m.collectionId);
}

// One collection's memberships, oldest added first. A membership of a type this
// app does not know (a hand-edited backup, a newer app's sync) is left out, so
// counts match what the collection page shows.
export function membersOf(members = [], collectionId) {
  return members.filter((m) => m.collectionId === collectionId && COLLECTABLE.includes(m.type)).sort((a, b) => String(a.addedAt).localeCompare(String(b.addedAt)));
}

// The ideas a membership stands for on the map: the idea itself, or the ideas
// a collected video or quote sits behind.
function ideasOfMember(m, ix) {
  if (m.type === "idea") return [m.itemId];
  if (m.type === "video") return ix.ideasOfVideo(m.itemId).map((i) => i.id);
  if (m.type === "quote") { const q = ix.quote(m.itemId); return q ? ix.ideasOfVideo(q.videoId).map((i) => i.id) : []; }
  return [];
}

// The map's collection filter as two tests: one for library ideas, one for
// the owner's own ideas. filter: "" (no filter), a collection id, or
// NOT_COLLECTED. An id that is not a collection (deleted meanwhile) filters nothing.
export function collectionFilter(filter, collections = [], members = [], ix) {
  const all = { idea: () => true, myIdea: () => true, active: false };
  if (!filter || !ix) return all;
  if (filter !== NOT_COLLECTED && !collections.some((c) => c.id === filter)) return all;
  const live = new Set(collections.map((c) => c.id));
  const picked = members.filter((m) => live.has(m.collectionId) && (filter === NOT_COLLECTED || m.collectionId === filter));
  const ideas = new Set(picked.flatMap((m) => ideasOfMember(m, ix)));
  const mine = new Set(picked.filter((m) => m.type === "myIdea").map((m) => m.itemId));
  if (filter === NOT_COLLECTED) return { idea: (id) => !ideas.has(id), myIdea: (id) => !mine.has(id), active: true };
  return { idea: (id) => ideas.has(id), myIdea: (id) => mine.has(id), active: true };
}

// How much of the library sits in a collection: { collected, total } active ideas
// (an idea counts when it, or one of its videos or quotes, is in one).
export function coverage(collections = [], members = [], ix) {
  if (!ix) return { collected: 0, total: 0 };
  const test = collectionFilter(NOT_COLLECTED, collections, members, ix);
  const active = ix.activeIdeas();
  return { collected: active.filter((i) => !test.idea(i.id)).length, total: active.length };
}

// What a membership points at, for a collection's page:
// { type, title, sub, href, missing }. mine: the owner's content (note, idea).
export function resolveMember(m, ix, mine) {
  const gone = { type: m.type, title: "No longer here", sub: m.type === "note" || m.type === "myIdea" ? "It was deleted" : "Not in the library on this device", href: null, missing: true };
  if (m.type === "myIdea") { const r = mine?.idea?.(m.itemId); return r ? { type: m.type, title: r.text, sub: "", href: mineHref(r.id), missing: false, record: r } : gone; }
  if (m.type === "note") { const r = mine?.note?.(m.itemId); return r ? { type: m.type, title: r.text, sub: "", href: null, missing: false, record: r } : gone; }
  if (!ix) return gone;
  if (m.type === "idea") {
    const i = ix.idea(m.itemId);
    if (!i) return gone;
    const { theme } = ix.parentsOf(i.id);
    return { type: m.type, title: i.claim, sub: [theme?.name, i.status === "retired" ? "retired" : ""].filter(Boolean).join(" · "), href: hrefFor("idea", i.id), missing: false };
  }
  if (m.type === "video") {
    const v = ix.video?.(m.itemId);
    const [first] = ix.ideasOfVideo(m.itemId);
    if (!v && !first) return gone;
    return { type: m.type, title: v?.title || (v?.creator ? `A video by ${v.creator}` : "A saved video"), sub: v?.creator ?? "", href: first ? hrefFor("idea", first.id) : null, missing: false };
  }
  if (m.type === "quote") {
    const q = ix.quote(m.itemId);
    if (!q) return gone;
    const [first] = ix.ideasOfVideo(q.videoId);
    const v = ix.video?.(q.videoId);
    return { type: m.type, title: q.text, sub: v?.creator ?? "", href: first ? hrefFor("idea", first.id) : null, missing: false };
  }
  return gone;
}

// A collection's members grouped by type, in COLLECTABLE order: [{ type, items: [{ member, item }] }].
export function groupMembers(list, ix, mine) {
  return COLLECTABLE.map((type) => ({ type, items: list.filter((m) => m.type === type).map((member) => ({ member, item: resolveMember(member, ix, mine) })) })).filter((g) => g.items.length);
}

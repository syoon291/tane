import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseLibrary, buildIndex } from "../library.js";
import { parseHash } from "../router.js";
import { parentOf } from "../nav.js";
import { mineAbout } from "../notes.js";
import { renderMine } from "../mine-view.js";
import { renderExplore } from "../explore-view.js";
import { mapModel } from "../map-model.js";
import { mapFilters } from "../map-view.js";
import { buildBackup, parseBackup } from "../backup.js";
import { buildExport, toMarkdown } from "../export.js";
import { mergeStores } from "../merge.js";
import { KEY_PATHS, DB_VERSION, UPGRADES } from "../db.js";
import { RESOLVERS } from "../progress.js";
import {
  cleanName, newCollection, nameTaken, memberId, memberRecord, sortCollections, collectionsOf, membersOf,
  collectionFilter, coverage, resolveMember, groupMembers, NOT_COLLECTED,
} from "../collections.js";

const ix = buildIndex(parseLibrary(readFileSync(new URL("../demo/library.json", import.meta.url), "utf8")).library);
const NOW = new Date("2026-11-30T10:00:00.000Z");
const col = (id, name) => ({ id, name, createdAt: NOW.toISOString() });
const mem = (c, type, itemId, t = "10:00") => memberRecord(c, type, itemId, new Date(`2026-11-30T${t}:00.000Z`));

const notes = [{ id: "note-1", text: "A made-up note", createdAt: "2026-11-20T09:00:00.000Z", links: [] }];
const ideas = [{ id: "mine-1", text: "A made-up idea of my own", createdAt: "2026-11-20T10:00:00.000Z", links: [{ to: "idea-0a1b05", type: "idea", kind: "builds on" }] }];
const cols = [col("col-b", "Money"), col("col-a", "morning routine")];
const members = [mem("col-a", "idea", "idea-0a1b01"), mem("col-a", "quote", "q-d30a", "10:01"), mem("col-a", "note", "note-1", "10:02"), mem("col-b", "myIdea", "mine-1"), mem("col-b", "video", "1000000004")];
const mineOf = (c = cols, m = members) => ({
  notes, ideas,
  note: (id) => notes.find((n) => n.id === id) ?? null,
  idea: (id) => ideas.find((x) => x.id === id) ?? null,
  about: (t, id) => mineAbout(t, id, notes, ideas, ix),
  collections: sortCollections(c),
  members: m,
  collection: (id) => c.find((x) => x.id === id) ?? null,
  collectionsOf: (type, id) => { const s = new Set(collectionsOf(m, type, id)); return sortCollections(c.filter((x) => s.has(x.id))); },
  membersOf: (id) => membersOf(m, id),
});

test("names are trimmed, collapsed and capped; a taken name is refused whatever its case", () => {
  assert.equal(cleanName("  Morning   routine "), "Morning routine");
  assert.equal(cleanName("x".repeat(80)).length, 60);
  assert.match(newCollection("   ", cols, NOW).error, /name/);
  assert.match(newCollection("MONEY", cols, NOW).error, /already/);
  const ok = newCollection(" To try ", cols, NOW);
  assert.equal(ok.record.name, "To try");
  assert.match(ok.record.id, /^col-/);
  assert.equal(ok.record.createdAt, NOW.toISOString());
  assert.ok(!nameTaken("Money", cols, "col-b"), "a rename to its own name is fine");
});

test("a membership is its own record, keyed by collection and item", () => {
  const r = memberRecord("col-a", "video", "1000000004", NOW);
  assert.deepEqual(r, { id: memberId("col-a", "video", "1000000004"), collectionId: "col-a", type: "video", itemId: "1000000004", addedAt: NOW.toISOString() });
  assert.deepEqual(collectionsOf(members, "idea", "idea-0a1b01"), ["col-a"]);
  assert.deepEqual(membersOf(members, "col-a").map((m) => m.type), ["idea", "quote", "note"]);
  assert.deepEqual(sortCollections(cols).map((c) => c.name), ["Money", "morning routine"]);
});

test("two phones adding different items to one collection both keep theirs; a removal travels", () => {
  const a = mem("col-a", "idea", "idea-0a1b02"), b = mem("col-a", "idea", "idea-0a1b03");
  const merged = mergeStores({ collections: [cols[1]], collectionItems: [a] }, { collections: [cols[1]], collectionItems: [b] }, KEY_PATHS, RESOLVERS);
  assert.equal(merged.collectionItems.length, 2);
  const tomb = { id: `collectionItems:${JSON.stringify(a.id)}`, store: "collectionItems", key: a.id, at: "2026-11-30T11:00:00.000Z" };
  const gone = mergeStores({ collectionItems: [a, b] }, { deleted: [tomb] }, KEY_PATHS, RESOLVERS);
  assert.deepEqual(gone.collectionItems.map((m) => m.id), [b.id]);
});

test("the database gets collections in their own upgrade step, and backups carry them", () => {
  assert.equal(DB_VERSION, 4);
  const made = [];
  UPGRADES[3]({ createObjectStore: (name, o) => made.push([name, o.keyPath]) });
  assert.deepEqual(made, [["collections", "id"], ["collectionItems", "id"]]);
  const r = parseBackup(JSON.stringify(buildBackup({ collections: cols, collectionItems: members })));
  assert.ok(r.ok);
  assert.equal(r.backup.stores.collectionItems.length, members.length);
  const bad = (stores) => parseBackup(JSON.stringify({ app: "tane", schema: 4, stores }));
  assert.match(bad({ collections: [{ id: "c", name: " " }] }).error, /without a name/);
  assert.match(bad({ collectionItems: [{ id: "x", collectionId: "c", type: "idea" }] }).error, /collection or item/);
});

test("the map filter: a collection holds its ideas and the ideas behind its videos and quotes", () => {
  const f = collectionFilter("col-a", cols, members, ix);
  assert.ok(f.active);
  assert.ok(f.idea("idea-0a1b01"));
  // q-d30a is a quote of video 1000000003, which sits behind idea-0a1b02 and idea-0a1b04.
  assert.ok(f.idea("idea-0a1b02") && f.idea("idea-0a1b04"));
  assert.ok(!f.idea("idea-0a1b05"));
  assert.ok(!f.myIdea("mine-1"));
  assert.ok(collectionFilter("col-b", cols, members, ix).myIdea("mine-1"));
  const none = collectionFilter(NOT_COLLECTED, cols, members, ix);
  assert.ok(!none.idea("idea-0a1b01") && none.idea("idea-0a1b05") && !none.myIdea("mine-1"));
  // No filter, or a collection deleted meanwhile, filters nothing.
  for (const v of ["", "col-gone"]) assert.ok(!collectionFilter(v, cols, members, ix).active);
  // A membership left from a deleted collection does not count.
  assert.ok(collectionFilter(NOT_COLLECTED, [cols[0]], members, ix).idea("idea-0a1b02"));
});

test("on the map, a collection shows only its ideas; 'Not in a collection yet' the rest", () => {
  const mine = mineOf();
  const ideasOn = (filter, theme = "theme-1a2b3c") => mapModel("theme", theme, ix, mine, { collection: filter }).nodes.filter((n) => n.kind === "idea").map((n) => n.id);
  const inA = ideasOn("col-a");
  assert.ok(inA.includes("idea-0a1b01") && !inA.includes("idea-0a1b05"));
  assert.deepEqual(ideasOn(NOT_COLLECTED), [], "every idea of this theme is in one");
  // idea-0a1b06 sits behind a collected video; idea-0a1b05 is in none.
  assert.deepEqual(ideasOn(NOT_COLLECTED, "theme-2b3c4d"), ["idea-0a1b05"]);
  const areas = mapModel("areas", null, ix, mine, { collection: "col-b" });
  assert.ok(areas.nodes.some((n) => n.kind === "mine" && n.id === "mine-1"));
  assert.ok(!mapModel("areas", null, ix, mine, { collection: "col-a" }).nodes.some((n) => n.kind === "mine"));
  // Every area left on screen has something in the collection.
  for (const n of mapModel("areas", null, ix, mine, { collection: "col-a" }).nodes.filter((x) => x.kind === "area")) assert.ok(n.count > 0);
});

test("the map's Collection select sits beside Folder, only once there is a collection", () => {
  assert.doesNotMatch(mapFilters(ix, {}, mineOf([], [])), /map-collection/);
  const html = mapFilters(ix, { collection: NOT_COLLECTED }, mineOf());
  assert.match(html, /<select id="map-collection"><option value="">All collections<\/option><option value="col-b">Money<\/option><option value="col-a">morning routine<\/option><option value="none" selected>Not in a collection yet<\/option>/);
  const empty = renderExplore(parseHash("#explore/theme/theme-1a2b3c"), ix, "", mineOf(cols, []), { view: "map", show: "all", folder: "", collection: "col-a" });
  assert.match(empty, /Nothing here matches these filters/);
});

test("how much of the library is in a collection", () => {
  const c = coverage(cols, members, ix);
  assert.equal(c.total, ix.activeIdeas().length);
  assert.ok(c.collected >= 4 && c.collected < c.total);
  assert.deepEqual(coverage([], [], ix), { collected: 0, total: ix.activeIdeas().length });
});

test("members resolve to what they point at, and something gone stays as 'No longer here'", () => {
  const mine = mineOf();
  assert.equal(resolveMember(mem("c", "idea", "idea-0a1b01"), ix, mine).href, "#explore/idea/idea-0a1b01");
  const q = resolveMember(mem("c", "quote", "q-d30a"), ix, mine);
  assert.ok(q.title && q.href.startsWith("#explore/idea/"));
  assert.equal(resolveMember(mem("c", "myIdea", "mine-1"), ix, mine).href, "#mine/idea/mine-1");
  assert.ok(resolveMember(mem("c", "note", "note-1"), ix, mine).record);
  for (const m of [mem("c", "idea", "idea-nope"), mem("c", "note", "note-nope"), mem("c", "video", "999")]) assert.ok(resolveMember(m, ix, mine).missing);
  assert.deepEqual(groupMembers(membersOf(members, "col-a"), ix, mine).map((g) => g.type), ["idea", "quote", "note"]);
});

test("an idea page shows its collections and Add to collection; videos and quotes get + Collect", () => {
  const html = renderExplore(parseHash("#explore/idea/idea-0a1b01"), ix, "", mineOf());
  assert.match(html, /class="col-chip" href="#mine\/collection\/col-a">morning routine</);
  assert.match(html, /id="collect-btn" data-act="collect" data-type="idea" data-id="idea-0a1b01"/);
  assert.match(html, /data-act="collect" data-type="video" data-id="1000000004"[^>]*>Collected/);
  const other = renderExplore(parseHash("#explore/idea/idea-0a1b05"), ix, "", mineOf());
  assert.match(other, /\+ Add to collection/);
  assert.doesNotMatch(other, /class="col-chip"/);
});

test("Mine lists the collections; a collection page groups what is in it, each with Remove", () => {
  const mine = mineOf();
  const home = renderMine(parseHash("#mine"), ix, mine, {});
  assert.match(home, /Collections <span class="count">\(2\)<\/span>/);
  assert.ok(home.indexOf(">Money<") < home.indexOf(">morning routine<"));
  assert.match(home, /data-act="col-new"/);
  assert.match(home, /data-act="col-map" data-id="none"/);
  // A note card offers + Collect.
  assert.match(home, /data-act="collect" data-type="note" data-id="note-1"/);
  const page = renderMine(parseHash("#mine/collection/col-a"), ix, mine, {});
  assert.equal(page.match(/<h2 [^>]*data-focus/g)?.length, 1);
  assert.ok(page.indexOf(">Ideas") < page.indexOf(">Quotes") && page.indexOf(">Quotes") < page.indexOf(">Notes"));
  assert.match(page, /data-act="uncollect" data-col="col-a" data-type="idea" data-id="idea-0a1b01"/);
  assert.match(page, /data-act="uncollect" data-col="col-a" data-type="note" data-id="note-1"/);
  assert.match(page, /data-act="col-map" data-id="col-a"/);
  assert.match(page, /id="col-rename" class="col-form" data-id="col-a"/);
  assert.match(renderMine(parseHash("#mine/collection/col-gone"), ix, mine, {}), /Not found/);
  assert.deepEqual(parentOf(parseHash("#mine/collection/col-a"), ix), { href: "#mine", label: "Mine" });
});

test("the export lists each collection and names the collections of each note", () => {
  const exp = buildExport({ notes, myIdeas: ideas, collections: cols, collectionItems: members }, ix, NOW);
  assert.deepEqual(exp.collections.map((c) => c.name), ["Money", "morning routine"]);
  const a = exp.collections[1];
  assert.deepEqual(a.items.map((i) => [i.type, i.source]), [["idea", true], ["quote", true], ["note", false]]);
  assert.deepEqual(exp.notes[0].collections, ["morning routine"]);
  assert.deepEqual(exp.myIdeas[0].collections, ["Money"]);
  const md = toMarkdown(exp);
  assert.match(md, /## My collections/);
  assert.match(md, /### morning routine/);
  assert.match(md, /In your collections: morning routine/);
});

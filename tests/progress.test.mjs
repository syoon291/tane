import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseLibrary, buildIndex } from "../library.js";
import { renderExplore } from "../explore-view.js";
import { parseHash } from "../router.js";
import { mineAbout } from "../notes.js";
import { mergeStores } from "../merge.js";
import { parseBackup, buildBackup } from "../backup.js";
import { KEY_PATHS, DB_VERSION, UPGRADES } from "../db.js";
import { minePage } from "../mine-view.js";
import {
  markId, markRecord, visitRecord, combineVisits, RESOLVERS, routeItem, resolveItem,
  recentOf, mostVisited, prioritySort, queueGroups, saveScroll, scrollOf, readScrolls, OPEN_GAP_MS, MAX_SCROLLS,
} from "../progress.js";
import { continueSection, queueSection, rowMarks, marksBar } from "../progress-view.js";
import { JUMP_OPEN, QUEUE_FOLD } from "../collapse.js";

const lib = parseLibrary(readFileSync(new URL("../demo/library.json", import.meta.url), "utf8")).library;
const ix = buildIndex(lib);
const A = "area-a1c3e5", T = "theme-1a2b3c", I = "idea-0a1b01";

// The owner's content as app.js hands it to the views (mine-store.js api + folds).
const mineOf = ({ marks = [], visits = [], notes = [], ideas = [], folds = new Set() } = {}) => ({
  notes, ideas, marks, visits, folds,
  note: (id) => notes.find((n) => n.id === id) ?? null,
  idea: (id) => ideas.find((m) => m.id === id) ?? null,
  about: (t, id) => mineAbout(t, id, notes, ideas, ix),
  mark: (kind, id) => marks.find((m) => m.id === markId(kind, id)) ?? null,
  visit: (kind, id) => visits.find((v) => v.id === markId(kind, id)) ?? null,
});
const at = (s) => new Date(`2026-11-30T${s}:00.000Z`);
const visit = (kind, id, last, count = 1) => ({ ...visitRecord(null, kind, id, at(last)), openCount: count, editedAt: at(last).toISOString() });
const mark = (kind, id, change, when = "10:00") => ({ ...markRecord(null, kind, id, change, at(when)), editedAt: at(when).toISOString() });
const resolve = (mine) => (kind, id) => resolveItem(ix, mine, kind, id);

test("routes name the item they open; lists and tab tops name none", () => {
  assert.deepEqual(routeItem(parseHash(`#explore/idea/${I}`)), { kind: "idea", id: I });
  assert.deepEqual(routeItem(parseHash(`#explore/theme/${T}`)), { kind: "theme", id: T });
  assert.equal(routeItem(parseHash("#explore")), null);
  assert.equal(routeItem(null), null);
});

test("a mark keeps what the change leaves alone and stamps what it sets", () => {
  const p = markRecord(null, "idea", I, { priority: 2 }, at("10:00"));
  assert.equal(p.priority, 2);
  assert.equal(p.covered, false);
  assert.ok(p.prioritizedAt);
  const c = markRecord(p, "idea", I, { covered: true }, at("11:00"));
  assert.equal(c.priority, 2);
  assert.equal(c.prioritizedAt, p.prioritizedAt);
  assert.equal(c.coveredAt, at("11:00").toISOString());
  assert.equal(c.createdAt, p.createdAt);
  const off = markRecord(c, "idea", I, { covered: false, priority: 0 }, at("12:00"));
  assert.equal(off.covered, false);
  assert.equal(off.priority, 0);
  assert.ok(!("coveredAt" in off) && !("prioritizedAt" in off));
  assert.equal(markRecord(null, "idea", I, { priority: 9 }).priority, 0);
});

test("opens close together count once; a later one counts again", () => {
  const a = visitRecord(null, "idea", I, at("10:00"));
  assert.equal(a.openCount, 1);
  const b = visitRecord(a, "idea", I, new Date(at("10:00").getTime() + OPEN_GAP_MS - 1));
  assert.equal(b.openCount, 1);
  assert.equal(b.visitedAt, a.visitedAt);
  const c = visitRecord(b, "idea", I, new Date(at("10:00").getTime() + 2 * OPEN_GAP_MS));
  assert.equal(c.openCount, 2);
});

test("visits merge field by field and merging twice changes nothing", () => {
  const phone = { ...visit("idea", I, "12:00", 3), visitedAt: at("09:00").toISOString() };
  const laptop = { ...visit("idea", I, "11:00", 5), visitedAt: at("08:00").toISOString() };
  const m = combineVisits(phone, laptop);
  assert.equal(m.visitedAt, at("08:00").toISOString());
  assert.equal(m.lastOpenedAt, at("12:00").toISOString());
  assert.equal(m.openCount, 5);
  assert.equal(combineVisits(m, laptop), m);
  const merged = mergeStores({ visits: [phone] }, { visits: [laptop] }, KEY_PATHS, RESOLVERS);
  assert.deepEqual(merged.visits, [m]);
});

test("marks merge like notes: the newer edit wins, and a tombstone removes one", () => {
  const old = mark("idea", I, { priority: 1 }, "10:00"), newer = mark("idea", I, { priority: 3 }, "11:00");
  assert.equal(mergeStores({ marks: [old] }, { marks: [newer] }, KEY_PATHS, RESOLVERS).marks[0].priority, 3);
  const tomb = { id: `marks:${JSON.stringify(old.id)}`, store: "marks", key: old.id, at: at("10:30").toISOString() };
  assert.equal(mergeStores({ marks: [old] }, { deleted: [tomb] }, KEY_PATHS, RESOLVERS).marks.length, 0);
});

test("the database gets marks and visits in its own upgrade step", () => {
  assert.equal(DB_VERSION, 3);
  assert.equal(UPGRADES.length, DB_VERSION);
  const made = [];
  UPGRADES[2]({ createObjectStore: (name, o) => made.push([name, o.keyPath]) });
  assert.deepEqual(made, [["marks", "id"], ["visits", "id"]]);
});

test("marks and visits travel in a backup; bad ones are refused", () => {
  const b = buildBackup({ marks: [mark("idea", I, { covered: true })], visits: [visit("idea", I, "10:00")] });
  const r = parseBackup(JSON.stringify(b));
  assert.ok(r.ok, r.error);
  assert.equal(r.backup.stores.marks.length, 1);
  const bad = (stores) => parseBackup(JSON.stringify({ app: "tane", schema: 3, stores })).error;
  assert.match(bad({ marks: [{ id: "x", kind: "idea", itemId: I, priority: 7 }] }), /bad priority/);
  assert.match(bad({ marks: [{ id: "x", kind: "idea" }] }), /without its item/);
  assert.match(bad({ visits: [{ id: "x", kind: "idea", itemId: I, openCount: -1 }] }), /bad open count/);
});

test("Continue is the last item opened; Recent and Most visited follow, collapsed until opened", () => {
  assert.equal(continueSection(ix, mineOf()), "");
  const visits = [visit("idea", I, "12:00", 1), visit("theme", T, "11:00", 4), visit("area", A, "10:00", 2), visit("idea", "idea-gone", "13:00", 9)];
  const html = continueSection(ix, mineOf({ visits }));
  assert.match(html, /class="resume-card" href="#explore\/idea\/idea-0a1b01" data-resume/);
  assert.match(html, /Continue · Idea/);
  assert.doesNotMatch(html, /idea-gone/);
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, /id="jump-body" hidden/);
  const open = continueSection(ix, mineOf({ visits, folds: new Set([JUMP_OPEN]) }));
  assert.match(open, /aria-expanded="true"/);
  assert.match(open, /opened 4 times/);
  const recent = recentOf(visits, resolve(mineOf()), { exclude: [markId("idea", I)] });
  assert.deepEqual(recent.map((x) => x.id), [T, A]);
  assert.deepEqual(mostVisited(visits, resolve(mineOf())).map((x) => x.id), [T, A]);
});

test("Continue sits at the top of Areas", () => {
  const html = renderExplore(parseHash("#explore"), ix, "", mineOf({ visits: [visit("theme", T, "11:00")] }), { view: "list" });
  assert.ok(html.indexOf("resume-card") > 0 && html.indexOf("resume-card") < html.indexOf('class="rows"'));
});

test("pages carry the Covered button and Priority control; rows show their marks in words", () => {
  const marks = [mark("idea", I, { priority: 1, covered: true }), mark("theme", T, { priority: 2 })];
  const mine = mineOf({ marks, visits: [visit("idea", I, "10:00")] });
  const idea = renderExplore(parseHash(`#explore/idea/${I}`), ix, "", mine);
  assert.match(idea, /data-act="mark-covered"[^>]*aria-pressed="true"/);
  assert.match(idea, /data-value="1" aria-pressed="true"/);
  assert.equal(marksBar("idea", I, null, "x"), "");
  assert.match(rowMarks(mine, "idea", I), /P1.*Covered.*Visited/);
  assert.equal(rowMarks(mine, "area", A), "");
});

test("Priority first puts prioritized rows on top in List and fades the rest on the map", () => {
  const theme0 = ix.themesOf(A)[0].id, theme1 = ix.themesOf(A).at(-1).id;
  const mine = mineOf({ marks: [mark("theme", theme1, { priority: 1 })] });
  const list = renderExplore(parseHash(`#explore/area/${A}`), ix, "", mine, { view: "list", priorityFirst: true });
  assert.ok(list.indexOf(`theme/${theme1}"`) < list.indexOf(`theme/${theme0}"`));
  assert.match(list, /data-act="priority-first" aria-pressed="true"/);
  const map = renderExplore(parseHash(`#explore/area/${A}`), ix, "", mine, { view: "map", priorityFirst: true });
  assert.match(map, /class="node node-theme prio"/);
  assert.match(map, /class="node node-theme dim"/);
  assert.deepEqual(prioritySort(["a", "b", "c", "d"], (x) => ({ b: 3, d: 1 })[x] || 0), ["d", "b", "a", "c"]);
});

test("My queue groups P1, P2, P3 with what is not covered first, and keeps items gone from the library", () => {
  const marks = [
    mark("idea", I, { priority: 1, covered: true }, "09:00"),
    mark("theme", T, { priority: 1 }, "10:00"),
    mark("area", A, { priority: 3 }, "11:00"),
    mark("idea", "idea-gone", { priority: 2 }, "12:00"),
    mark("idea", "idea-0a1b02", { covered: true }, "12:00"),
  ];
  const groups = queueGroups(marks, resolve(mineOf()));
  assert.deepEqual(groups.map((g) => g.priority), [1, 2, 3]);
  assert.deepEqual(groups[0].items.map((x) => x.mark.itemId), [T, I]);
  assert.equal(groups[1].items[0].missing, true);
  const html = minePage(ix, mineOf({ marks }));
  assert.match(html, /My queue <span class="count">\(4\)<\/span>/);
  assert.match(html, /No longer in the library/);
  assert.match(queueSection(ix, mineOf()), /lands here/);
  assert.match(queueSection(ix, mineOf({ marks, folds: new Set([QUEUE_FOLD]) })), /id="queue-body" hidden/);
});

test("scroll positions live in this device's storage, capped, and blocked storage means the top", () => {
  const box = new Map();
  const store = () => ({ getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, v) });
  saveScroll(store, "idea:a", 420.6);
  assert.equal(scrollOf(store, "idea:a"), 421);
  saveScroll(store, "idea:a", 0);
  assert.equal(scrollOf(store, "idea:a"), 0);
  for (let k = 0; k < MAX_SCROLLS + 5; k++) saveScroll(store, `idea:${k}`, 10);
  assert.equal(Object.keys(readScrolls(store)).length, MAX_SCROLLS);
  const blocked = () => { throw new Error("blocked"); };
  assert.equal(scrollOf(blocked, "idea:a"), 0);
  assert.equal(saveScroll(blocked, "idea:a", 10), false);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseLibrary, buildIndex } from "../library.js";
import { mineAbout, contextFor } from "../notes.js";
import { markId, markRecord, visitRecord, RESOLVERS } from "../progress.js";
import { mergeStores } from "../merge.js";
import { parseBackup, buildBackup } from "../backup.js";
import { KEY_PATHS } from "../db.js";
import { parseHash } from "../router.js";
import { parentOf } from "../nav.js";
import {
  dayKey, dayNumber, dayOf, eligibleIdeas, pickToday, dayRecord, dayValid, combineDays, dayContent,
  lastShown, answeredOn, candidates, DEEPER_EVERY, DEEPER_AFTER_DAYS, RECENT_DAYS, planAhead, addDays, PLAN_DAYS,
} from "../today.js";
import { todayPage, reasonLine } from "../today-view.js";

const raw = JSON.parse(readFileSync(new URL("../demo/library.json", import.meta.url), "utf8"));
const ix = buildIndex(parseLibrary(JSON.stringify(raw)).library);
const A1 = "area-a1c3e5", T1 = "theme-1a2b3c", T2 = "theme-2b3c4d";

const mineOf = ({ marks = [], visits = [], notes = [], ideas = [], index = ix } = {}) => ({
  notes, ideas, marks, visits, folds: new Set(),
  note: (id) => notes.find((n) => n.id === id) ?? null,
  idea: (id) => ideas.find((m) => m.id === id) ?? null,
  about: (t, id) => mineAbout(t, id, notes, ideas, index),
  mark: (kind, id) => marks.find((m) => m.id === markId(kind, id)) ?? null,
  visit: (kind, id) => visits.find((v) => v.id === markId(kind, id)) ?? null,
});
const mark = (kind, id, change, when = "2026-11-01T10:00:00.000Z") => ({ ...markRecord(null, kind, id, change, new Date(when)), editedAt: when });
const note = (id, ideaId, createdAt) => ({ id, text: `A note ${id}`, createdAt, editedAt: createdAt, links: [{ to: ideaId, type: "idea", kind: "about" }], context: { screen: "explore" } });
const areaOf = (ideaId) => ix.theme(ix.idea(ideaId).themeId).areaId;

// A day that is not a "go deeper" day, and one that is.
const PLAIN = "2026-11-30", DEEP = (() => { for (let d = 1; ; d++) { const k = `2026-12-${String(d).padStart(2, "0")}`; if (dayNumber(k) % DEEPER_EVERY === 0) return k; } })();
const plainKey = (dayNumber(PLAIN) % DEEPER_EVERY === 0) ? "2026-11-29" : PLAIN;

test("day keys are local calendar days and count whole days", () => {
  assert.equal(dayKey(new Date(2026, 10, 30, 23, 59)), "2026-11-30");
  assert.equal(dayKey(new Date(2026, 0, 5, 0, 1)), "2026-01-05");
  assert.equal(dayNumber("2026-12-01") - dayNumber("2026-11-30"), 1);
  assert.equal(dayNumber("2026-03-30") - dayNumber("2026-03-28"), 2); // across a DST change
  assert.equal(dayNumber("nonsense"), 0);
  assert.equal(dayOf(""), "");
  assert.equal(dayOf(new Date(2026, 10, 30, 9).toISOString()), "2026-11-30");
});

test("relatable never comes up on Today, but stays in the library", () => {
  const lib = structuredClone(raw);
  lib.themes.find((t) => t.id === T1).folder = "relatable";
  const rx = buildIndex(parseLibrary(JSON.stringify(lib)).library);
  const ids = eligibleIdeas(rx).map((i) => i.id);
  assert.ok(rx.ideasOf(T1).length > 0);
  assert.ok(rx.ideasOf(T1).every((i) => !ids.includes(i.id)));
  assert.equal(ids.length, rx.activeIdeas().length - rx.ideasOf(T1).length);
  for (let d = 1; d <= 20; d++) {
    const key = `2026-12-${String(d).padStart(2, "0")}`;
    const p = pickToday(rx, mineOf({ index: rx }), [], key);
    assert.notEqual(rx.idea(p.ideaId).themeId, T1);
  }
});

test("priority 1 comes first: the idea's own mark, then its theme's, then its area's", () => {
  const someIdea = ix.ideasOf(T2)[1].id;
  const mine = mineOf({ marks: [mark("theme", T1, { priority: 1 }), mark("idea", someIdea, { priority: 1 }), mark("area", "area-c3e5a7", { priority: 1 })] });
  const c = candidates(ix, mine, [], plainKey);
  assert.equal(c.priority[0].id, someIdea);
  assert.equal(c.priority[1].themeId, T1);
  assert.equal(c.priority.at(-1).themeId && ix.theme(c.priority.at(-1).themeId).areaId, "area-c3e5a7");
  assert.deepEqual(pickToday(ix, mine, [], plainKey), { ideaId: someIdea, reason: "priority" });
  // Priority 2 and 3 are not "first"; a covered P1 idea is done.
  const done = mineOf({ marks: [mark("idea", someIdea, { priority: 1, covered: true }), mark("theme", T2, { priority: 2 })] });
  assert.equal(pickToday(ix, done, [], plainKey).reason, "fresh");
});

test("a priority idea shown in the last two weeks waits its turn", () => {
  const id = ix.ideasOf(T2)[0].id;
  const mine = mineOf({ marks: [mark("idea", id, { priority: 1 })] });
  const yesterday = [{ id: "2026-11-28", ideaId: id, shown: [id] }];
  assert.notEqual(pickToday(ix, mine, yesterday, plainKey).ideaId, id);
  const longAgo = [{ id: "2026-10-01", ideaId: id, shown: [id] }];
  assert.equal(pickToday(ix, mine, longAgo, plainKey).ideaId, id);
  assert.ok(RECENT_DAYS >= 7);
});

test("untouched ideas go through the life areas, one per day, unopened first", () => {
  const mine = mineOf();
  const areas = new Set();
  let key = plainKey;
  for (let n = 0; n < 6; n++) {
    const k = `2026-11-${String(10 + n).padStart(2, "0")}`;
    if (dayNumber(k) % DEEPER_EVERY === 0) continue;
    const p = pickToday(ix, mine, [], k);
    assert.equal(p.reason, "fresh");
    areas.add(areaOf(p.ideaId));
    key = k;
  }
  assert.equal(areas.size, 3, "three days in a row visit three different areas");
  // Inside the day's area, an idea not opened yet comes before an opened one.
  const first = pickToday(ix, mine, [], key).ideaId;
  const opened = mineOf({ visits: [{ ...visitRecord(null, "idea", first, new Date()), editedAt: new Date().toISOString() }] });
  const next = pickToday(ix, opened, [], key).ideaId;
  assert.notEqual(next, first);
  assert.equal(areaOf(next), areaOf(first));
  // Written about or covered: no longer "not touched".
  const wrote = mineOf({ notes: [note("n1", first, "2026-11-20T10:00:00.000Z")] });
  assert.ok(!candidates(ix, wrote, [], key).fresh.some((i) => i.id === first));
  const covered = mineOf({ marks: [mark("idea", first, { covered: true })] });
  assert.ok(!candidates(ix, covered, [], key).fresh.some((i) => i.id === first));
});

test("go deeper: now and then, an idea written about weeks ago comes back", () => {
  const id = ix.ideasOf(T1)[0].id;
  const old = new Date(Date.UTC(2026, 10, 1, 12)).toISOString();
  const mine = mineOf({ notes: [note("n1", id, old)] });
  assert.ok(dayNumber(DEEP) - dayNumber(dayOf(old)) >= DEEPER_AFTER_DAYS);
  assert.deepEqual(pickToday(ix, mine, [], DEEP), { ideaId: id, reason: "deeper" });
  // Other days lead with priority / untouched ideas instead.
  const other = `2026-12-${String(Number(DEEP.slice(8)) + 1).padStart(2, "0")}`;
  assert.equal(pickToday(ix, mine, [], other).reason, "fresh");
  // Written about too recently: not yet.
  const recent = mineOf({ notes: [note("n1", id, new Date(Date.UTC(2026, 10, 28, 12)).toISOString())] });
  assert.notEqual(pickToday(ix, recent, [], DEEP).reason, "deeper");
  // Brought back recently: waits.
  assert.notEqual(pickToday(ix, mine, [{ id: "2026-11-25", ideaId: id }], DEEP).ideaId, id);
});

test("Another moves on without repeating the day's ideas, and wraps when everything was shown", () => {
  const mine = mineOf();
  let rec = null;
  const seen = new Set();
  const total = eligibleIdeas(ix).length;
  for (let n = 0; n < total; n++) {
    const p = pickToday(ix, mine, [], plainKey, { exclude: rec?.shown ?? [] });
    assert.ok(p, `pick ${n}`);
    assert.ok(!seen.has(p.ideaId), `no repeat at ${n}`);
    seen.add(p.ideaId);
    rec = dayRecord(rec, plainKey, p);
  }
  assert.equal(seen.size, total);
  assert.equal(rec.shown.length, total);
  const again = pickToday(ix, mine, [], plainKey, { exclude: rec.shown });
  assert.ok(again && again.ideaId !== rec.ideaId);
  // Going round again visits every idea, the longest-ago shown first (no two-idea loop).
  const round = new Set();
  for (let n = 0; n < total; n++) {
    const p = pickToday(ix, mine, [], plainKey, { exclude: rec.shown });
    assert.equal(p.ideaId, rec.shown[0], `round ${n}`);
    round.add(p.ideaId);
    rec = dayRecord(rec, plainKey, p);
  }
  assert.equal(round.size, total);
});

test("the pick is the same for the same day and data (pure)", () => {
  const mine = mineOf({ marks: [mark("theme", T2, { priority: 1 })] });
  assert.deepEqual(pickToday(ix, mine, [], plainKey), pickToday(ix, mine, [], plainKey));
  assert.equal(pickToday(null, mine, [], plainKey), null);
});

test("a saved day stays valid while its idea is in the rotation", () => {
  const id = ix.activeIdeas()[0].id;
  assert.ok(dayValid({ id: plainKey, ideaId: id }, ix));
  assert.ok(!dayValid({ id: plainKey, ideaId: "idea-0a1b10" }, ix), "a retired idea is not");
  assert.ok(!dayValid(null, ix));
});

test("lastShown keeps the latest earlier day per idea, today left out", () => {
  const m = lastShown([{ id: "2026-11-01", ideaId: "a", shown: ["b", "a"] }, { id: "2026-11-05", ideaId: "a" }, { id: plainKey, ideaId: "c" }], plainKey);
  assert.equal(m.get("a"), "2026-11-05");
  assert.equal(m.get("b"), "2026-11-01");
  assert.ok(!m.has("c"));
});

test("days merge: the newer pick wins and the day's shown ideas add up", () => {
  const a = { id: plainKey, ideaId: "x", reason: "fresh", shown: ["w", "x"], editedAt: "2026-11-30T08:00:00.000Z" };
  const b = { id: plainKey, ideaId: "y", reason: "fresh", shown: ["v", "y"], editedAt: "2026-11-30T09:00:00.000Z" };
  const m = combineDays(a, b);
  assert.equal(m.ideaId, "y");
  assert.deepEqual(new Set(m.shown), new Set(["w", "x", "v", "y"]));
  assert.equal(m.shown.at(-1), "y");
  assert.equal(combineDays(a, a), a, "the same record comes back unchanged");
  assert.equal(RESOLVERS.days, combineDays);
  const merged = mergeStores({ days: [a] }, { days: [b] }, KEY_PATHS, RESOLVERS);
  assert.equal(merged.days[0].ideaId, "y");
});

test("backups carry days and reject a day without its idea", () => {
  const day = { id: plainKey, ideaId: "idea-0a1b01", reason: "fresh", shown: ["idea-0a1b01"], editedAt: "2026-11-30T08:00:00.000Z" };
  const ok = parseBackup(JSON.stringify(buildBackup({ days: [day] })));
  assert.ok(ok.ok);
  assert.deepEqual(ok.backup.stores.days, [day]);
  const bad = (d) => parseBackup(JSON.stringify(buildBackup({ days: [d] })));
  assert.ok(!bad({ id: plainKey }).ok);
  assert.ok(!bad({ id: plainKey, ideaId: "i", shown: "i" }).ok);
  assert.ok(!bad({ id: plainKey, ideaId: "i", shown: [3] }).ok);
});

test("the day's content: a quote and its video, or Claude's take, and a question", () => {
  const withQuote = ix.activeIdeas().find((i) => ix.videosOf(i.id).some((v) => v?.quotes.length));
  const c = dayContent(ix, withQuote.id, plainKey);
  assert.ok(c.quote && c.video.quotes.some((q) => q.id === c.quote.id));
  assert.equal(c.take, null);
  assert.deepEqual(dayContent(ix, withQuote.id, plainKey), c, "the same all day");
  if (withQuote.prompts.length) assert.ok(withQuote.prompts.some((p) => p.id === c.question.promptId));
  const noQuote = ix.activeIdeas().find((i) => !ix.videosOf(i.id).some((v) => v?.quotes.length) && ix.perspectiveOf(i.id));
  if (noQuote) {
    const d = dayContent(ix, noQuote.id, plainKey);
    assert.equal(d.quote, null);
    assert.ok(d.take);
  }
  assert.equal(dayContent(ix, "idea-nope", plainKey), null);
});

test("answered: a note about the idea written that day", () => {
  const id = ix.activeIdeas()[0].id;
  const today = new Date(2026, 10, 30, 9).toISOString(), before = new Date(2026, 10, 2, 9).toISOString();
  const mine = mineOf({ notes: [note("n1", id, today), note("n2", id, before)] });
  assert.deepEqual(answeredOn(mine, id, "2026-11-30").map((n) => n.id), ["n1"]);
  assert.deepEqual(answeredOn(mineOf(), id, "2026-11-30"), []);
});

test("routes: the empty hash and #today open Today, which has no back; a note there is about the day's idea", () => {
  assert.deepEqual(parseHash(""), { tab: "today", level: "home", id: null });
  assert.deepEqual(parseHash("#today"), { tab: "today", level: "home", id: null });
  assert.equal(parseHash("#today/idea/x").level, "home");
  assert.equal(parseHash("#nope").tab, "explore");
  assert.equal(parentOf(parseHash("#today"), ix), null);
  const id = ix.activeIdeas()[0].id;
  assert.deepEqual(contextFor(parseHash("#today"), ix, id), { context: { screen: "today", type: "idea", id }, links: [{ to: id, type: "idea", kind: "about" }] });
  assert.deepEqual(contextFor(parseHash("#today"), ix, null), { context: { screen: "today" }, links: [] });
});

test("the Today page: date, claim linked to its idea, quote, question, Write about it and Another", () => {
  const mine = mineOf();
  const p = pickToday(ix, mine, [], plainKey);
  const day = dayRecord(null, plainKey, p);
  const html = todayPage(ix, mine, day, [day], plainKey);
  const i = ix.idea(p.ideaId);
  assert.match(html, /<h2 class="page-title" tabindex="-1" data-focus>Today<\/h2>/);
  assert.ok(html.includes(`href="#explore/idea/${i.id}"`));
  assert.ok(html.includes("Not touched yet"));
  assert.ok(html.includes(`data-act="note" data-type="idea" data-id="${i.id}"`));
  assert.ok(html.includes("Write about it"));
  assert.ok(html.includes('data-act="today-another"'));
  assert.ok(!html.includes("Earlier days"), "only today so far");
  // Written about today: the answer shows, in the owner's style.
  const n = note("n1", i.id, new Date(2026, 10, Number(plainKey.slice(8)), 9).toISOString());
  const answered = todayPage(ix, mineOf({ notes: [n] }), day, [day], plainKey);
  assert.ok(answered.includes("You wrote about this today"));
  assert.ok(answered.includes("Write more"));
  assert.ok(answered.includes("mine-card"));
  // Earlier days list what they showed.
  const earlier = todayPage(ix, mine, day, [day, { id: "2026-11-20", ideaId: i.id, shown: [i.id] }], plainKey);
  assert.ok(earlier.includes("Earlier days"));
  // Nothing to show: an empty state, no crash.
  assert.match(todayPage(ix, mine, null, [], plainKey), /Nothing to show today/);
});

test("the reason is said in words", () => {
  const i = ix.activeIdeas()[0];
  const c = dayContent(ix, i.id, plainKey);
  assert.equal(reasonLine("priority", c, mineOf(), plainKey).text, "Priority 1");
  assert.equal(reasonLine("fresh", c, mineOf(), plainKey).more, `from ${c.area.name}`);
  const mine = mineOf({ notes: [note("n1", i.id, new Date(2026, 10, 2, 9).toISOString())] });
  assert.match(reasonLine("deeper", c, mine, "2026-11-30").more, /you wrote about this 4 weeks ago/);
  const html = todayPage(ix, mine, { id: "2026-11-30", ideaId: i.id, reason: "deeper", shown: [i.id] }, [], "2026-11-30");
  assert.ok(html.includes("What you wrote before"));
  assert.ok(html.includes(">Go deeper<"));
});

// ---------- planning ahead (the widget) ----------

test("addDays steps calendar days, across months and years", () => {
  assert.equal(addDays("2026-11-30", 1), "2026-12-01");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2026-03-28", 2), "2026-03-30");
  assert.equal(addDays("2026-12-01", 0), "2026-12-01");
});

test("planAhead picks a week, each day as Today would pick it once the days before were shown", () => {
  const key = plainKey, mine = mineOf();
  const { plan, changed } = planAhead(ix, mine, [], key);
  assert.equal(plan.length, PLAN_DAYS);
  assert.deepEqual(plan.map((r) => r.id), Array.from({ length: PLAN_DAYS }, (_, k) => addDays(key, k)));
  assert.equal(changed.length, PLAN_DAYS);
  assert.ok(plan.every((r) => r.planned && r.shown.length === 1 && r.shown[0] === r.ideaId));
  // Each day is exactly Today's pick given the earlier planned days.
  for (let k = 0; k < plan.length; k++) {
    const p = pickToday(ix, mine, plan.slice(0, k), plan[k].id);
    assert.deepEqual({ ideaId: plan[k].ideaId, reason: plan[k].reason }, p);
  }
  // Not the same idea twice in a week (the demo has enough ideas).
  assert.equal(new Set(plan.map((r) => r.ideaId)).size, PLAN_DAYS);
});

test("planAhead keeps today's saved day and replans only later planned days", () => {
  const key = plainKey, mine = mineOf();
  const first = planAhead(ix, mine, [], key).plan;
  // Planning again with the same data changes nothing.
  assert.equal(planAhead(ix, mine, first, key).changed.length, 0);
  // Today's day stays even when the owner now marks something Priority 1.
  const other = eligibleIdeas(ix).find((i) => !first.some((r) => r.ideaId === i.id));
  const marked = mineOf({ marks: [mark("idea", other.id, { priority: 1 })] });
  const again = planAhead(ix, marked, first, key);
  assert.equal(again.plan[0].ideaId, first[0].ideaId);
  assert.equal(again.plan[1].ideaId, other.id);
  assert.equal(again.plan[1].reason, "priority");
  assert.ok(again.changed.every((r) => r.id > key));
  // A day already shown (not planned) is never replanned, even a later one.
  const shown = { id: addDays(key, 2), ideaId: first[4].ideaId, reason: "any", shown: [first[4].ideaId] };
  const kept = planAhead(ix, mine, [...first.filter((r) => r.id !== shown.id), shown], key);
  assert.equal(kept.plan[2], shown);
});

test("a planned day whose idea is retired is picked again; an empty library plans nothing", () => {
  const key = plainKey;
  const gone = { id: key, ideaId: "idea-0a1b10", reason: "fresh", shown: ["idea-0a1b10"], planned: true };
  const { plan } = planAhead(ix, mineOf(), [gone], key);
  assert.notEqual(plan[0].ideaId, "idea-0a1b10");
  const empty = buildIndex(parseLibrary(JSON.stringify({ ...raw, ideas: [] })).library);
  assert.deepEqual(planAhead(empty, mineOf({ index: empty }), [], key), { plan: [], changed: [] });
});

test("combineDays: a planned day's idea never counts as shown on the other side", () => {
  const shownDay = { id: "2026-12-02", ideaId: "a", reason: "any", shown: ["a"], editedAt: "2026-12-02T08:00:00.000Z" };
  const planned = { id: "2026-12-02", ideaId: "b", reason: "fresh", shown: ["b"], planned: true, editedAt: "2026-12-01T08:00:00.000Z" };
  assert.deepEqual(combineDays(shownDay, planned).shown, ["a"]);
  const replanned = { ...planned, ideaId: "c", shown: ["c"], editedAt: "2026-12-01T09:00:00.000Z" };
  const out = combineDays(planned, replanned);
  assert.equal(out.ideaId, "c");
  assert.deepEqual(out.shown, ["c"]);
  assert.equal(out.planned, true);
  // A newer plan from another device never replaces a day really shown here.
  const laterPlan = { ...planned, editedAt: "2026-12-03T08:00:00.000Z" };
  for (const m of [combineDays(shownDay, laterPlan), combineDays(laterPlan, shownDay)]) {
    assert.equal(m.ideaId, "a");
    assert.equal(m.planned, undefined);
    assert.deepEqual(m.shown, ["a"]);
  }
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseLibrary, buildIndex } from "../library.js";
import { parseHash } from "../router.js";
import { parentOf } from "../nav.js";
import { mineAbout } from "../notes.js";
import { renderExplore } from "../explore-view.js";
import { renderVerses, versesSection, defaultFilter } from "../verses-view.js";
import { buildBackup, parseBackup, SCHEMA } from "../backup.js";
import { mergeStores } from "../merge.js";
import { KEY_PATHS, DB_VERSION, UPGRADES } from "../db.js";
import { RESOLVERS } from "../progress.js";
import { createMine } from "../mine-store.js";
import { normalizeReference, refKey, gatewayUrl, verseHref, tieRecord, newVerse, allVerses, versesFor, sharedVerses, filterVerses, searchVerses } from "../verses.js";
import { INTERVALS, newCard, grade, dueCards, dueLabel, firstLetters, startSession, answer, isRetry, addDays } from "../memorize.js";

const demoText = readFileSync(new URL("../demo/library.json", import.meta.url), "utf8");
const ix = buildIndex(parseLibrary(demoText).library);
const lib = (verses, extra = {}) => buildIndex(parseLibrary({ ...JSON.parse(demoText), verses, ...extra }).library);

// The owner's content as app.js hands it to the views (mine-store.js api).
const mineOf = ({ myVerses = [], ties = [], cards = [] } = {}) => ({
  notes: [], ideas: [], note: () => null, idea: () => null,
  about: (t, id) => mineAbout(t, id, [], [], ix),
  verseData: { myVerses, ties, cards }, cards, versesOn: true,
  card: (k) => cards.find((c) => c.id === k) ?? null,
});

test("references are normalized: book names, short forms, ranges", () => {
  assert.equal(normalizeReference("prov 3:5-6"), "Proverbs 3:5-6");
  assert.equal(normalizeReference("Psalms 46:10"), "Psalm 46:10");
  assert.equal(normalizeReference("ps 23"), "Psalm 23");
  assert.equal(normalizeReference("1 cor 13:4–7"), "1 Corinthians 13:4-7");
  assert.equal(normalizeReference("II Timothy 1:7"), "2 Timothy 1:7");
  assert.equal(normalizeReference("1st John 4:18"), "1 John 4:18");
  assert.equal(normalizeReference("Jn 3:16"), "John 3:16");
  assert.equal(normalizeReference("Song of Solomon 2:4"), "Song of Songs 2:4");
  assert.equal(normalizeReference("Phil 4:6-7"), "Philippians 4:6-7");
  assert.equal(normalizeReference("Matt. 6:34"), "Matthew 6:34");
  assert.equal(normalizeReference("Romans 8:38-9:1"), "Romans 8:38-9:1");
  assert.equal(normalizeReference("Romans 8:28-8:30"), "Romans 8:28-30");
  // Not a book, ambiguous, or no chapter.
  assert.equal(normalizeReference("Jo 3:1"), "");
  assert.equal(normalizeReference("Hezekiah 3:1"), "");
  assert.equal(normalizeReference("John"), "");
  assert.equal(normalizeReference(""), "");
  assert.equal(refKey("prov 3:5-6"), "proverbs 3:5-6");
});

test("each reference links to Bible Gateway in the NIV, and a verse page by its key", () => {
  assert.equal(gatewayUrl("Proverbs 3:5-6"), "https://www.biblegateway.com/passage/?search=Proverbs%203%3A5-6&version=NIV");
  assert.equal(verseHref("proverbs 3:5-6"), "#verses/verse/proverbs%203%3A5-6");
  assert.deepEqual(parseHash(verseHref("proverbs 3:5-6")), { tab: "verses", level: "verse", id: "proverbs 3:5-6" });
  assert.deepEqual(parseHash("#verses/review"), { tab: "verses", level: "review", id: null });
  assert.deepEqual(parseHash("#verses"), { tab: "verses", level: "home", id: null });
  assert.deepEqual(parentOf(parseHash("#verses/review"), ix), { href: "#verses", label: "Verses" });
  assert.equal(parentOf(parseHash("#verses"), ix), null);
});

test("the library's verses: targets typed, dangling ones dropped, one verse per reference, the notice kept", () => {
  const i = lib([
    { id: "v1", reference: "prov 3:5-6", text: "Words.", text_source: "model", targets: [{ target: "theme-1a2b3c", why: "Why." }, { target: "gone", why: "x" }, { target: "theme-1a2b3c", why: "again" }] },
    { id: "v2", reference: "Proverbs 3:5-6", text: "Other words.", targets: [{ target: "idea-0a1b02", why: "Also." }] },
    { id: "v3", reference: "John 3:16", text: "x", targets: [{ target: "nowhere" }] },
    { id: "v4", reference: "", text: "no reference", targets: [{ target: "idea-0a1b02" }] },
  ], { verses_notice: "Notice." });
  assert.equal(i.verses.length, 1);
  const v = i.verses[0];
  assert.equal(v.reference, "Proverbs 3:5-6");
  assert.equal(v.text, "Words.");
  assert.equal(v.textSource, "model");
  assert.deepEqual(v.targets.map((t) => [t.target, t.type]), [["theme-1a2b3c", "theme"], ["idea-0a1b02", "idea"]]);
  assert.equal(i.versesOf("idea-0a1b02")[0].why, "Also.");
  assert.equal(i.versesNotice, "Notice.");
  assert.equal(i.totals.verses, 1);
  // A library without verses still loads; "verses" must be a list.
  assert.equal(buildIndex(parseLibrary({ ...JSON.parse(demoText), verses: undefined }).library).verses.length, 0);
  assert.match(parseLibrary({ ...JSON.parse(demoText), verses: {} }).error, /"verses" is not a list/);
});

test("the owner's choices join the suggestions: kept, set aside, added, and shared", () => {
  const k = refKey("Proverbs 3:5-6");
  const ties = [
    tieRecord(k, "theme", "theme-1a2b3c", "kept", "Proverbs 3:5-6"),
    tieRecord(k, "idea", "idea-0a1b01", "rejected", "Proverbs 3:5-6"),
    tieRecord(refKey("John 3:16"), "idea", "idea-0a1b05", "added", "John 3:16"),
  ];
  const list = allVerses(ix, { ties, myVerses: [newVerse("jn 3:16", "My words.").record] });
  const prov = list.find((v) => v.key === k);
  assert.equal(prov.kept, true);
  assert.equal(prov.shared, false, "one of its two suggestions was set aside");
  assert.deepEqual(prov.targets.map((t) => t.id), ["theme-1a2b3c"]);
  const john = list.find((v) => v.key === "john 3:16");
  assert.equal(john.textSource, "you");
  assert.equal(john.text, "My words.");
  assert.deepEqual(john.targets.map((t) => [t.type, t.id, t.choice]), [["idea", "idea-0a1b05", "added"]]);
  // Psalm 46:10 ties three things together in the demo.
  const ps = list.find((v) => v.key === "psalm 46:10");
  assert.equal(ps.shared, true);
  assert.deepEqual(sharedVerses(list).slice(0, 2).map((v) => v.key), ["james 1:19", "psalm 46:10"], "most ties first, then by reference");
  const b = versesFor(list, "idea", "idea-0a1b01");
  assert.deepEqual([b.suggested.length, b.kept.length, b.rejected.length], [0, 0, 1]);
  assert.deepEqual(versesFor(list, "theme", "theme-1a2b3c").kept.map((e) => e.verse.key), [k]);
  assert.deepEqual(filterVerses(list, "kept").map((v) => v.key).sort(), ["john 3:16", k].sort());
  assert.deepEqual(searchVerses(list, "listening", ix).map((v) => v.key), ["james 1:19"], "found by what it ties to");
  // A tie to an unknown type or with an unknown choice is ignored.
  assert.equal(allVerses(ix, { ties: [{ ...ties[0], choice: "maybe" }] }).find((v) => v.key === k).kept, false);
});

test("adding a verse checks the reference", () => {
  assert.match(newVerse("").error, /Type the reference/);
  assert.match(newVerse("Hezekiah 1:1").error, /not a reference/);
  const r = newVerse("rom 8:28", "  Some   words \n  here ").record;
  assert.equal(r.id, "romans 8:28");
  assert.equal(r.reference, "Romans 8:28");
  assert.equal(r.text, "Some words\nhere");
});

test("spaced repetition: got it waits longer each time, not yet comes back tomorrow", () => {
  const day = new Date(2026, 10, 30, 9);
  let c = newCard("psalm 46:10", "Psalm 46:10", day);
  assert.equal(c.due, "2026-11-30");
  assert.deepEqual(dueCards([c], day).map((x) => x.id), ["psalm 46:10"]);
  c = grade(c, true, day);
  assert.deepEqual([c.step, c.due, c.reviews], [1, addDays("2026-11-30", INTERVALS[0]), 1]);
  assert.equal(dueCards([c], day).length, 0);
  assert.equal(dueLabel(c, day), "Next: tomorrow");
  c = grade(c, true, new Date(2026, 11, 1, 9));
  assert.equal(c.due, "2026-12-04");
  assert.equal(dueLabel(c, new Date(2026, 11, 1)), "Next: in 3 days");
  c = grade(c, false, new Date(2026, 11, 4, 9));
  assert.deepEqual([c.step, c.due, c.lapses], [0, "2026-12-05", 1]);
  // The step is capped at the longest wait.
  let top = { ...c, step: INTERVALS.length };
  top = grade(top, true, day);
  assert.equal(top.step, INTERVALS.length);
  assert.equal(top.due, addDays("2026-11-30", INTERVALS.at(-1)));
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
});

test("the first-letter hint keeps punctuation and cuts each word", () => {
  assert.equal(firstLetters("For God so loved the world, that he"), "F G s l t w, t h");
  assert.equal(firstLetters("Don't be afraid—trust."), "D b a—t.");
  assert.equal(firstLetters("“Be still, and know”"), "“B s, a k”");
  assert.equal(firstLetters(""), "");
});

test("a review session: a miss comes back once at the end, and that try is not recorded", () => {
  const day = new Date(2026, 10, 30);
  const cards = [newCard("a", "A 1:1", day), newCard("b", "B 1:1", day), { ...newCard("c", "C 1:1", day), due: "2026-12-30" }];
  let s = startSession(cards, { now: day });
  assert.deepEqual(s.ids, ["a", "b"]);
  s = answer(s, false);
  assert.deepEqual(s.ids, ["a", "b", "a"]);
  s = answer(s, true);
  assert.equal(isRetry(s), true);
  s = answer(s, false);
  assert.deepEqual([s.at, s.ids.length, s.got, s.missed], [3, 3, 1, 2]);
  const p = startSession(cards, { practice: true, now: day });
  assert.deepEqual([p.ids.length, p.practice], [3, true]);
});

test("the database gets verses in their own upgrade step, backups carry them and check them", () => {
  assert.equal(DB_VERSION, 5);
  assert.equal(SCHEMA, 5);
  const made = [];
  UPGRADES[4]({ createObjectStore: (name, o) => made.push([name, o.keyPath]) });
  assert.deepEqual(made, [["myVerses", "id"], ["verseTies", "id"], ["verseCards", "id"]]);
  const tie = tieRecord("psalm 46:10", "idea", "idea-0a1b02", "kept", "Psalm 46:10");
  const card = newCard("psalm 46:10", "Psalm 46:10");
  const r = parseBackup(JSON.stringify(buildBackup({ verseTies: [tie], verseCards: [card], myVerses: [newVerse("jn 3:16", "x").record] })));
  assert.ok(r.ok, r.error);
  assert.deepEqual(r.backup.stores.verseTies, [tie]);
  const bad = (stores) => parseBackup(JSON.stringify({ app: "tane", schema: 5, stores }));
  assert.match(bad({ myVerses: [{ id: "x", reference: " " }] }).error, /without its reference/);
  assert.match(bad({ verseTies: [{ ...tie, choice: "maybe" }] }).error, /verse, item or choice/);
  assert.match(bad({ verseCards: [{ ...card, step: -1 }] }).error, /reference or schedule/);
  // A schema 4 file (no verses) still imports.
  assert.ok(parseBackup(JSON.stringify({ app: "tane", schema: 4, stores: { notes: [] } })).ok);
});

test("choices on two phones both survive a sync, and a set-aside undone travels as a delete", () => {
  const a = tieRecord("psalm 46:10", "idea", "idea-0a1b02", "kept", "Psalm 46:10");
  const b = tieRecord("psalm 46:10", "theme", "theme-2b3c4d", "rejected", "Psalm 46:10");
  const m = mergeStores({ verseTies: [{ ...a, editedAt: "2026-11-30T10:00:00Z" }] }, { verseTies: [{ ...b, editedAt: "2026-11-30T10:01:00Z" }] }, KEY_PATHS, RESOLVERS);
  assert.equal(m.verseTies.length, 2);
  const gone = mergeStores({ verseTies: [{ ...b, editedAt: "2026-11-30T10:01:00Z" }] }, { deleted: [{ id: `verseTies:${JSON.stringify(b.id)}`, store: "verseTies", key: b.id, at: "2026-11-30T10:02:00Z" }] }, KEY_PATHS, RESOLVERS);
  assert.equal(gone.verseTies.length, 0);
});

test("the owner's store keeps, adds, memorizes and grades (demo, in memory)", async () => {
  const mine = createMine({ demo: true });
  await mine.setTie("psalm 46:10", "Psalm 46:10", "idea", "idea-0a1b02", "kept");
  await mine.setTie("psalm 46:10", "Psalm 46:10", "theme", "theme-2b3c4d", "rejected");
  await mine.setTie("psalm 46:10", "Psalm 46:10", "theme", "theme-2b3c4d", null);
  assert.deepEqual(mine.api().verseData.ties.map((t) => t.choice), ["kept"]);
  assert.match((await mine.saveVerse("nope 1:1", "")).error, /not a reference/);
  const out = await mine.saveVerse("jn 3:16", "Words.", { type: "theme", id: "theme-1a2b3c", suggested: false });
  assert.equal(out.record.reference, "John 3:16");
  // The same verse again (no words) keeps its words and ties it a second place.
  await mine.saveVerse("John 3:16", "", { type: "idea", id: "idea-0a1b03", suggested: false });
  const john = allVerses(ix, mine.api().verseData).find((v) => v.key === "john 3:16");
  assert.equal(john.text, "Words.");
  assert.equal(john.shared, true);
  await mine.setCard("john 3:16", "John 3:16", true);
  await mine.gradeCard("john 3:16", true);
  assert.equal(mine.api().card("john 3:16").step, 1);
  await mine.setVerseWords("psalm 46:10", "Psalm 46:10", "My own words.");
  assert.equal(allVerses(ix, mine.api().verseData).find((v) => v.key === "psalm 46:10").textSource, "you");
  await mine.deleteVerse("john 3:16");
  assert.equal(allVerses(ix, mine.api().verseData).some((v) => v.key === "john 3:16"), false);
  assert.equal(mine.api().card("john 3:16"), null);
});

test("theme and idea pages carry a collapsed Verses section with Keep and Not for this", () => {
  const html = renderExplore(parseHash("#explore/idea/idea-0a1b02"), ix, "", mineOf());
  assert.match(html, /<details class="verses-take" data-keep-open="verses-idea-0a1b02">/);
  assert.match(html, /Psalm 46:10/);
  assert.match(html, /data-act="verse-tie"[^>]*data-choice="kept"/);
  assert.match(html, /data-act="verse-tie"[^>]*data-choice="rejected"/);
  assert.match(html, /href="https:\/\/www\.biblegateway\.com\/passage\/\?search=Psalm%2046%3A10&amp;version=NIV" target="_blank" rel="noopener noreferrer"/);
  assert.match(html, /Also ties in/);
  assert.match(html, /Demo verses: real references/, "the notice shows with the verses");
  assert.match(html, /\+ Add a verse/);
  // Kept: in "Yours here", with Memorize; set aside: folded away with Bring back.
  const kept = versesSection(ix, mineOf({ ties: [tieRecord("psalm 46:10", "idea", "idea-0a1b02", "kept", "Psalm 46:10"), tieRecord("matthew 11:28", "idea", "idea-0a1b02", "rejected", "Matthew 11:28")] }), "idea", "idea-0a1b02", "Rest");
  assert.match(kept, /Yours here/);
  assert.match(kept, /aria-pressed="true">Kept/);
  assert.match(kept, /data-act="verse-card"/);
  assert.match(kept, /Set aside \(1\)/);
  assert.match(kept, /Bring back/);
  // No owner content: no section (it needs the buttons). An area with no verses: none either.
  assert.equal(versesSection(ix, null, "idea", "idea-0a1b02", "x"), "");
  assert.equal(versesSection(ix, mineOf(), "area", "area-a1c3e5", "x"), "");
});

test("the Verses tab: memorize, shared verses first, filters and search", () => {
  const mine = mineOf();
  assert.equal(defaultFilter(ix, mine), "shared");
  const home = renderVerses(parseHash("#verses"), ix, mine, { filter: "shared" });
  assert.equal(home.match(/<h2 [^>]*data-focus/g)?.length, 1);
  assert.match(home, /Tap Memorize on a verse/);
  assert.match(home, /Psalm 46:10/);
  assert.doesNotMatch(home, /Matthew 11:28/, "not shared, so not under Shared");
  assert.match(renderVerses(parseHash("#verses"), ix, mine, { filter: "all" }), /Matthew 11:28/);
  assert.match(renderVerses(parseHash("#verses"), ix, mine, { filter: "kept" }), /None of yours yet/);
  const due = newCard("psalm 46:10", "Psalm 46:10");
  assert.match(renderVerses(parseHash("#verses"), ix, mineOf({ cards: [due] }), { filter: "all" }), /1 verse to review today/);
  // Nothing at all: a hint, no filters.
  const empty = renderVerses(parseHash("#verses"), null, mineOf(), { filter: "all" });
  assert.match(empty, /No verses yet/);
});

test("a verse's page shows where it ties in, and the review hides the words", () => {
  const page = renderVerses(parseHash("#verses/verse/psalm%2046%3A10"), ix, mineOf(), {});
  assert.match(page, /Where it ties in <span class="count">3<\/span>/);
  assert.match(page, /Read it in the NIV/);
  assert.match(page, /Words as suggested, not checked/);
  assert.match(renderVerses(parseHash("#verses/verse/nope"), ix, mineOf(), {}), /Not found/);
  const card = newCard("psalm 46:10", "Psalm 46:10");
  const mine = mineOf({ cards: [card] });
  const s = startSession([card]);
  const letters = renderVerses(parseHash("#verses/review"), ix, mine, { session: s, mode: "letters" });
  assert.match(letters, /1 of 1/);
  assert.match(letters, /class="verse-letters"/);
  assert.doesNotMatch(letters, /Placeholder line/, "the words stay hidden until shown");
  assert.match(renderVerses(parseHash("#verses/review"), ix, mine, { session: s, mode: "blank" }), /Say it from memory/);
  const shown = renderVerses(parseHash("#verses/review"), ix, mine, { session: { ...s, shown: true }, mode: "letters" });
  assert.match(shown, /Placeholder line/);
  assert.match(shown, /data-act="review-grade" data-id="got"/);
  assert.match(renderVerses(parseHash("#verses/review"), ix, mine, { session: answer({ ...s, shown: true }, true) }), /1 verse got right/);
  assert.match(renderVerses(parseHash("#verses/review"), ix, mine, { session: startSession([]) }), /Nothing to review today/);
});

test("the demo verses carry placeholder words only (no Bible text in the public repo)", () => {
  for (const v of ix.verses) assert.match(v.text, /placeholder/i, v.reference);
  assert.match(ix.versesNotice, /placeholder/i);
});

test("the Mine export lists the verses the owner kept, with their own words only", async () => {
  const { buildExport, toMarkdown } = await import("../export.js");
  const stores = {
    notes: [], myIdeas: [],
    verseTies: [tieRecord("psalm 46:10", "idea", "idea-0a1b02", "kept", "Psalm 46:10"), tieRecord("matthew 11:28", "idea", "idea-0a1b02", "rejected", "Matthew 11:28")],
    verseCards: [newCard("psalm 46:10", "Psalm 46:10", new Date(2026, 10, 30))],
  };
  const e = buildExport(stores, ix, new Date(2026, 10, 30));
  assert.deepEqual(e.verses.map((v) => v.reference), ["Psalm 46:10"]);
  assert.equal(e.verses[0].words, null, "the suggested words are not the owner's");
  assert.deepEqual(e.verses[0].ties.map((t) => [t.id, t.choice]), [["idea-0a1b02", "kept"]]);
  assert.equal(e.verses[0].memorizing.due, "2026-11-30");
  const md = toMarkdown(e);
  assert.match(md, /## My verses/);
  assert.match(md, /Kept for idea `idea-0a1b02`/);
});

test("with Bible verses off, no verse section shows on pages and Today has no review link", async () => {
  const { todayPage } = await import("../today-view.js");
  const off = { ...mineOf({ cards: [newCard("psalm 46:10", "Psalm 46:10")] }), versesOn: false };
  assert.equal(versesSection(ix, off, "idea", "idea-0a1b02", "Rest"), "");
  assert.doesNotMatch(renderExplore(parseHash("#explore/idea/idea-0a1b02"), ix, "", off), /verses-take/);
  const on = { ...off, versesOn: true };
  assert.match(renderExplore(parseHash("#explore/idea/idea-0a1b02"), ix, "", on), /verses-take/);
  const day = { id: "2026-11-30", ideaId: "idea-0a1b02", reason: "fresh", shown: ["idea-0a1b02"] };
  const withDays = (m) => ({ ...m, days: [], day: () => null, marks: [], visits: [], mark: () => null, visit: () => null });
  assert.doesNotMatch(todayPage(ix, withDays(off), day, [], "2026-11-30"), /to review today/);
  assert.match(todayPage(ix, withDays(on), day, [], "2026-11-30"), /to review today/);
});

// Verses (wave 5): Bible verses (NIV) tied to themes and ideas. Pure
// functions (no DOM, no IndexedDB), so they run under `node --test`.
//
// Two halves, kept apart like everything else in tane:
// - Suggestions come from the library (furikaeri's export, read-only):
//   verses[{ id, reference, text, textSource: "model", targets[{ target, why }] }]
//   and versesNotice (the NIV copyright notice). The words are the model's,
//   never checked against a Bible: every reference links to Bible Gateway (NIV).
// - The owner's choices live in owner stores (synced, backed up):
//   verseTies  { id: "<ref key>|<type>:<itemId>", ref, type, itemId, choice: "kept" | "rejected" | "added", reference }
//              one record per verse and item, so two phones never undo each
//              other's choices; "added" is a verse the owner tied there themself.
//   myVerses   { id: <ref key>, reference, text, createdAt }: a verse the owner
//              added, or their own words for a suggested one (checked against
//              their Bible). Their words win over the model's.
//   verseCards { id: <ref key>, ... } memorization (memorize.js).
// A verse is known by its normalized reference (refKey), so a suggestion and
// the same verse added by hand are one verse.
import { hrefFor } from "./router.js";

export const TIE_TYPES = ["area", "theme", "idea"];
export const CHOICES = ["kept", "rejected", "added"];

// The 66 books as the NIV names them.
export const BOOKS = ["Genesis", "Exodus", "Leviticus", "Numbers", "Deuteronomy", "Joshua", "Judges", "Ruth", "1 Samuel", "2 Samuel", "1 Kings", "2 Kings", "1 Chronicles", "2 Chronicles", "Ezra", "Nehemiah", "Esther", "Job", "Psalm", "Proverbs", "Ecclesiastes", "Song of Songs", "Isaiah", "Jeremiah", "Lamentations", "Ezekiel", "Daniel", "Hosea", "Joel", "Amos", "Obadiah", "Jonah", "Micah", "Nahum", "Habakkuk", "Zephaniah", "Haggai", "Zechariah", "Malachi",
  "Matthew", "Mark", "Luke", "John", "Acts", "Romans", "1 Corinthians", "2 Corinthians", "Galatians", "Ephesians", "Philippians", "Colossians", "1 Thessalonians", "2 Thessalonians", "1 Timothy", "2 Timothy", "Titus", "Philemon", "Hebrews", "James", "1 Peter", "2 Peter", "1 John", "2 John", "3 John", "Jude", "Revelation"];

const compact = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const BY_COMPACT = new Map(BOOKS.map((b) => [compact(b), b]));
// Short forms a prefix cannot settle (or settles wrong).
const ALIASES = {
  ps: "Psalm", psa: "Psalm", psalms: "Psalm", pss: "Psalm",
  songofsolomon: "Song of Songs", song: "Song of Songs", sos: "Song of Songs", canticles: "Song of Songs",
  jn: "John", jhn: "John", mk: "Mark", mrk: "Mark", lk: "Luke", mt: "Matthew",
  jdg: "Judges", judg: "Judges", phil: "Philippians", php: "Philippians", phlm: "Philemon", philem: "Philemon",
  revelations: "Revelation", jas: "James", jm: "James", ez: "Ezekiel", dt: "Deuteronomy", nm: "Numbers",
};
const ORDINAL = { first: "1", second: "2", third: "3", i: "1", ii: "2", iii: "3", "1st": "1", "2nd": "2", "3rd": "3" };

// "prov 3:5-6" -> "Proverbs 3:5-6"; "" when it is not a book with a chapter.
// Accepts "Book C", "Book C:V", "Book C:V-V", "Book C:V-C:V", common short
// forms ("Ps", "1 Cor", "Jn") and "I"/"II"/"1st" before a book.
export function normalizeReference(input) {
  const s = String(input ?? "").replace(/[–—]/g, "-").replace(/\s+/g, " ").trim();
  const m = s.match(/^((?:(?:[1-3]|i{1,3}|1st|2nd|3rd|first|second|third)\s*)?[A-Za-z][A-Za-z .]*?)\.?\s*(\d+)(?:\s*:\s*(\d+)(?:\s*-\s*(\d+)(?:\s*:\s*(\d+))?)?)?$/i);
  if (!m) return "";
  const book = bookName(m[1]);
  if (!book) return "";
  const [, , ch, v1, a, b] = m;
  const n = (x) => String(Number(x));
  if (Number(ch) < 1) return "";
  let out = `${book} ${n(ch)}`;
  if (v1) {
    out += `:${n(v1)}`;
    if (a && b) out += Number(a) === Number(ch) ? `-${n(b)}` : `-${n(a)}:${n(b)}`;
    else if (a && Number(a) !== Number(v1)) out += `-${n(a)}`;
  }
  return out;
}

function bookName(raw) {
  const words = raw.trim().replace(/\./g, " ").split(/\s+/).filter(Boolean);
  if (ORDINAL[words[0]?.toLowerCase()] && words.length > 1) words[0] = ORDINAL[words[0].toLowerCase()];
  const key = compact(words.join(" ")).replace(/^(1st|2nd|3rd)/, (x) => x[0]);
  if (!key) return "";
  if (BY_COMPACT.has(key)) return BY_COMPACT.get(key);
  if (ALIASES[key]) return ALIASES[key];
  const num = key.match(/^[1-3]/)?.[0] ?? "";
  const rest = key.slice(num.length);
  if (ALIASES[rest] && num) { const b = `${num} ${ALIASES[rest]}`; return BY_COMPACT.has(compact(b)) ? b : ""; }
  if (rest.length < 2) return "";
  const hits = BOOKS.filter((b) => { const c = compact(b); return num ? c.startsWith(num) && c.slice(1).startsWith(rest) : !/^[1-3]/.test(c) && c.startsWith(rest); });
  return hits.length === 1 ? hits[0] : "";
}

// The key a verse is known by: its normalized reference, lowercased (or the
// trimmed text when it does not parse, so an odd reference still has one key).
export function refKey(reference) {
  const n = normalizeReference(reference) || String(reference ?? "").replace(/\s+/g, " ").trim();
  return n.toLowerCase();
}

// Where to read (and check) a verse in the NIV.
export const gatewayUrl = (reference) => `https://www.biblegateway.com/passage/?search=${encodeURIComponent(reference)}&version=NIV`;

export const verseHref = (key) => `#verses/verse/${encodeURIComponent(key)}`;
export const tieId = (ref, type, itemId) => `${ref}|${type}:${itemId}`;

// reference: the verse's reference as shown, so a tie still names its verse
// when the library no longer suggests it.
export function tieRecord(ref, type, itemId, choice, reference = "") {
  return { id: tieId(ref, type, itemId), ref, type, itemId, choice, reference };
}

// A verse the owner adds, or { error } with a message fit to show.
export function newVerse(reference, text = "", now = new Date()) {
  const r = normalizeReference(reference);
  if (!String(reference ?? "").trim()) return { error: "Type the reference, like John 3:16." };
  if (!r) return { error: `“${String(reference).trim()}” is not a reference tane knows. Try a book, chapter and verse, like Proverbs 3:5-6.` };
  return { record: { id: refKey(r), reference: r, text: cleanText(text), createdAt: now.toISOString() } };
}

export const cleanText = (s) => String(s ?? "").replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim().slice(0, 2000);

// What a tie points at: { type, id, title, href, missing }.
export function resolveTarget(ix, type, id) {
  const title = type === "idea" ? ix?.idea(id)?.claim : type === "theme" ? ix?.theme(id)?.name : type === "area" ? ix?.area(id)?.name : null;
  if (!title) return { type, id, title: "No longer in the library", href: null, missing: true };
  return { type, id, title, href: hrefFor(type, id), missing: false, retired: type === "idea" && ix.idea(id).status === "retired" };
}

// Every verse, library and the owner's own, joined by reference:
// [{ key, reference, text, textSource: "model" | "you" | "", libraryId,
//    own (myVerses record or null), card (or null),
//    ties: [{ type, id, why, suggested, choice }]   every tie, rejected ones too
//    targets: the ties that count (not rejected)
//    kept: the owner kept or added it somewhere (or has a card, own words, or added it by hand)
//    shared: it ties two or more themes or ideas together }]
// mine: { myVerses, ties, cards } (records). Order: the library's, then the owner's.
export function allVerses(ix, mine = {}) {
  const own = new Map((mine.myVerses ?? []).map((v) => [v.id, v]));
  const cards = new Map((mine.cards ?? []).map((c) => [c.id, c]));
  const tiesBy = new Map();
  for (const t of mine.ties ?? []) {
    if (!CHOICES.includes(t.choice) || !TIE_TYPES.includes(t.type)) continue;
    const l = tiesBy.get(t.ref); if (l) l.push(t); else tiesBy.set(t.ref, [t]);
  }
  const out = new Map();
  for (const v of ix?.verses ?? []) {
    const key = refKey(v.reference);
    out.set(key, { key, reference: v.reference, modelText: v.text, libraryId: v.id, suggested: v.targets.map((t) => ({ type: t.type, id: t.target, why: t.why })) });
  }
  for (const key of new Set([...own.keys(), ...tiesBy.keys(), ...cards.keys()])) {
    if (!out.has(key)) out.set(key, { key, reference: own.get(key)?.reference || cards.get(key)?.reference || tiesBy.get(key)?.[0]?.reference || key, modelText: "", libraryId: null, suggested: [] });
  }
  const list = [];
  for (const v of out.values()) {
    const mineTies = tiesBy.get(v.key) ?? [];
    const choice = (type, id) => mineTies.find((t) => t.type === type && t.itemId === id)?.choice ?? "";
    const ties = v.suggested.map((s) => ({ ...s, suggested: true, choice: choice(s.type, s.id) }));
    for (const t of mineTies) {
      if (t.choice === "added" && !ties.some((x) => x.type === t.type && x.id === t.itemId)) ties.push({ type: t.type, id: t.itemId, why: "", suggested: false, choice: "added" });
    }
    const o = own.get(v.key) ?? null;
    const text = o?.text || v.modelText || "";
    const targets = ties.filter((t) => t.choice !== "rejected");
    const card = cards.get(v.key) ?? null;
    if (!v.libraryId && !o && !card && !targets.length) continue;
    list.push({
      key: v.key, reference: o?.reference || v.reference, text, textSource: o?.text ? "you" : v.modelText ? "model" : "",
      libraryId: v.libraryId, own: o, card, ties, targets,
      kept: !!(o && (o.text || !v.libraryId)) || !!card || ties.some((t) => t.choice === "kept" || t.choice === "added"),
      shared: targets.length >= 2,
    });
  }
  return list;
}

// The verses on one area, theme or idea page: { suggested, kept, rejected }.
// suggested: library suggestions the owner has not decided on yet; kept: kept
// or added here; rejected: set aside here. Each entry: { verse, tie }.
export function versesFor(list, type, id) {
  const out = { suggested: [], kept: [], rejected: [] };
  for (const verse of list) {
    const tie = verse.ties.find((t) => t.type === type && t.id === id);
    if (!tie) continue;
    const bucket = tie.choice === "rejected" ? "rejected" : tie.choice ? "kept" : "suggested";
    out[bucket].push({ verse, tie });
  }
  return out;
}

// Verses shared by two or more themes or ideas, most ties first.
export function sharedVerses(list) {
  return list.filter((v) => v.shared).sort((a, b) => b.targets.length - a.targets.length || a.reference.localeCompare(b.reference, undefined, { numeric: true }));
}

// The Verses tab's filters.
export const VERSE_FILTERS = { shared: "Shared", kept: "Yours", all: "All" };

export function filterVerses(list, filter) {
  if (filter === "kept") return list.filter((v) => v.kept);
  if (filter === "shared") return sharedVerses(list);
  return list;
}

// Search the verses by reference, words, or the names of what they tie to.
export function searchVerses(list, query, ix) {
  const q = String(query ?? "").trim().toLowerCase();
  if (!q) return list;
  return list.filter((v) => [v.reference, v.text, ...v.targets.map((t) => resolveTarget(ix, t.type, t.id).title)].some((s) => String(s).toLowerCase().includes(q)));
}

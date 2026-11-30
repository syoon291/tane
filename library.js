// The source library: ideas extracted from saved videos, written by
// furikaeri's export to library/latest.json in tane-data. The app only reads
// it. parseLibrary checks and normalizes a file; buildIndex joins its flat
// arrays by id for the Explore screens. Pure functions (no DOM, no
// IndexedDB), so they run under `node --test` as well as in the browser.
//
// Shape (schema "tane-library", v 1). Arrays are flat, joined by stable ids,
// and array order is display order. Unknown extra fields are ignored.
//   areas   [{ id, name, summary }]
//   themes  [{ id, areaId, name, summary, folder? }]
//   ideas   [{ id, themeId, claim, detail?, videoIds, prompts: [{ id, text }], status: "active" | "retired" }]
//   videos  [{ id, title, creator, url, summary, keyIdeas: [string], quotes: [{ id, text }] }]
//   links   [{ from, to, kind: "supports" | "contradicts" | "extends", why }]
//   threads [{ id, title?, question, ideaIds }]
//   core    [{ id, belief, ideaIds }]
//   perspectives [{ id, target, verdict: "holds up" | "mixed" | "push back", take, better?, question }]
//   discussions  [{ id, title, sides: [idea ids], take, question }]
//   verses  [{ id, reference, text, text_source: "model", targets: [{ target, why }] }]
//   verses_notice  the NIV copyright notice, shown wherever verses appear
//   sounds  [{ target, tracks: [{ track, artist, count }] }]  the songs most used
//           in the videos behind an area or theme (up to 5, most used first)
// perspectives and discussions are Claude's take (written ahead of time on the
// computer, never in the app): a third voice, read-only like the rest. verses
// are suggestions from the same export (verses.js has the owner's side).

import { normalizeReference, refKey } from "./verses.js";

export const SCHEMA = "tane-library";
export const VERSION = 1;
export const LINK_KINDS = ["supports", "contradicts", "extends"];
export const VERDICTS = ["holds up", "mixed", "push back"];

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v) => (typeof v === "string" ? v.trim() : "");
const id = (v) => (typeof v === "string" && v.trim() !== "" ? v.trim() : typeof v === "number" && Number.isFinite(v) ? String(v) : "");
const ids = (v) => (Array.isArray(v) ? v.map(id).filter(Boolean) : []);
// Only plain https links are ever turned into an href (never javascript: or data:).
const httpsUrl = (v) => {
  const s = str(v);
  if (!/^https:\/\//i.test(s)) return "";
  try { return new URL(s).protocol === "https:" ? s : ""; } catch { return ""; }
};

// Keeps the first item per id; an item without an id (or not an object) is skipped and counted.
function cleanList(list, make, counter) {
  const out = [], seen = new Set();
  for (const raw of Array.isArray(list) ? list : []) {
    const item = isObj(raw) ? make(raw) : null;
    if (!item || (item.id !== undefined && (!item.id || seen.has(item.id)))) { counter.skipped++; continue; }
    if (item.id !== undefined) seen.add(item.id);
    out.push(item);
  }
  return out;
}

// Returns { ok: true, library, skipped } or { ok: false, error } with a message fit to show.
// `input` is the file's text or an already parsed value.
export function parseLibrary(input) {
  let data = input;
  if (typeof input === "string") {
    try { data = JSON.parse(input); }
    catch { return { ok: false, error: "The library file is not valid JSON." }; }
  }
  if (!isObj(data)) return { ok: false, error: "The library file is not a tane library." };
  if (data.schema !== SCHEMA) return { ok: false, error: `The library file is not a tane library (schema is ${JSON.stringify(data.schema ?? null)}, expected "${SCHEMA}").` };
  if (!Number.isInteger(data.v)) return { ok: false, error: "The library file has no valid version (v)." };
  if (data.v > VERSION) return { ok: false, error: `The library file is version ${data.v}, newer than this app reads (${VERSION}). Update the app: reload it while online.` };
  if (data.v !== VERSION) return { ok: false, error: `The library file is version ${data.v}; this app reads version ${VERSION}.` };
  for (const k of ["areas", "themes", "ideas", "videos"]) {
    if (!Array.isArray(data[k])) return { ok: false, error: `The library file has no "${k}" list.` };
  }
  for (const k of ["links", "threads", "core", "perspectives", "discussions", "verses", "sounds"]) {
    if (data[k] !== undefined && !Array.isArray(data[k])) return { ok: false, error: `The library file's "${k}" is not a list.` };
  }

  const c = { skipped: 0 };
  const library = {
    schema: SCHEMA,
    v: VERSION,
    generatedAt: str(data.generatedAt),
    areas: cleanList(data.areas, (a) => ({ id: id(a.id), name: str(a.name) || "Untitled area", summary: str(a.summary) }), c),
    themes: cleanList(data.themes, (t) => ({ id: id(t.id), areaId: id(t.areaId), name: str(t.name) || "Untitled theme", summary: str(t.summary), folder: str(t.folder) }), c),
    ideas: cleanList(data.ideas, (i) => {
      const claim = str(i.claim);
      if (!claim) return null;
      return {
        id: id(i.id), themeId: id(i.themeId), claim, detail: str(i.detail),
        videoIds: ids(i.videoIds),
        prompts: cleanList(i.prompts, (p) => (str(p.text) ? { id: id(p.id), text: str(p.text) } : null), c),
        status: i.status === "retired" ? "retired" : "active",
      };
    }, c),
    videos: cleanList(data.videos, (v) => ({
      id: id(v.id), title: str(v.title), creator: str(v.creator), url: httpsUrl(v.url), summary: str(v.summary),
      keyIdeas: Array.isArray(v.keyIdeas) ? v.keyIdeas.map(str).filter(Boolean) : [],
      quotes: cleanList(v.quotes, (q) => (str(q.text) ? { id: id(q.id), text: str(q.text) } : null), c),
    }), c),
    links: cleanList(data.links, (l) => (LINK_KINDS.includes(l.kind) && id(l.from) && id(l.to) && id(l.from) !== id(l.to)
      ? { from: id(l.from), to: id(l.to), kind: l.kind, why: str(l.why) } : null), c),
    threads: cleanList(data.threads, (t) => (str(t.question) ? { id: id(t.id), title: str(t.title), question: str(t.question), ideaIds: ids(t.ideaIds) } : null), c),
    core: cleanList(data.core, (b) => (str(b.belief) ? { id: id(b.id), belief: str(b.belief), ideaIds: ids(b.ideaIds) } : null), c),
    // A take without text or a target is skipped; an unknown verdict is dropped, the take kept.
    perspectives: cleanList(data.perspectives, (p) => (str(p.take) && id(p.target) ? {
      id: id(p.id), target: id(p.target), verdict: VERDICTS.includes(p.verdict) ? p.verdict : "",
      take: str(p.take), better: str(p.better), question: str(p.question),
    } : null), c),
    discussions: cleanList(data.discussions, (d) => (str(d.take) && str(d.title) ? {
      id: id(d.id), title: str(d.title), sides: ids(d.sides), take: str(d.take), question: str(d.question),
    } : null), c),
    // A verse needs a reference; its targets are kept once each, in order.
    verses: cleanList(data.verses, (v) => {
      const reference = normalizeReference(v.reference) || str(v.reference);
      if (!reference) return null;
      const seen = new Set();
      const targets = (Array.isArray(v.targets) ? v.targets : []).filter(isObj).map((t) => ({ target: id(t.target), why: str(t.why) }))
        .filter((t) => t.target && !seen.has(t.target) && seen.add(t.target));
      return { id: id(v.id) || `verse-${refKey(reference)}`, reference, text: str(v.text), textSource: str(v.text_source) || "model", targets };
    }, c),
    versesNotice: str(data.verses_notice),
    // Sounds: a target and its named tracks (up to 5, in order); a track
    // without a name or a whole count of videos is dropped, and so is a target
    // left with none.
    sounds: cleanList(data.sounds, (x) => {
      const tracks = (Array.isArray(x.tracks) ? x.tracks : []).filter(isObj)
        .map((t) => ({ track: str(t.track), artist: str(t.artist), count: Number.isInteger(t.count) && t.count > 0 ? t.count : 0 }))
        .filter((t) => t.track && t.count).slice(0, 5);
      return id(x.target) && tracks.length ? { target: id(x.target), tracks } : null;
    }, c),
  };
  return { ok: true, library, skipped: c.skipped };
}

const push = (map, key, value) => { const l = map.get(key); if (l) l.push(value); else map.set(key, [value]); };

// Joins a parsed library by id. Dangling references (a theme's area, an
// idea's videos, a link's ends, a thread's ideas) are dropped, never fatal.
// Retired ideas are left out of every list but still open by id.
export function buildIndex(library) {
  const area = new Map(library.areas.map((a) => [a.id, a]));
  const theme = new Map(), idea = new Map(), video = new Map(library.videos.map((v) => [v.id, v]));
  const themesByArea = new Map(), ideasByTheme = new Map();
  for (const t of library.themes) {
    if (!area.has(t.areaId)) continue;
    theme.set(t.id, t);
    push(themesByArea, t.areaId, t);
  }
  for (const i of library.ideas) {
    // An idea keeps only the videos that exist, in order, without repeats.
    const full = { ...i, videoIds: [...new Set(i.videoIds.filter((v) => video.has(v)))] };
    // A retired idea may point to a theme that is gone: it still opens by id.
    if (full.status !== "retired" && !theme.has(full.themeId)) continue;
    idea.set(full.id, full);
    if (full.status === "active") push(ideasByTheme, full.themeId, full);
  }

  const linksByIdea = new Map();
  const linkSeen = new Set();
  for (const l of library.links) {
    if (!idea.has(l.from) || !idea.has(l.to)) continue;
    const key = `${l.from}|${l.to}|${l.kind}`;
    if (linkSeen.has(key)) continue;
    linkSeen.add(key);
    push(linksByIdea, l.from, { kind: l.kind, other: l.to, dir: "out", why: l.why });
    push(linksByIdea, l.to, { kind: l.kind, other: l.from, dir: "in", why: l.why });
  }

  const keepIdeas = (list) => list.map((x) => ({ ...x, ideaIds: [...new Set(x.ideaIds.filter((i) => idea.has(i)))] })).filter((x) => x.ideaIds.length);
  const threads = keepIdeas(library.threads), core = keepIdeas(library.core);
  const threadsByIdea = new Map(), coreByIdea = new Map();
  for (const t of threads) for (const i of t.ideaIds) push(threadsByIdea, i, t);
  for (const b of core) for (const i of b.ideaIds) push(coreByIdea, i, b);

  // Counts of active ideas and distinct videos behind them.
  const themeStats = new Map(), areaStats = new Map();
  for (const t of theme.values()) {
    const list = ideasByTheme.get(t.id) ?? [];
    themeStats.set(t.id, { ideas: list.length, videos: new Set(list.flatMap((i) => i.videoIds)).size });
  }
  const areas = library.areas;
  for (const a of areas) {
    const ts = themesByArea.get(a.id) ?? [];
    const list = ts.flatMap((t) => ideasByTheme.get(t.id) ?? []);
    areaStats.set(a.id, { themes: ts.length, ideas: list.length, videos: new Set(list.flatMap((i) => i.videoIds)).size });
  }
  const active = [...idea.values()].filter((i) => i.status === "active");
  // Quotes by id (with their video), and the ideas each video sits behind, so
  // a note linked to a video or a quote can open the idea page that shows it.
  const quote = new Map(), ideasByVideo = new Map();
  for (const v of library.videos) for (const q of v.quotes) if (q.id && !quote.has(q.id)) quote.set(q.id, { ...q, videoId: v.id });
  for (const i of idea.values()) for (const v of i.videoIds) push(ideasByVideo, v, i);

  // Claude's take: one per area, theme or idea (the first wins); a take on
  // something not in the library is dropped. A discussion keeps the sides that
  // exist and needs two of them.
  const perspective = new Map(), perspectiveByTarget = new Map();
  const typeOf = (k) => (area.has(k) ? "area" : theme.has(k) ? "theme" : idea.has(k) ? "idea" : "");
  for (const p of library.perspectives ?? []) {
    const type = typeOf(p.target);
    if (!type || perspectiveByTarget.has(p.target)) continue;
    const full = { ...p, type };
    perspective.set(p.id, full);
    perspectiveByTarget.set(p.target, full);
  }
  const discussions = (library.discussions ?? [])
    .map((d) => ({ ...d, sides: [...new Set(d.sides.filter((i) => idea.has(i)))] }))
    .filter((d) => d.sides.length >= 2);
  const discussion = new Map(discussions.map((d) => [d.id, d]));
  const discussionsByIdea = new Map();
  for (const d of discussions) for (const i of d.sides) push(discussionsByIdea, i, d);

  // Verses: each target typed (theme, idea or area); a target not in the
  // library is dropped, and a verse left with none goes away. The same
  // reference twice is one verse (the first text wins, the targets join).
  const verseByKey = new Map();
  for (const v of library.verses ?? []) {
    const targets = v.targets.map((t) => ({ ...t, type: typeOf(t.target) })).filter((t) => t.type);
    const key = refKey(v.reference);
    const had = verseByKey.get(key);
    if (had) { for (const t of targets) if (!had.targets.some((x) => x.target === t.target)) had.targets.push(t); continue; }
    if (targets.length) verseByKey.set(key, { ...v, targets });
  }
  const verses = [...verseByKey.values()];
  const versesByTarget = new Map();
  for (const v of verses) for (const t of v.targets) push(versesByTarget, t.target, { verse: v, why: t.why });

  // Sounds: one list per area or theme (the first wins); others are dropped.
  const soundsByTarget = new Map();
  for (const x of library.sounds ?? []) {
    const type = typeOf(x.target);
    if ((type === "area" || type === "theme") && !soundsByTarget.has(x.target)) soundsByTarget.set(x.target, x.tracks);
  }

  return {
    generatedAt: library.generatedAt,
    areas,
    area: (k) => area.get(k) ?? null,
    theme: (k) => theme.get(k) ?? null,
    idea: (k) => idea.get(k) ?? null,
    video: (k) => video.get(k) ?? null,
    quote: (k) => quote.get(k) ?? null,
    ideasOfVideo: (videoId) => ideasByVideo.get(videoId) ?? [],
    activeIdeas: () => active,
    themes: () => [...theme.values()],
    themesOf: (areaId) => themesByArea.get(areaId) ?? [],
    ideasOf: (themeId) => ideasByTheme.get(themeId) ?? [],
    videosOf: (ideaId) => (idea.get(ideaId)?.videoIds ?? []).map((v) => video.get(v)),
    linksOf: (ideaId) => linksByIdea.get(ideaId) ?? [],
    threadsOf: (ideaId) => threadsByIdea.get(ideaId) ?? [],
    coreOf: (ideaId) => coreByIdea.get(ideaId) ?? [],
    perspective: (k) => perspective.get(k) ?? null,
    perspectiveOf: (targetId) => perspectiveByTarget.get(targetId) ?? null,
    discussions,
    discussion: (k) => discussion.get(k) ?? null,
    discussionsOf: (ideaId) => discussionsByIdea.get(ideaId) ?? [],
    verses,
    verseByKey: (key) => verseByKey.get(key) ?? null,
    versesOf: (targetId) => versesByTarget.get(targetId) ?? [],
    versesNotice: library.versesNotice ?? "",
    soundsOf: (targetId) => soundsByTarget.get(targetId) ?? [],
    // The saved-video folder a theme came from (for later filters).
    folderOf: (themeId) => theme.get(themeId)?.folder || "",
    ideaCount: (ideaId) => idea.get(ideaId)?.videoIds.length ?? 0,
    themeStats: (k) => themeStats.get(k) ?? { ideas: 0, videos: 0 },
    areaStats: (k) => areaStats.get(k) ?? { themes: 0, ideas: 0, videos: 0 },
    // The theme and area an idea sits under, or nulls when its theme is gone (retired ideas).
    parentsOf: (ideaId) => {
      const t = theme.get(idea.get(ideaId)?.themeId) ?? null;
      return { theme: t, area: t ? area.get(t.areaId) ?? null : null };
    },
    totals: { areas: areas.length, themes: theme.size, ideas: active.length, videos: new Set(active.flatMap((i) => i.videoIds)).size, threads: threads.length, core: core.length, perspectives: perspective.size, discussions: discussions.length, verses: verses.length },
  };
}

// "1 idea", "3 ideas".
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

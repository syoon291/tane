// App shell: boots the store, picks the library to show (the demo with
// ?demo=1, else the copy cached from tane-data), routes by URL hash and
// renders #view: Today (the day's idea), Explore (source content), Verses
// (verses tied to themes and ideas, and memorizing them) or Mine (the
// owner's own). The Data
// sheet lives in data-view.js, the note sheet in note-sheet.js, the owner's
// store and its sync in mine-store.js, the account (sign-in and its sync,
// once accounts are set up) in account-view.js.
import { $, esc, when, announce, downloadFile, keepOpenerFocus } from "./ui.js";
import { get, put, getDevice, getMeta } from "./db.js";
import { parseLibrary, buildIndex, plural } from "./library.js";
import { parseHash } from "./router.js";
import { renderExplore, sourceResults } from "./explore-view.js";
import { REPO, LIBRARY_PATH, fetchLibrary, reloadDue, SyncError } from "./sync.js";
import { initDataSheet, openDataSheet, TOKEN_STEPS } from "./data-view.js";
import { renderMine, mineResults } from "./mine-view.js";
import { createMine } from "./mine-store.js";
import { contextFor, replyLinks, isTakeType } from "./notes.js";
import { initNoteSheet, openNewNote, editNote, editIdea } from "./note-sheet.js";
import { buildExport, toMarkdown, exportFileName } from "./export.js";
import { parentOf, barLabel } from "./nav.js";
import { readFolds, writeFolds, setFolds, FOLD_KEY } from "./collapse.js";
import { routeItem, resolveItem, markId, saveScroll, scrollOf, SCROLL_KEY } from "./progress.js";
import { todayPage } from "./today-view.js";
import { dayKey, pickToday, dayRecord, dayValid } from "./today.js";
import { appLink } from "./widget.js";
import { initCollectSheet, openCollect } from "./collect-sheet.js";
import { TYPE_WORD, NOT_COLLECTED } from "./collections.js";
import { renderVerses, versesResults, defaultFilter, versesOf } from "./verses-view.js";
import { initVerseSheet, openVerseSheet } from "./verse-sheet.js";
import { startSession, answer, isRetry, MODES } from "./memorize.js";
import { initMusicSheet, openMusicSheet } from "./music-sheet.js";
import { initPlayer, play, closePlayer } from "./player.js";
import { accountAutoSync, acceptSignInLink, isSignInHash, accountError, accountLinked, accountOther, loadAccountStatus } from "./account-view.js";

// The email sign-in link lands here with the tokens in the URL hash: take
// them out of the address bar (and history) before anything else runs.
const signInHash = isSignInHash(location.hash) ? location.hash : "";
if (signInHash) history.replaceState(null, "", `${location.pathname}${location.search}`);

const view = $("#view");
const TOKEN = "githubToken";

// demo: the demo library is showing (never written to the store).
// record: the cached library record from tane-data ({ id, data, loadedAt, source }).
const state = { demo: false, linked: false, record: null, index: null, lastError: "", loading: false, failed: "", sourceQuery: "", mineQuery: "", mineFilter: "all" };
// The owner's notes and own ideas (memory only in the demo). Set in boot().
let mine = createMine({ demo: true });
const openMine = () => createMine({ demo: state.demo, onChange: () => render(), widget: () => (state.index && !state.demo ? { ix: state.index, open: appLink(location) } : null) });
// The Explore map: Map or List (remembered on this device), and its filters
// (for this visit only).
const VIEW_KEY = "tane.exploreView";
const readView = () => { try { return localStorage.getItem(VIEW_KEY) === "list" ? "list" : "map"; } catch { return "map"; } };
// "Priority first" (list sorted, map emphasized) is remembered too.
const PRIO_KEY = "tane.priorityFirst";
const readPrio = () => { try { return localStorage.getItem(PRIO_KEY) === "1"; } catch { return false; } };
state.map = { view: readView(), show: "all", folder: "", collection: "", priorityFirst: readPrio() };
// Verses: the tab's filter and search (this visit), the review session (memory
// only: leaving mid-review just stops it) and the review's hint, remembered.
const MODE_KEY = "tane.verseMode";
const readMode = () => { try { return localStorage.getItem(MODE_KEY) === "blank" ? "blank" : "letters"; } catch { return "letters"; } };
state.verses = { filter: null, query: "", session: null, mode: readMode() };
// The Bible verses switch (Data sheet): off hides every verse feature (the
// tab, the sections on pages, Today's review link). Nothing is deleted.
// Remembered on this device; off until turned on.
const VERSES_ON_KEY = "tane.versesOn";
state.versesOn = (() => { try { return localStorage.getItem(VERSES_ON_KEY) === "1"; } catch { return false; } })();
// Collapsed entries and the collapsed "Your notes" section (collapse.js),
// remembered on this device; a Set, so a background re-render keeps them.
const storage = () => localStorage;
const folds = readFolds(storage);
// The owner's content as the views get it: the store's api plus the folds.
const mineApi = () => ({ ...mine.api(state.index), folds, versesOn: state.versesOn });
const reduceMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

function useLibrary(data) {
  const parsed = parseLibrary(data);
  if (!parsed.ok) { state.index = null; return parsed.error; }
  state.index = buildIndex(parsed.library);
  return "";
}

// Fetch library/latest.json, check it, and cache it. Never touches the demo.
async function loadFromRepo(token, gen) {
  const text = await fetchLibrary(token);
  if (gen !== generation) return null;
  const parsed = parseLibrary(text);
  if (!parsed.ok) throw new SyncError(`library/latest.json could not be used: ${parsed.error}`, "invalid");
  const record = { id: "current", data: parsed.library, loadedAt: new Date().toISOString(), source: `${REPO}/${LIBRARY_PATH}` };
  if (await getDevice(TOKEN, null) !== token || gen !== generation) return null;
  await put("library", record, mine.era);
  if (gen !== generation) return null;
  state.record = record;
  state.lastError = "";
  const index = buildIndex(parsed.library);
  if (!state.demo) state.index = index;
  return index;
}

// link/unlink bump `generation`; a reload started before then drops its result.
let generation = 0;
let inflight = null;
const STALE = { ok: false, message: "The link changed while loading; nothing was saved." };

async function doReload(gen) {
  state.loading = true;
  render();
  try {
    const token = await getDevice(TOKEN);
    if (!token) return { ok: false, message: "This device is not linked to tane-data." };
    const index = await loadFromRepo(token, gen);
    if (!index) return STALE;
    const n = index.totals.ideas;
    const message = `Library loaded: ${plural(n, "idea")}.`;
    announce(message);
    return { ok: true, message };
  } catch (err) {
    if (gen !== generation) return STALE;
    state.lastError = failMessage(err);
    return { ok: false, message: state.lastError };
  } finally {
    state.loading = false;
    render();
  }
}

const failMessage = (err) => err instanceof SyncError && err.code === "network" && state.record
  ? `${err.message} Showing the copy loaded ${when(state.record.loadedAt)}.`
  : err?.message || String(err);

const app = {
  state,
  // Link this device: keep the token once GitHub shows it the repo, then load the library.
  async link(token) {
    try { await mine.changeLink(token); }
    catch (err) { return { ok: false, message: err.message }; }
    const gen = ++generation;
    state.linked = true;
    await inflight; // a reload started with the old token finishes (and is dropped) first
    if (gen !== generation) return STALE;
    const out = await app.reload();
    if (gen !== generation) return STALE;
    mine.sync();
    return out.ok ? { ok: true, message: `Linked. ${out.message}` } : { ok: true, message: `Linked, but the library did not load: ${out.message}` };
  },
  // One reload at a time: a second call while one runs gets the same result. Never rejects.
  reload() {
    if (!inflight) inflight = doReload(generation).finally(() => { inflight = null; });
    return inflight;
  },
  async unlink() {
    await mine.changeLink(null);
    generation++;
    state.linked = false;
    state.lastError = "";
    render();
  },
  get mine() { return mine; },
  render: () => render(),
  beforeErase() {
    generation++;
    mine.cancelSync();
    state.linked = false;
  },
  // The Account section erased this phone (owner stores, library, tane-data link,
  // and device-local UI state such as collapsed ids and scroll positions).
  async erased() {
    generation++;
    mine.cancelSync();
    state.linked = false;
    state.record = null;
    state.index = null;
    state.lastError = "";
    state.sourceQuery = "";
    state.mineQuery = "";
    state.mineFilter = "all";
    state.map = { view: "map", show: "all", folder: "", collection: "", priorityFirst: false };
    state.verses = { filter: null, query: "", session: null, mode: "letters" };
    state.versesOn = false;
    folds.clear();
    closePlayer();
    // Quota-safe: removeItem never writes; wrapped so blocked storage never breaks erase.
    for (const k of [VIEW_KEY, PRIO_KEY, MODE_KEY, VERSES_ON_KEY, FOLD_KEY, SCROLL_KEY]) {
      try { localStorage.removeItem(k); } catch {}
    }
    // Only this tab's own completed erase can open a new data generation.
    mine = openMine();
    await mine.load();
    render();
  },
  setVersesOn: (on) => setVersesOn(on),
  index: () => state.index,
  toast,
};

// ---------- screens ----------

function welcome() {
  if (state.linked) {
    return `
      <h2 class="page-title" tabindex="-1" data-focus>Waiting for your library</h2>
      <div class="card stack">
        <p>This phone is linked to ${esc(REPO)}, but no library has loaded yet.</p>
        ${state.lastError ? `<p class="msg bad">${esc(state.lastError)}</p>` : ""}
        <button class="btn" type="button" data-act="reload"${state.loading ? " disabled" : ""}>Reload</button>
      </div>
      <p><a class="btn ghost" href="?demo=1#explore">Look around with demo ideas</a></p>`;
  }
  return `
    <h2 class="page-title" tabindex="-1" data-focus>Welcome to tane</h2>
    <p class="sub">Follow an idea back to the videos you saved, see how it connects to others, and write your own notes.</p>
    <p><a class="btn" href="?demo=1#explore">Look around with demo ideas</a></p>
    <div class="card stack welcome">
      <h3>Two steps to bring in your library</h3>
      <p><b>1. Make a token</b> on GitHub that can read your private repo tane-data:</p>
      ${TOKEN_STEPS.replace("paste it here", "paste it in step 2")}
      <p><b>2. Paste it</b> in the Data sheet. It stays on this phone.</p>
      <button class="btn" type="button" data-act="link">Paste the token</button>
    </div>`;
}

function sourceLine() {
  if (state.demo) return "Demo library: made-up ideas for trying the app.";
  if (!state.record) return "";
  return `From tane-data, loaded ${esc(when(state.record.loadedAt))}${state.loading ? " · reloading…" : ""}.`;
}

// The notes sync, in a line for the Mine tab (HTML).
function syncLine() {
  if (state.demo) return "Demo: what you write here is kept in memory only and is gone when you leave the demo.";
  if (accountOther()) return `<span class="bad">This phone's data belongs to another account and is not synced here.</span> <button class="link-btn" type="button" data-act="account-open">Open Account</button>`;
  const notes = notesLine();
  const failed = accountError();
  return failed ? `<span class="bad">Account sync failed: ${esc(failed)}</span> <button class="link-btn" type="button" data-act="account-open">Open Account</button> ${notes}` : notes;
}

function notesLine() {
  const st = mine.status;
  if (!st.linked) return accountLinked() ? "Saved on this phone and synced with your account once a day." : "Saved on this phone only. Link tane-data in the Data sheet to sync your notes.";
  if (st.syncing) return "Syncing with tane-data…";
  if (st.error) return `<span class="bad">Not synced: ${esc(st.error)}</span> <button class="link-btn" type="button" data-act="sync">Sync now</button>`;
  return st.syncedAt ? `Synced with tane-data ${esc(when(st.syncedAt))}.${st.pending ? " New changes go out shortly." : ""}` : "Not synced yet.";
}

function render() {
  clearTimeout(searchTimer);
  searchTimer = null;
  $("#demo-bar").hidden = !state.demo;
  // A re-render (a background reload or sync) keeps focus on the same link,
  // button or search box.
  const a = document.activeElement;
  const keep = a && view.contains(a) ? (a.id ? `#${CSS.escape(a.id)}` : a.getAttribute("href") ? `[href="${CSS.escape(a.getAttribute("href"))}"]` : a.dataset.act ? `[data-act="${CSS.escape(a.dataset.act)}"]${a.dataset.id ? `[data-id="${CSS.escape(a.dataset.id)}"]` : ""}` : a.hasAttribute("data-focus") ? "[data-focus]" : null) : null;
  const caret = a?.id === "mine-q" || a?.id === "verses-q" || a?.id === "source-q" ? a.selectionStart : null;
  // An opened "Claude's take" stays open through a re-render of the same page.
  const opened = new Set([...view.querySelectorAll("details[data-keep-open][open]")].map((d) => d.dataset.keepOpen));
  const route = parseHash(location.hash);
  const api = mineApi();
  if (state.failed) {
    view.innerHTML = `<h2 class="page-title" tabindex="-1" data-focus>tane could not open</h2><div class="card stack"><p>${esc(state.failed)}</p><button class="btn" type="button" data-act="retry">Try again</button></div>`;
  } else if (route.tab === "mine") {
    view.innerHTML = renderMine(route, state.index, api, { query: state.mineQuery, syncLine: syncLine(), filter: state.mineFilter });
  } else if (route.tab === "verses") {
    view.innerHTML = state.versesOn ? renderVerses(route, state.index, api, versesOpts(route, api)) : versesOffPage();
  } else if (!state.index) {
    view.innerHTML = welcome();
  } else if (route.tab === "today") {
    const t = todayDay();
    view.innerHTML = todayPage(state.index, api, t.day, api.days, t.key);
  } else {
    view.innerHTML = renderExplore(route, state.index, sourceLine(), api, state.map, state.sourceQuery);
  }
  for (const d of view.querySelectorAll("details[data-keep-open]")) if (opened.has(d.dataset.keepOpen)) d.open = true;
  $('.tabs a[data-tab="verses"]').hidden = !state.versesOn;
  for (const t of document.querySelectorAll(".tabs a")) {
    if (t.dataset.tab === route.tab) t.setAttribute("aria-current", "page"); else t.removeAttribute("aria-current");
  }
  $("#note-btn").hidden = !!state.failed;
  document.title = titleFor();
  updateNav(route);
  if (keep) {
    const el = view.querySelector(keep);
    el?.focus({ preventScroll: true });
    if (caret != null && el?.setSelectionRange) el.setSelectionRange(caret, caret);
  }
}

// ---------- the navigation bar ----------

// The back control (a real link to the parent level, or the brand at the top
// of a tab) and the compact title, which shows once the large title (the h2)
// scrolls under the bar.
function updateNav(route) {
  const p = state.failed ? null : parentOf(route, state.index);
  const back = $("#nav-back");
  back.hidden = !p;
  $("#nav-brand").hidden = !!p;
  if (p) {
    back.setAttribute("href", p.href);
    back.setAttribute("aria-label", `Back to ${p.label}`);
    $("#nav-back-label").textContent = p.label;
  }
  const h = view.querySelector("h2[data-focus]");
  $("#nav-title").textContent = barLabel(h?.textContent ?? "", 24);
  watchTitle(h);
}

let titleWatch = null;
let titleScroll = null;
function watchTitle(h) {
  const bar = $("#navbar");
  titleWatch?.disconnect();
  titleWatch = null;
  if (titleScroll) window.removeEventListener("scroll", titleScroll);
  titleScroll = null;
  if (!h) { bar.classList.remove("scrolled"); return; }
  if (!("IntersectionObserver" in window)) {
    // Older browsers: the same test on scroll (passive, one check per frame).
    let queued = false;
    const check = () => { queued = false; bar.classList.toggle("scrolled", h.getBoundingClientRect().bottom < bar.offsetHeight); };
    titleScroll = () => { if (!queued) { queued = true; requestAnimationFrame(check); } };
    window.addEventListener("scroll", titleScroll, { passive: true });
    check();
    return;
  }
  const top = bar.offsetHeight;
  titleWatch = new IntersectionObserver(([e]) => {
    bar.classList.toggle("scrolled", !e.isIntersecting && e.boundingClientRect.top < top);
  }, { rootMargin: `-${top}px 0px 0px 0px` });
  titleWatch.observe(h);
}

// Collapse or expand one of the owner's entries, the "Your notes" section, or
// (Mine) every entry shown. Remembered on the device; a re-render keeps focus
// on the same button.
function fold(keys, folded) {
  setFolds(folds, keys, folded);
  writeFolds(storage, folds);
  render();
}

let toastTimer = null;
function toast(text) {
  const t = $("#toast");
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2200);
}

function exportMine(kind) {
  const m = mine.api();
  const exp = buildExport({ notes: m.notes, myIdeas: m.ideas, collections: m.collections, collectionItems: m.members, myVerses: m.verseData.myVerses, verseTies: m.verseData.ties, verseCards: m.verseData.cards, ambiances: m.ambiances, songs: m.songs }, state.index);
  if (kind === "md") downloadFile(exportFileName("md"), toMarkdown(exp), "text/markdown");
  else downloadFile(exportFileName("json"), JSON.stringify(exp, null, 2), "application/json");
  toast("Export saved.");
}

function titleFor() {
  const h = view.querySelector("h2")?.textContent?.trim();
  return h && h !== "Areas" ? `${h.length > 50 ? `${h.slice(0, 49)}…` : h} · tane` : "tane";
}

// ---------- Today ----------

// The day's record: today's saved pick, or a new one, saved at once (quietly,
// like a visit) so it stays the same all day. key: today's local day.
function todayDay() {
  const key = dayKey();
  const saved = mine.api(state.index).day(key);
  if (dayValid(saved, state.index)) {
    // A day planned ahead for the widget is shown now: it counts as shown from here on.
    if (saved.planned) { const { planned, ...rec } = saved; mine.saveDay(rec); return { key, day: rec }; }
    return { key, day: saved };
  }
  return { key, day: nextDay(key, saved) };
}

// Pick the next idea for the day (the first, or "Another") and save it.
function nextDay(key, saved) {
  const api = mineApi();
  const pick = pickToday(state.index, api, api.days, key, { exclude: saved?.shown ?? [] });
  if (!pick) return null;
  const rec = dayRecord(saved, key, pick);
  mine.saveDay(rec);
  return rec;
}

function another() {
  const key = dayKey();
  const rec = nextDay(key, mine.api(state.index).day(key));
  render();
  if (rec) announce(`Another idea: ${barLabel(state.index.idea(rec.ideaId)?.claim ?? "", 80)}`);
}

// The idea Today shows, for a note written there.
const todayIdea = (route) => (route.tab === "today" ? mine.api(state.index).day(dayKey())?.ideaId ?? null : null);

// The "+" button: a note linked to whatever is on screen.
function quickNote() {
  const route = parseHash(location.hash);
  openNewNote(contextFor(route, state.index, todayIdea(route)));
}

// A note button on a page (an idea's video, quote or question; Write a note).
function noteOn(el) {
  const route = parseHash(location.hash);
  const { context } = contextFor(route, state.index, todayIdea(route));
  if (isTakeType(el.dataset.type)) { openNewNote({ links: replyLinks(state.index, el.dataset.type, el.dataset.id), context }); return; }
  openNewNote({ links: [{ type: el.dataset.type, to: el.dataset.id, kind: el.dataset.type === "myIdea" ? "builds on" : "about" }], context, promptId: el.dataset.prompt });
}

// ---------- progress: visits, Continue and scroll positions ----------

// Record an open of the item on screen (only one that exists), for Continue,
// Recent, Most visited and the "visited" mark. No re-render, no sync of its own.
function trackOpen(route) {
  const it = routeItem(route);
  if (!it || state.failed || !resolveItem(state.index, mine.api(state.index), it.kind, it.id)) return;
  mine.recordVisit(it.kind, it.id);
}

// Scroll positions, per item, on this device only (progress.js). Saved when
// leaving a page; restored when it is reopened from Continue, Recent or Most visited.
const scrollKey = (hash) => { const it = routeItem(parseHash(hash)); return it ? markId(it.kind, it.id) : null; };
let resumeHref = null;

// After navigating, start at the top (or, from Continue, where the owner left
// off) and move focus to the new heading so a screen reader reads the new page.
function navigated(e) {
  if (e?.oldURL != null) saveScroll(storage, scrollKey(new URL(e.oldURL).hash), window.scrollY);
  // Leaving the review ends it; the next one starts fresh.
  if (location.hash !== "#verses/review") state.verses.session = null;
  const commit = () => {
    render();
    const route = parseHash(location.hash);
    trackOpen(route);
    if (!reduceMotion()) view.querySelector(".map")?.classList.add("map-in");
    const resume = resumeHref && resumeHref === location.hash ? scrollOf(storage, scrollKey(location.hash)) : 0;
    resumeHref = null;
    window.scrollTo(0, resume);
    view.querySelector("[data-focus]")?.focus({ preventScroll: true });
  };
  if (typeof document.startViewTransition === "function" && !reduceMotion()) {
    const vt = document.startViewTransition(commit);
    vt.ready.catch(() => {});
    vt.finished.catch(() => {});
  } else {
    commit();
  }
}

// Covered and priority, set on a page or in My queue.
async function mark(el) {
  const { kind, id } = el.dataset;
  const name = resolveItem(state.index, mine.api(state.index), kind, id)?.title ?? "it";
  const short = barLabel(name, 40);
  if (el.dataset.act === "mark-covered") {
    const on = el.getAttribute("aria-pressed") !== "true";
    await mine.setMark(kind, id, { covered: on });
    announce(on ? `Marked covered: ${short}.` : `No longer covered: ${short}.`);
  } else {
    const p = Number(el.dataset.value) || 0;
    await mine.setMark(kind, id, { priority: p });
    announce(p ? `Priority ${p}: ${short}.` : `No priority: ${short}.`);
  }
}

// ---------- music ----------

// Play in the dock (player.js); one of the owner's songs also counts a play.
function playMusic(el) {
  if (!play({ kind: el.dataset.kind, spotifyId: el.dataset.sid }, el.dataset.label)) return;
  if (el.dataset.song) mine.playSong(el.dataset.song);
}

async function removeAmbiance(type, id) {
  await mine.removeAmbiance(type, id);
  toast("Ambiance removed.");
  announce("Ambiance removed.");
  view.querySelector(`[data-act="music-set"][data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
}

async function removeSong(key) {
  const s = mine.api().songs.find((x) => x.id === key);
  await mine.removeSong(key);
  toast("Song removed.");
  announce(`Removed ${s?.text ?? "the song"} from your songs.`);
  view.querySelector('[data-act="song-add"]')?.focus({ preventScroll: true });
}

// ---------- verses ----------

// A verses link while the switch is off: say so, and offer to turn it on.
function versesOffPage() {
  return `<h2 class="page-title" tabindex="-1" data-focus>Bible verses are off</h2>
    <p class="sub">Verses are hidden. Your kept verses and memorizing are still here; turning verses on shows them again.</p>
    <div class="btn-row"><button class="btn" type="button" data-act="verses-on">Turn on Bible verses</button><a class="btn ghost" href="#today">Back to Today</a></div>`;
}

function setVersesOn(on) {
  state.versesOn = !!on;
  try { localStorage.setItem(VERSES_ON_KEY, on ? "1" : "0"); } catch { /* this visit only */ }
  if (!on) state.verses.session = null;
  render();
  announce(on ? "Bible verses on: the Verses tab and verse sections are back." : "Bible verses off: verses are hidden. Nothing is deleted.");
}

// What the Verses screens get: the filter (Shared when a verse ties two
// things, else All), the search, and the review (a due review starts by itself).
function versesOpts(route, api) {
  const v = state.verses;
  if (!v.filter) v.filter = defaultFilter(state.index, api);
  if (route.level === "review" && !v.session) v.session = startSession(api.cards);
  return { filter: v.filter, query: v.query, session: v.session, mode: v.mode };
}

async function verseTie(el) {
  const { key, ref, type, id, choice } = el.dataset;
  await mine.setTie(key, ref, type, id, choice || null);
  announce(choice === "kept" ? `Kept ${ref}.` : choice === "rejected" ? `Set aside ${ref}.` : `Undone: ${ref}.`);
  // The verse may have moved to another list (a set-aside one into a closed
  // fold): keep focus on its button when it shows, else on the section.
  const shown = (el) => el && !el.closest("details:not([open])");
  const same = [...view.querySelectorAll(`[data-act="verse-tie"][data-key="${CSS.escape(key)}"][data-id="${CSS.escape(id)}"]`)].find(shown);
  (same ?? view.querySelector(".verse-aside summary") ?? view.querySelector(".verses-take summary") ?? view.querySelector("[data-focus]"))?.focus({ preventScroll: true });
}

async function verseCard(el) {
  const { key, ref } = el.dataset;
  const on = el.getAttribute("aria-pressed") !== "true";
  if (!on && !confirm(`Stop memorizing ${ref}? Its progress goes with it.`)) return;
  await mine.setCard(key, ref, on);
  announce(on ? `Memorizing ${ref}: it is in today's review.` : `Stopped memorizing ${ref}.`);
}

async function deleteVerse(key) {
  const v = versesOf(state.index, mineApi()).find((x) => x.key === key);
  if (!v || !confirm(`Delete ${v.reference}, the places you tied it and its memorizing?`)) return;
  await mine.deleteVerse(key);
  toast("Verse deleted.");
  location.hash = "#verses";
}

async function saveWords(form) {
  const out = await mine.setVerseWords(form.dataset.key, form.dataset.ref, $("#verse-words-text").value);
  const msg = $("#verse-words-msg");
  const text = out.record?.text ? "Saved your words." : "Back to the suggested words.";
  toast(text);
  announce(text);
  if (msg) { msg.textContent = text; msg.className = "msg good"; }
}

// Start a review: "due" (today's), "all" (practise every card, nothing
// moves) or one verse's key (practise just it).
function startReview(what) {
  const cards = mine.api().cards;
  if (what === "due") state.verses.session = startSession(cards);
  else if (what === "all") state.verses.session = startSession(cards, { practice: true });
  else state.verses.session = { ...startSession([], { practice: true }), ids: [what] };
  if (location.hash === "#verses/review") { render(); focusReview("#review-ref"); } else location.hash = "#verses/review";
}

function focusReview(sel) {
  (view.querySelector(sel) ?? view.querySelector("[data-focus]"))?.focus({ preventScroll: true });
}

function showVerse() {
  const s = state.verses.session;
  if (!s) return;
  state.verses.session = { ...s, shown: true };
  render();
  focusReview("#review-words");
}

async function gradeVerse(got) {
  const s = state.verses.session;
  if (!s || s.at >= s.ids.length) return;
  const key = s.ids[s.at];
  // Practice and a second try in the same review move nothing.
  state.verses.session = answer(s, got);
  if (!s.practice && !isRetry(s)) await mine.gradeCard(key, got);
  render(); // also when the card is gone (deleted on another phone), so the review moves on
  focusReview(state.verses.session.at >= state.verses.session.ids.length ? "#done-h" : "#review-ref");
}

function setVerseMode(mode) {
  if (!MODES[mode]) return;
  state.verses.mode = mode;
  try { localStorage.setItem(MODE_KEY, mode); } catch { /* this visit only */ }
  render();
  announce(`Hint: ${MODES[mode]}.`);
}

// ---------- collections ----------

async function uncollect(el) {
  const { col, type, id } = el.dataset;
  const c = mine.api().collection(col);
  await mine.setCollected(col, type, id, false);
  announce(`Taken out of ${c?.name ?? "the collection"}.`);
  // The row is gone: focus the next Remove button, or the page title.
  (view.querySelector('[data-act="uncollect"]') ?? view.querySelector("[data-focus]"))?.focus({ preventScroll: true });
}

async function deleteCollection(id) {
  const c = mine.api().collection(id);
  if (!c || !confirm(`Delete the collection “${c.name}”? Everything in it stays where it is.`)) return;
  await mine.deleteCollection(id);
  if (state.map.collection === id) state.map.collection = "";
  toast("Collection deleted.");
  announce(`Deleted the collection ${c.name}.`);
  location.hash = "#mine";
}

async function renameCollection(form) {
  const out = await mine.renameCollection(form.dataset.id, $("#col-rename-name").value);
  const msg = $("#col-rename-msg");
  if (out.error) { if (msg) { msg.textContent = out.error; msg.className = "msg bad"; } return; }
  toast("Renamed.");
  announce(`Renamed to ${out.record.name}.`);
}

// Show a collection (or what is in none yet) on the Explore map.
function collectionOnMap(id) {
  const name = id === NOT_COLLECTED ? "what is not in a collection yet" : `the collection ${mine.api().collection(id)?.name ?? ""}`;
  Object.assign(state.map, { collection: id, show: "all", folder: "", view: "map" });
  try { localStorage.setItem(VIEW_KEY, "map"); } catch { /* this visit only */ }
  if (location.hash === "#explore") navigated(); else location.hash = "#explore";
  announce(`Map: showing ${name}.`);
}

// Tap a bubble on the map: zoom into it, then open its level.
function zoomInto(link, e) {
  const svg = link.closest("svg");
  const href = link.getAttribute("href");
  if (reduceMotion() || !svg) { location.hash = href; return; }
  const box = svg.getBoundingClientRect(), dot = link.querySelector(".bubble")?.getBoundingClientRect() ?? box;
  svg.style.transformOrigin = `${dot.left + dot.width / 2 - box.left}px ${dot.top + dot.height / 2 - box.top}px`;
  svg.classList.add("zoom-out");
  let done = false;
  const go = () => { if (!done) { done = true; location.hash = href; } };
  svg.addEventListener("transitionend", go, { once: true });
  setTimeout(go, 320);
  e.preventDefault();
}

function setMap(change, say) {
  Object.assign(state.map, change);
  if ("view" in change) { try { localStorage.setItem(VIEW_KEY, state.map.view); } catch { /* the choice lasts this visit */ } }
  if ("priorityFirst" in change) { try { localStorage.setItem(PRIO_KEY, state.map.priorityFirst ? "1" : "0"); } catch { /* this visit only */ } }
  render();
  if (say) announce(say);
}

view.addEventListener("click", (e) => {
  const resume = e.target.closest("a[data-resume]");
  if (resume) resumeHref = resume.getAttribute("href");
  const zoom = e.target.closest("a[data-zoom]");
  if (zoom && !e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) { e.preventDefault(); zoomInto(zoom, e); return; }
  const el = e.target.closest("[data-act]");
  if (!el) return;
  const act = el.dataset.act;
  if (act === "source-clear") {
    const input = $("#source-q");
    input.value = "";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.focus();
    return;
  }
  if (act === "link") openDataSheet(true);
  if (act === "account-open") openDataSheet(false, { section: "account" });
  if (act === "reload") { el.disabled = true; app.reload(); }
  if (act === "retry") location.reload();
  if (act === "organize") {
    const first = view.querySelector("#mine-tools button");
    first?.focus({ preventScroll: true });
    first?.scrollIntoView({ block: "start" });
  }
  if (act === "note" || act === "reply") noteOn(el);
  if (act === "today-another") another();
  if (act === "fold") fold([el.dataset.id], el.getAttribute("aria-expanded") === "true");
  // A section that starts collapsed: its key in the folds means opened.
  if (act === "unfold") fold([el.dataset.id], el.getAttribute("aria-expanded") !== "true");
  if (act === "mark-covered" || act === "mark-priority") mark(el);
  if (act === "priority-first") { const on = !state.map.priorityFirst; setMap({ priorityFirst: on }, on ? "Showing your priorities first." : "Showing everything in its usual order."); }
  if (act === "fold-all") {
    const keys = [...view.querySelectorAll('#mine-results [data-act="fold"]')].map((b) => b.dataset.id);
    fold(keys, el.dataset.id === "collapse");
    announce(el.dataset.id === "collapse" ? "Collapsed everything." : "Expanded everything.");
  }
  if (act === "mine-filter") { state.mineFilter = el.dataset.id; render(); }
  if (act === "edit-note") editNote(el.dataset.id);
  if (act === "edit-idea") editIdea(el.dataset.id);
  if (act === "export-md") exportMine("md");
  if (act === "export-json") exportMine("json");
  if (act === "sync") mine.sync();
  if (act === "map-view") setMap({ view: el.dataset.id }, el.dataset.id === "list" ? "Showing the list." : "Showing the map.");
  if (act === "map-show") setMap({ show: el.dataset.id }, `Showing: ${el.textContent.trim()}.`);
  if (act === "map-reset") setMap({ show: "all", folder: "", collection: "" }, "Showing everything.");
  if (act === "collect") openCollect({ type: el.dataset.type, id: el.dataset.id, label: el.dataset.label, typeLabel: TYPE_WORD[el.dataset.type] });
  if (act === "col-new") openCollect(null);
  if (act === "uncollect") uncollect(el);
  if (act === "col-delete") deleteCollection(el.dataset.id);
  if (act === "col-map") collectionOnMap(el.dataset.id);
  if (act === "verses-on") { setVersesOn(true); view.querySelector("[data-focus]")?.focus({ preventScroll: true }); }
  if (act === "verse-tie") verseTie(el);
  if (act === "verse-card") verseCard(el);
  if (act === "verse-add") openVerseSheet({ type: el.dataset.type, id: el.dataset.id, label: el.dataset.label, typeLabel: { area: "Area", theme: "Theme", idea: "Idea" }[el.dataset.type] });
  if (act === "verse-delete") deleteVerse(el.dataset.key);
  if (act === "verse-filter") { state.verses.filter = el.dataset.id; render(); announce(`Showing: ${el.textContent.trim()}.`); }
  if (act === "verse-mode") setVerseMode(el.dataset.id);
  if (act === "review-start") startReview(el.dataset.id);
  if (act === "review-show") showVerse();
  if (act === "review-grade") gradeVerse(el.dataset.id === "got");
  if (act === "music-play") playMusic(el);
  if (act === "music-set" || act === "song-add") openMusicSheet({ mode: act === "music-set" ? "ambiance" : "song", type: el.dataset.type, id: el.dataset.id, label: el.dataset.label });
  if (act === "ambiance-remove") removeAmbiance(el.dataset.type, el.dataset.id);
  if (act === "song-remove") removeSong(el.dataset.id);
});
view.addEventListener("submit", (e) => {
  if (e.target.id === "verse-words") { e.preventDefault(); saveWords(e.target); return; }
  if (e.target.id !== "col-rename") return;
  e.preventDefault();
  renameCollection(e.target);
});
view.addEventListener("change", (e) => {
  if (e.target.id === "map-folder") setMap({ folder: e.target.value }, e.target.value ? `Showing the folder ${e.target.value}.` : "Showing all folders.");
  if (e.target.id === "map-collection") {
    const v = e.target.value;
    setMap({ collection: v }, !v ? "Showing all collections." : v === NOT_COLLECTED ? "Showing what is not in a collection yet." : `Showing the collection ${e.target.selectedOptions[0]?.textContent ?? ""}.`);
  }
});
// Search what you wrote: only the results redraw, so the box keeps focus.
// Debounced so fast typing does not rebuild the list on every keystroke.
// A screen reader hears how many match once typing pauses, not the whole list.
const SEARCH_DEBOUNCE_MS = 120;
let searchTimer = null;
let searchSay = null;
function sayMatches(out, query, items) {
  clearTimeout(searchSay);
  if (!query.trim()) return;
  searchSay = setTimeout(() => {
    if (!out.isConnected) return; // the page changed meanwhile
    const n = out.querySelectorAll(items).length;
    announce(n ? `${n} ${n === 1 ? "match" : "matches"}.` : "No matches.");
  }, 700);
}
function scheduleSearch(draw) {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { searchTimer = null; draw(); }, SEARCH_DEBOUNCE_MS);
}
view.addEventListener("input", (e) => {
  if (e.target.id === "source-q") {
    state.sourceQuery = e.target.value;
    scheduleSearch(() => {
      const out = $("#source-results");
      if (!out) return;
      out.innerHTML = sourceResults(state.index, state.sourceQuery);
      $("#source-browse").hidden = !!state.sourceQuery.trim();
      sayMatches(out, state.sourceQuery, "li");
    });
    return;
  }
  if (e.target.id === "verses-q") {
    state.verses.query = e.target.value;
    scheduleSearch(() => {
      const out = $("#verses-results");
      if (!out) return;
      out.innerHTML = versesResults(state.index, mineApi(), state.verses.filter, state.verses.query);
      sayMatches(out, state.verses.query, ".verse-rows > li");
    });
    return;
  }
  if (e.target.id !== "mine-q") return;
  state.mineQuery = e.target.value;
  scheduleSearch(() => {
    const out = $("#mine-results");
    if (!out) return;
    out.innerHTML = mineResults(state.index, mineApi(), state.mineQuery, state.mineFilter);
    sayMatches(out, state.mineQuery, ".mine-list > li");
  });
});
$("#data-btn").addEventListener("click", () => openDataSheet());
$("#note-btn").addEventListener("click", quickNote);
// Leaving the app (switching away on the phone): keep the scroll position and
// send what is not synced yet. Silent so iOS aborting a mid-flight background
// fetch never persists a false notesSyncError banner.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "hidden") return;
  saveScroll(storage, scrollKey(location.hash), window.scrollY);
  if (mine.status.pending && mine.status.linked && navigator.onLine !== false) mine.sync({ silent: true });
});
// Back online: send what waited for the connection.
window.addEventListener("online", () => { if (mine.status.pending && mine.status.linked) mine.sync(); });
window.addEventListener("hashchange", navigated);

async function boot() {
  initDataSheet(app);
  initNoteSheet(app);
  initCollectSheet(app);
  initVerseSheet(app);
  initMusicSheet(app);
  keepOpenerFocus(["#note-dialog", "#collect-dialog", "#verse-dialog", "#music-dialog"].map((id) => $(id)));
  initPlayer();
  state.demo = new URLSearchParams(location.search).has("demo");
  mine = openMine();
  try {
    await mine.load();
    if (!state.demo) {
      const record = await get("library", "current");
      if (await getMeta("syncEra", null) !== mine.era) throw new Error("This phone was erased. Reload to continue.");
      state.record = record ?? null;
      state.linked = mine.status.linked;
    }
    await loadAccountStatus();
  } catch (err) {
    // No IndexedDB (a private window on some browsers): the demo still works.
    if (!state.demo) state.failed = `tane could not open its storage on this device: ${err?.message || err}`;
  }
  if (state.demo) {
    try {
      const res = await fetch("demo/library.json");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const error = useLibrary(await res.json());
      if (error) state.failed = `The demo library could not be read: ${error}`;
    } catch (err) { state.failed = `The demo library could not be loaded: ${err?.message || err}`; }
  } else if (state.record) {
    const error = useLibrary(state.record.data);
    if (error) state.lastError = `The saved library could not be read (${error}). Tap Reload.`;
  }
  render();
  trackOpen(parseHash(location.hash));
  if (!state.demo && state.linked && reloadDue(state.record?.loadedAt) && navigator.onLine !== false) app.reload();
  if (!state.failed) {
    // Serialize startup syncs so mine.autoSync() and accountAutoSync() never race into db.applyChanges().
    const notesSync = mine.autoSync().catch(() => {});
    // The account: the email link's sign-in, else the once-a-day sync. Never in the demo.
    if (!state.demo) {
      if (signInHash) acceptSignInLink(signInHash).then((shown) => { if (shown) openDataSheet(false, { section: "account", keepNote: true }); }, (e) => console.warn("tane: sign-in link failed", e));
      else notesSync.then(() => accountAutoSync());
    }
  }
}

boot();

if ("serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

// The owner's notes and own ideas on this device, and their sync to tane-data
// app/latest.json (genki's merging sync: sync.js mergeSync, merge.js).
//
// In demo mode nothing here touches IndexedDB or GitHub: notes written while
// the made-up demo library shows live in memory and are gone on leaving it,
// so demo links never reach the owner's real notes.
//
// Device keys (tane-device, never synced): notesSha (the app/latest.json
// version this device last wrote), notesSyncedAt, notesSyncError, notesPending
// (something written here has not reached tane-data yet).
//
// Progress (progress.js): marks (covered, priority) are written like notes and
// sync a few seconds later. Visits are written on every page open but never
// start a sync of their own: they only set notesPending, so they ride along
// with the next one (a note, a mark, leaving the app, the daily sync).
// Today's pick (days) is saved the same quiet way.
//
// Collections (collections.js): a collection and each membership are records
// of their own, written and synced like notes. Deleting a note, an own idea or
// a collection deletes the memberships that point at it.
//
// Verses (verses.js, memorize.js): the owner's choice on a verse per item,
// their own verses and words, and memorization cards, written like notes. A
// review's grade is a write too (it syncs a few seconds later).
//
// Music (music.js): the owner's ambiance per area, theme or idea and their
// own songs for each, written like notes. Playing a song from tane counts a
// play (a write; it syncs a few seconds later).
//
// The widget (widget.js): each sync plans Today a few days ahead (today.js
// planAhead, saved quietly as planned days) and, when the plan changed, writes
// widget/today.json for the Scriptable widget. Device keys: widgetKey (the
// fingerprint of the file last written), widgetSentAt, widgetError. A widget
// failure never fails the notes sync.
import * as defaultDb from "./db.js";
import { KEY_PATHS } from "./db.js";
import { mergeStores, diffStores } from "./merge.js";
import { buildBackup, parseBackup, FILE_STORES } from "./backup.js";
import { mergeSync, reloadDue, writeWidget } from "./sync.js";
import { planAhead, dayKey } from "./today.js";
import { widgetBody, widgetText, bodyKey } from "./widget.js";
import { mineAbout, promote as promoteNote } from "./notes.js";
import { markId, markRecord, visitRecord, RESOLVERS } from "./progress.js";
import { newCollection, nameTaken, cleanName, memberId, memberRecord, sortCollections, collectionsOf, membersOf } from "./collections.js";
import { newVerse, cleanText, tieId, tieRecord } from "./verses.js";
import { newCard, grade } from "./memorize.js";
import { ambianceRecord, ambianceId, newSong, playedSong } from "./music.js";

const TOKEN = "githubToken";
const SYNC_DELAY_MS = 2500;
const STORE_FIELD = {
  notes: "notes",
  myIdeas: "ideas",
  marks: "marks",
  visits: "visits",
  days: "days",
  collections: "collections",
  collectionItems: "members",
  myVerses: "myVerses",
  verseTies: "ties",
  verseCards: "cards",
  ambiances: "ambiances",
  songs: "songs",
};

// widget: () => ({ ix, open }) or null: the library index and the app's link
// for the widget's file (null while there is no library).
export function createMine({ demo = false, onChange = () => {}, online = () => navigator.onLine !== false, widget = () => null, db = defaultDb, fetchFn } = {}) {
  const data = { notes: [], ideas: [], marks: [], visits: [], days: [], collections: [], members: [], myVerses: [], ties: [], cards: [], ambiances: [], songs: [] };
  const index = Object.fromEntries(Object.keys(data).map((k) => [k, new Map()]));
  let sortedCollections = [];
  const status = { syncing: false, syncedAt: null, error: "", linked: false, pending: false, widgetSentAt: null, widgetError: "" };
  let timer = null, running = null, again = false, visitedDuringSync = false;

  function rebuildIndexes() {
    for (const k of Object.keys(data)) {
      const m = new Map();
      for (const r of data[k]) m.set(r.id, r);
      index[k] = m;
    }
    sortedCollections = sortCollections(data.collections);
  }

  async function load() {
    if (demo) return;
    [data.notes, data.ideas, data.marks, data.visits, data.days, data.collections, data.members, data.myVerses, data.ties, data.cards, data.ambiances, data.songs] = await Promise.all([db.getAll("notes"), db.getAll("myIdeas"), db.getAll("marks"), db.getAll("visits"), db.getAll("days"), db.getAll("collections"), db.getAll("collectionItems"), db.getAll("myVerses"), db.getAll("verseTies"), db.getAll("verseCards"), db.getAll("ambiances"), db.getAll("songs")]);
    rebuildIndexes();
    status.syncedAt = await db.getDevice("notesSyncedAt", null);
    status.error = await db.getDevice("notesSyncError", "");
    status.linked = !!(await db.getDevice(TOKEN, null));
    status.pending = !!(await db.getDevice("notesPending", false));
    status.widgetSentAt = await db.getDevice("widgetSentAt", null);
    status.widgetError = await db.getDevice("widgetError", "");
  }

  // The read side the views use.
  function api(ix) {
    return {
      demo,
      notes: data.notes,
      ideas: data.ideas,
      note: (id) => index.notes.get(id) ?? null,
      idea: (id) => index.ideas.get(id) ?? null,
      about: (type, id) => { const r = mineAbout(type, id, data.notes, data.ideas, ix); return { notes: r.notes, ideas: r.ideas }; },
      marks: data.marks,
      visits: data.visits,
      mark: (kind, id) => index.marks.get(markId(kind, id)) ?? null,
      visit: (kind, id) => index.visits.get(markId(kind, id)) ?? null,
      days: data.days,
      day: (key) => index.days.get(key) ?? null,
      collections: sortedCollections,
      members: data.members,
      collection: (id) => index.collections.get(id) ?? null,
      // The collections (records, by name) one item is in.
      collectionsOf: (type, id) => { const ids = new Set(collectionsOf(data.members, type, id)); return sortedCollections.filter((c) => ids.has(c.id)); },
      membersOf: (id) => membersOf(data.members, id),
      // Verses: the owner's records (verses.js allVerses joins them with the library's).
      verseData: { myVerses: data.myVerses, ties: data.ties, cards: data.cards },
      cards: data.cards,
      card: (key) => index.cards.get(key) ?? null,
      // Music: the owner's records (music.js ambianceFor / songsFor read them).
      ambiances: data.ambiances,
      songs: data.songs,
    };
  }

  // Update in-memory arrays and Map indexes incrementally, stamped like db.js does.
  function applyLocal(writes, dels, at) {
    let colsChanged = false;
    for (const { store, key } of dels) {
      const f = STORE_FIELD[store];
      if (!f || !index[f].delete(key)) continue;
      const l = data[f];
      const i = l.findIndex((r) => r.id === key);
      if (i >= 0) l.splice(i, 1);
      if (f === "collections") colsChanged = true;
    }
    for (const { store, record } of writes) {
      const f = STORE_FIELD[store];
      if (!f) continue;
      const r = { ...record, editedAt: at };
      const had = index[f].has(r.id);
      index[f].set(r.id, r);
      const l = data[f];
      if (had) {
        const i = l.findIndex((x) => x.id === r.id);
        if (i >= 0) l[i] = r; else l.push(r);
      } else l.push(r);
      if (f === "collections") colsChanged = true;
    }
    if (colsChanged) sortedCollections = sortCollections(data.collections);
  }

  async function write(writes, dels = []) {
    const at = new Date().toISOString();
    if (demo) applyLocal(writes, dels, at);
    else {
      if (dels.length) await db.delMine(dels, writes, at); else await db.putMine(writes, at);
      applyLocal(writes, dels, at);
      if (running) again = true;
      status.pending = true;
      await db.setDevice("notesPending", true);
    }
    onChange();
    scheduleSync();
  }

  const saveNote = (note) => write([{ store: "notes", record: note }]);
  const saveIdea = (idea) => write([{ store: "myIdeas", record: idea }]);
  async function promote(note) {
    const { idea, note: updated } = promoteNote(note);
    await write([{ store: "notes", record: updated }, { store: "myIdeas", record: idea }]);
    return idea;
  }
  // Deleting a note leaves its own idea (which keeps fromNote); deleting an
  // idea clears ideaId on the note it came from.
  // Either one also leaves the collections it was in.
  const unCollect = (type, id) => data.members.filter((m) => m.type === type && m.itemId === id).map((m) => ({ store: "collectionItems", key: m.id }));
  function deleteNote(id) { return write([], [{ store: "notes", key: id }, ...unCollect("note", id)]); }
  function deleteIdea(id) {
    const idea = index.ideas.get(id);
    const note = idea?.fromNote ? index.notes.get(idea.fromNote) : null;
    const from = note?.ideaId === id ? note : null;
    const writes = from ? [{ store: "notes", record: (({ ideaId, ...rest }) => rest)(from) }] : [];
    return write(writes, [{ store: "myIdeas", key: id }, ...unCollect("myIdea", id)]);
  }

  // ---------- collections ----------

  // A new collection, with an item in it when one is given ({ type, id }).
  // Returns { record } or { error } (no name, or a name already used).
  async function createCollection(name, item = null) {
    const made = newCollection(name, data.collections);
    if (made.error) return made;
    const writes = [{ store: "collections", record: made.record }];
    if (item) writes.push({ store: "collectionItems", record: memberRecord(made.record.id, item.type, item.id) });
    await write(writes);
    return made;
  }

  async function renameCollection(id, name) {
    const c = index.collections.get(id);
    if (!c) return { error: "That collection is gone." };
    const n = cleanName(name);
    if (!n) return { error: "Give the collection a name." };
    if (nameTaken(n, data.collections, id)) return { error: `You already have a collection called “${n}”.` };
    await write([{ store: "collections", record: { ...c, name: n } }]);
    return { record: { ...c, name: n } };
  }

  // The collection and every membership in it; the items themselves stay.
  function deleteCollection(id) {
    return write([], [{ store: "collections", key: id }, ...data.members.filter((m) => m.collectionId === id).map((m) => ({ store: "collectionItems", key: m.id }))]);
  }

  // Put an item in a collection (on) or take it out.
  function setCollected(collectionId, type, id, on) {
    const key = memberId(collectionId, type, id);
    const has = index.members.has(key);
    if (on === has || (on && !index.collections.has(collectionId))) return Promise.resolve();
    return on ? write([{ store: "collectionItems", record: memberRecord(collectionId, type, id) }]) : write([], [{ store: "collectionItems", key }]);
  }

  // ---------- verses ----------

  // The owner's choice on a verse for one item: "kept", "rejected", "added",
  // or null to undo it (back to a suggestion, or gone when it was added).
  function setTie(key, reference, type, id, choice) {
    const tid = tieId(key, type, id);
    const had = index.ties.get(tid);
    if (!choice) return had ? write([], [{ store: "verseTies", key: tid }]) : Promise.resolve();
    if (had?.choice === choice) return Promise.resolve();
    return write([{ store: "verseTies", record: tieRecord(key, type, id, choice, reference) }]);
  }

  // A verse the owner adds (or new words for one they have). tieTo: { type, id,
  // suggested } ties it to that item too: "kept" when the library suggests it
  // there, else "added". Returns { record } or { error }.
  async function saveVerse(reference, text, tieTo = null) {
    const made = newVerse(reference, text);
    if (made.error) return made;
    const had = index.myVerses.get(made.record.id);
    const record = had ? { ...had, reference: made.record.reference, text: made.record.text || had.text } : made.record;
    const writes = [{ store: "myVerses", record }];
    if (tieTo) writes.push({ store: "verseTies", record: tieRecord(record.id, tieTo.type, tieTo.id, tieTo.suggested ? "kept" : "added", record.reference) });
    await write(writes);
    return { record };
  }

  // The owner's own words for a verse (from their Bible), or "" to go back to the suggestion's.
  async function setVerseWords(key, reference, text) {
    const had = index.myVerses.get(key);
    const words = cleanText(text);
    if (!had && !words) return { record: null };
    const record = had ? { ...had, text: words } : { id: key, reference, text: words, createdAt: new Date().toISOString() };
    await write([{ store: "myVerses", record }]);
    return { record };
  }

  // A verse the owner added: it, the places they tied it and its card go.
  function deleteVerse(key) {
    const dels = [
      ...(index.myVerses.has(key) ? [{ store: "myVerses", key }] : []),
      ...data.ties.filter((t) => t.ref === key).map((t) => ({ store: "verseTies", key: t.id })),
      ...(index.cards.has(key) ? [{ store: "verseCards", key }] : []),
    ];
    return dels.length ? write([], dels) : Promise.resolve();
  }

  // Start memorizing a verse (on) or stop (its progress goes with it).
  function setCard(key, reference, on) {
    const has = index.cards.has(key);
    if (on === has) return Promise.resolve();
    return on ? write([{ store: "verseCards", record: newCard(key, reference) }]) : write([], [{ store: "verseCards", key }]);
  }

  // One review answered: the card's next day (memorize.js grade).
  function gradeCard(key, got) {
    const c = index.cards.get(key);
    return c ? write([{ store: "verseCards", record: grade(c, got) }]) : Promise.resolve();
  }

  // ---------- music ----------

  // The owner's ambiance for an item (a Spotify link). { record } or { error }.
  async function setAmbiance(type, id, link, label = "") {
    const made = ambianceRecord(type, id, link, label);
    if (made.error) return made;
    await write([{ store: "ambiances", record: made.record }]);
    return made;
  }

  function removeAmbiance(type, id) {
    const key = ambianceId(type, id);
    return index.ambiances.has(key) ? write([], [{ store: "ambiances", key }]) : Promise.resolve();
  }

  // A song of the owner's for an item. The same song again keeps its plays
  // and takes the new name and note. { record, again? } or { error }.
  async function addSong(type, id, input, name = "", note = "") {
    const made = newSong(type, id, input, name, note);
    if (made.error) return made;
    const had = index.songs.get(made.record.id);
    const record = had ? { ...had, text: name.trim() || !had.kind ? made.record.text : had.text, ...(made.record.note ? { note: made.record.note } : {}) } : made.record;
    await write([{ store: "songs", record }]);
    return { record, again: !!had };
  }

  function removeSong(key) {
    return index.songs.has(key) ? write([], [{ store: "songs", key }]) : Promise.resolve();
  }

  // Played from tane: one more play (the ranking).
  function playSong(key) {
    const had = index.songs.get(key);
    return had ? write([{ store: "songs", record: playedSong(had) }]) : Promise.resolve();
  }

  // Covered and priority, set by hand: saved and synced like a note.
  function setMark(kind, id, change) {
    const prev = index.marks.get(markId(kind, id)) ?? null;
    return write([{ store: "marks", record: markRecord(prev, kind, id, change) }]);
  }

  // One more open of an item. No re-render and no sync of its own: the record
  // is updated in memory, saved, and goes out with the next sync.
  async function recordVisit(kind, id, now = new Date()) {
    const prev = index.visits.get(markId(kind, id)) ?? null;
    const at = now.toISOString();
    const record = { ...visitRecord(prev, kind, id, now), editedAt: at };
    applyLocal([{ store: "visits", record }], [], at);
    if (demo) return;
    try {
      await db.putMine([{ store: "visits", record }], at);
      if (running) visitedDuringSync = true;
      if (!status.pending) { status.pending = true; await db.setDevice("notesPending", true); }
    } catch { /* a lost visit is only a lost "recent" entry */ }
  }

  // Today's idea (today.js): saved quietly like a visit, so opening Today
  // never starts a sync of its own; it goes out with the next one.
  async function saveDay(record, now = new Date()) {
    const at = now.toISOString();
    const r = { ...record, editedAt: at };
    applyLocal([{ store: "days", record: r }], [], at);
    if (demo) return;
    try {
      await db.putMine([{ store: "days", record: r }], at);
      if (running) visitedDuringSync = true;
      if (!status.pending) { status.pending = true; await db.setDevice("notesPending", true); }
    } catch { /* kept in memory for this visit; picked again next time */ }
  }

  // ---------- the widget ----------

  // Plan Today ahead and save the planned days that changed (quietly, like
  // saveDay: they go out with this sync or the next). Returns the plan.
  async function planDays(ix, now = new Date()) {
    const { plan, changed } = planAhead(ix, api(ix), data.days, dayKey(now));
    if (changed.length) {
      const at = now.toISOString();
      const writes = changed.map((record) => ({ store: "days", record }));
      applyLocal(writes, [], at);
      await db.putMine(writes, at);
      if (running) visitedDuringSync = true;
      if (!status.pending) { status.pending = true; await db.setDevice("notesPending", true); }
    }
    return plan;
  }

  // After a sync: write the widget's file when what it shows changed.
  async function sendWidget(token, w) {
    try {
      const plan = await planDays(w.ix);
      const body = widgetBody(w.ix, plan, w.open);
      const key = bodyKey(body);
      if (key === (await db.getDevice("widgetKey", null)) && !status.widgetError) return;
      const now = new Date();
      await writeWidget(token, widgetText(body, now), { message: `tane widget ${now.toISOString()}`, ...(fetchFn ? { fetchFn } : {}) });
      await db.setDevice("widgetKey", key);
      await db.setDevice("widgetSentAt", now.toISOString());
      await db.delDevice("widgetError");
      status.widgetSentAt = now.toISOString();
      status.widgetError = "";
    } catch (e) {
      status.widgetError = e?.message || String(e);
      try { await db.setDevice("widgetError", status.widgetError); } catch {}
    }
  }

  // ---------- sync ----------

  function scheduleSync() {
    if (demo || !status.linked || !online()) return;
    clearTimeout(timer);
    timer = setTimeout(() => { sync().catch(() => {}); }, SYNC_DELAY_MS);
  }

  // One sync at a time; a write during a sync runs one more after it.
  // silent: background sync on leaving the app (a mid-flight abort must not
  // persist a false notesSyncError banner).
  function sync({ silent = false } = {}) {
    if (demo) return Promise.resolve({ ok: false, message: "The demo is never synced." });
    if (running) { if (!silent) again = true; return running; }
    running = (async () => {
      try { return await syncOnce({ silent }); }
      finally {
        running = null;
        if (again) { again = false; scheduleSync(); }
      }
    })();
    return running;
  }

  async function syncOnce({ silent = false } = {}) {
    let token;
    try { token = await db.getDevice(TOKEN, null); }
    catch (e) {
      const message = `This device's settings could not be read: ${e?.message || e}`;
      if (!silent) { status.error = message; onChange(); }
      return { ok: false, message };
    }
    status.linked = !!token;
    if (!token) return { ok: false, message: "Link tane-data in the Data sheet to sync your notes." };
    status.syncing = true;
    visitedDuringSync = false;
    onChange();
    const w = widget();
    try {
      const now = new Date();
      // The planned days go out with this sync (planned again after the merge).
      if (w?.ix) { try { await planDays(w.ix, now); } catch { /* planned again after the merge */ } visitedDuringSync = false; }
      const local = await db.dump(FILE_STORES);
      let merged = local;
      const { sha } = await mergeSync(token, (remote) => {
        merged = local;
        if (remote) {
          const parsed = parseBackup(remote.text);
          // Never write over a copy this app cannot read (corrupt, or from a newer tane).
          if (!parsed.ok) throw new Error(`The notes in tane-data (app/latest.json) cannot be used: ${parsed.error} Nothing was changed.`);
          merged = mergeStores(local, parsed.backup.stores, KEY_PATHS, RESOLVERS);
        }
        return JSON.stringify(buildBackup(merged, now), null, 2);
      }, { message: `tane sync ${now.toISOString()}`, ...(fetchFn ? { fetchFn } : {}) });
      await db.setDevice("notesSha", sha);
      let applied, skipped;
      try { ({ applied, skipped } = await db.applyChanges(diffStores(local, merged, KEY_PATHS))); }
      catch (e) { throw new Error(`Saved to tane-data, but this phone could not be updated: ${e.message} Sync again to finish.`); }
      // A record edited while syncing was left as it is; the next sync sends it.
      if (!skipped) {
        await db.setDevice("notesSyncedAt", now.toISOString());
        status.syncedAt = now.toISOString();
        // Only what was dumped went out: a write after the dump keeps it pending.
        if (!again && !visitedDuringSync) { await db.delDevice("notesPending"); status.pending = false; }
      } else again = true;
      await db.delDevice("notesSyncError");
      status.error = "";
      await load();
      if (w?.ix) await sendWidget(token, w);
      return { ok: true, applied, message: `Notes synced.${applied ? ` ${applied} ${applied === 1 ? "record" : "records"} came from tane-data.` : ""}` };
    } catch (e) {
      const message = e?.message || String(e);
      if (!silent) {
        status.error = message;
        try { await db.setDevice("notesSyncError", status.error); } catch {}
      }
      return { ok: false, message };
    } finally {
      status.syncing = false;
      onChange();
    }
  }

  // On open: a linked phone syncs once a local day, and whenever something
  // written here has not gone out yet (a failed or skipped sync).
  async function autoSync() {
    if (demo || !status.linked || !online()) return;
    if (status.pending || status.error || reloadDue(status.syncedAt)) await sync();
  }

  // After a link, unlink, or a backup import.
  async function refresh() { await load(); onChange(); }

  return { load, api, planDays, saveNote, saveIdea, promote, deleteNote, deleteIdea, createCollection, renameCollection, deleteCollection, setCollected, setTie, saveVerse, setVerseWords, deleteVerse, setCard, gradeCard, setAmbiance, removeAmbiance, addSong, removeSong, playSong, setMark, recordVisit, saveDay, sync, autoSync, refresh, status, scheduleSync };
}

// Owner store (mine-store.js): Map index consistency, incremental write()
// without full reloads, cached collection sorting, silent background sync,
// and db.js onclose recovery. Made-up fixtures only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createMine } from "../mine-store.js";
import { buildBackup } from "../backup.js";
import { openDB, getDevice, KEY_PATHS } from "../db.js";
import { TOMBSTONES, tombstoneId } from "../merge.js";

// In-memory mock of db.js that mirrors putMine/delMine/dump/applyChanges/device KV
// and counts getAll and getDevice calls so tests can assert incremental writes.
function fakeDb(initial = {}, deviceInit = {}) {
  const stores = new Map();
  const allStores = ["notes", "myIdeas", "marks", "visits", "days", "collections", "collectionItems", "myVerses", "verseTies", "verseCards", "ambiances", "songs", TOMBSTONES];
  for (const name of allStores) {
    stores.set(name, new Map((initial[name] ?? []).map((r) => [r[KEY_PATHS[name]], { ...r }])));
  }
  const device = new Map(Object.entries(deviceInit));
  const meta = new Map([["syncEra", "test-era"]]);
  const counts = { getAll: 0, getDevice: 0, putMine: 0, delMine: 0 };

  return {
    stores,
    device,
    meta,
    counts,
    async getAll(store) {
      counts.getAll++;
      return [...(stores.get(store)?.values() ?? [])].map((r) => ({ ...r }));
    },
    async putMine(writes, at = new Date().toISOString()) {
      counts.putMine++;
      meta.set("notesPending", true);
      for (const { store, record } of writes) {
        const kp = KEY_PATHS[store];
        stores.get(store).set(record[kp], { ...record, editedAt: at });
      }
    },
    async delMine(dels, writes = [], at = new Date().toISOString()) {
      counts.delMine++;
      meta.set("notesPending", true);
      for (const { store, key } of dels) {
        stores.get(store).delete(key);
        const id = tombstoneId(store, key);
        stores.get(TOMBSTONES).set(id, { id, store, key, at });
      }
      for (const { store, record } of writes) {
        const kp = KEY_PATHS[store];
        stores.get(store).set(record[kp], { ...record, editedAt: at });
      }
    },
    async ensureSyncEra() { return "test-era"; },
    async getMeta(key, fallback) { return meta.get(key) ?? fallback; },
    async dumpWithEra(names) { return { stores: await this.dump(names), era: "test-era" }; },
    async updateSyncDevice(writes, deletes, opts) {
      if (!opts.canWrite() || device.get("githubToken") !== opts.expectToken ||
          (device.get("accountOwner") ?? null) !== opts.expectOwner) return false;
      for (const [key, value] of Object.entries(writes)) device.set(key, value);
      for (const key of deletes) device.delete(key);
      return true;
    },
    async dump(names) {
      const out = {};
      for (const n of names) out[n] = [...(stores.get(n)?.values() ?? [])].map((r) => ({ ...r }));
      return out;
    },
    async applyChanges(changes) {
      let applied = 0;
      for (const c of changes) {
        const m = stores.get(c.store);
        if (c.after) m.set(c.key, { ...c.after }); else m.delete(c.key);
        if (c.store !== TOMBSTONES) applied++;
      }
      return { applied, skipped: 0 };
    },
    async getDevice(key, fallback) {
      counts.getDevice++;
      return device.has(key) ? device.get(key) : fallback;
    },
    async setDevice(key, value) { device.set(key, value); },
    async delDevice(key) { device.delete(key); },
  };
}

test("Map indexes stay consistent across load, incremental writes, updates, deletes and cascades", async () => {
  const db = fakeDb({
    notes: [{ id: "n0", text: "Existing made-up note", createdAt: "2026-01-01T00:00:00.000Z", editedAt: "2026-01-01T00:00:00.000Z" }],
    collections: [{ id: "c-z", name: "Zebra", createdAt: "2026-01-01T00:00:00.000Z", editedAt: "2026-01-01T00:00:00.000Z" }],
  });
  const mine = createMine({ db, online: () => false });
  await mine.load();

  // Initial load populated all 12 stores and 6 device keys.
  assert.equal(db.counts.getAll, 12);
  assert.equal(db.counts.getDevice, 6);
  assert.equal(mine.api().note("n0")?.text, "Existing made-up note");
  assert.equal(mine.api().collection("c-z")?.name, "Zebra");

  // Reset counters: subsequent writes must update memory incrementally without calling load().
  db.counts.getAll = 0;
  db.counts.getDevice = 0;

  // Save, update, promote, and delete a note & its promoted idea.
  await mine.saveNote({ id: "n1", text: "First draft", createdAt: "2026-01-02T00:00:00.000Z", links: [] });
  assert.equal(mine.api().note("n1")?.text, "First draft");
  assert.equal(mine.api().notes.length, 2);

  await mine.saveNote({ id: "n1", text: "Second draft", createdAt: "2026-01-02T00:00:00.000Z", links: [] });
  assert.equal(mine.api().note("n1")?.text, "Second draft");
  assert.equal(mine.api().notes.length, 2, "updating replaces in place with no duplicate");

  const idea = await mine.promote(mine.api().note("n1"));
  assert.equal(mine.api().idea(idea.id)?.text, "Second draft");
  assert.equal(mine.api().note("n1")?.ideaId, idea.id);

  // Collections: sorted order updates on create/rename/delete and stays cached between api() calls.
  const made = await mine.createCollection("Alpha", { type: "myIdea", id: idea.id });
  assert.deepEqual(mine.api().collections.map((c) => c.name), ["Alpha", "Zebra"]);
  assert.equal(mine.api().collection(made.record.id)?.name, "Alpha");
  const ref1 = mine.api().collections;
  const ref2 = mine.api().collections;
  assert.equal(ref1, ref2, "api().collections reuses the cached sorted array");
  assert.deepEqual(mine.api().collectionsOf("myIdea", idea.id).map((c) => c.name), ["Alpha"]);

  await mine.renameCollection(made.record.id, "Middle");
  assert.deepEqual(mine.api().collections.map((c) => c.name), ["Middle", "Zebra"]);
  assert.equal(mine.api().collection(made.record.id)?.name, "Middle");

  // Deleting the promoted idea clears ideaId on its source note and removes its membership.
  await mine.deleteIdea(idea.id);
  assert.equal(mine.api().idea(idea.id), null);
  assert.equal(mine.api().ideas.length, 0);
  assert.equal(mine.api().note("n1")?.ideaId, undefined);
  assert.equal(mine.api().membersOf(made.record.id).length, 0);

  // Deleting the note and collection removes them from both arrays and Map indexes.
  await mine.deleteNote("n1");
  assert.equal(mine.api().note("n1"), null);
  assert.equal(mine.api().notes.length, 1);
  await mine.deleteCollection(made.record.id);
  assert.equal(mine.api().collection(made.record.id), null);
  assert.deepEqual(mine.api().collections.map((c) => c.name), ["Zebra"]);

  // Marks, visits, days, and memorization cards stay indexed across writes and deletes.
  await mine.setMark("idea", "i1", { covered: true, priority: 2 });
  assert.deepEqual(mine.api().mark("idea", "i1")?.priority, 2);
  await mine.setMark("idea", "i1", { priority: 1 });
  assert.equal(mine.api().mark("idea", "i1")?.priority, 1);
  assert.equal(mine.api().marks.length, 1);

  await mine.recordVisit("idea", "i1", new Date("2026-01-03T10:00:00.000Z"));
  assert.equal(mine.api().visit("idea", "i1")?.openCount, 1);
  await mine.recordVisit("idea", "i1", new Date("2026-01-03T11:00:00.000Z"));
  assert.equal(mine.api().visit("idea", "i1")?.openCount, 2);
  assert.equal(mine.api().visits.length, 1);

  await mine.saveDay({ id: "2026-01-03", ideaId: "i1", reason: "untouched", shown: ["i1"] }, new Date("2026-01-03T12:00:00.000Z"));
  assert.equal(mine.api().day("2026-01-03")?.ideaId, "i1");

  await mine.setCard("john-1-1", "John 1:1", true);
  assert.equal(mine.api().card("john-1-1")?.reference, "John 1:1");
  await mine.gradeCard("john-1-1", true);
  assert.equal(mine.api().card("john-1-1")?.step, 1);
  await mine.setCard("john-1-1", "John 1:1", false);
  assert.equal(mine.api().card("john-1-1"), null);
  assert.equal(mine.api().cards.length, 0);

  // None of those incremental writes triggered a full load().
  assert.equal(db.counts.getAll, 0, "incremental write() never calls db.getAll()");
  assert.equal(db.counts.getDevice, 0, "incremental write() never calls db.getDevice()");
  assert.equal(mine.status.pending, true);
  assert.equal(db.meta.get("notesPending"), true);

  // A bulk restore into db + refresh() cleanly reloads and rebuilds all Map indexes.
  db.stores.get("notes").clear();
  db.stores.get("notes").set("n-restored", { id: "n-restored", text: "From backup", createdAt: "2026-01-04T00:00:00.000Z", editedAt: "2026-01-04T00:00:00.000Z" });
  db.stores.get("collections").set("c-a", { id: "c-a", name: "Beta", createdAt: "2026-01-04T00:00:00.000Z", editedAt: "2026-01-04T00:00:00.000Z" });
  await mine.refresh();
  assert.equal(db.counts.getAll, 12);
  assert.equal(mine.api().note("n0"), null);
  assert.equal(mine.api().note("n-restored")?.text, "From backup");
  assert.deepEqual(mine.api().collections.map((c) => c.name), ["Beta", "Zebra"]);
});

test("unavailable identity storage stops sync without a request or an unhandled rejection", async () => {
  const db = fakeDb({}, { githubToken: "test-only", notesPending: true });
  let requests = 0;
  const mine = createMine({ db, fetchFn: async () => { requests++; throw new Error("unexpected"); } });
  await mine.load();
  const get = db.getDevice;
  for (const key of ["githubToken", "accountOwner"]) {
    db.getDevice = async (name, fallback) => {
      if (name === key) throw new Error("unreadable");
      return get(name, fallback);
    };
    const result = await mine.sync({ silent: true });
    assert.equal(result.ok, false);
    assert.match(result.message, /storage/);
    assert.equal(mine.status.error, "");
  }
  db.getDevice = get;
  db.getMeta = async () => { throw new Error("unreadable"); };
  assert.equal((await mine.sync()).ok, false);
  assert.match(mine.status.error, /storage/);
  assert.equal(mine.status.syncing, false);
  assert.equal(db.device.has("notesSyncError"), false);
  assert.equal(db.device.get("notesPending"), true);
  assert.equal(requests, 0);
});

test("a mismatched remote deletion stops sync before upload or local merge", async () => {
  const notes = [{ id: "n1", text: "Test note" }];
  const db = fakeDb({ notes }, { githubToken: "test-only", notesPending: true });
  const remote = buildBackup({
    deleted: [{ id: tombstoneId("notes", "n1"), store: "notes", key: "n2", at: "2026-01-02T00:00:00Z" }],
  });
  let uploads = 0;
  const fetchFn = async (url, init) => {
    if (init.method === "PUT") { uploads++; return Response.json({ content: { sha: "new" } }); }
    if (!url.includes("/contents/")) return Response.json({ private: true });
    if (init.headers.Accept.includes("object")) return Response.json({ sha: "old" });
    return Response.json(remote);
  };
  const mine = createMine({ db, fetchFn });
  await mine.load();
  const result = await mine.sync();
  assert.equal(uploads, 0);
  assert.equal(result.ok, false);
  assert.match(result.message, /deleted/);
  assert.deepEqual(await db.getAll("notes"), notes);
  assert.deepEqual(await db.getAll(TOMBSTONES), []);
  assert.equal(db.device.get("notesPending"), true);
});

test("silent sync on leaving does not persist a false notesSyncError banner when aborted", async () => {
  const db = fakeDb({}, { githubToken: "github_pat_" + "x".repeat(30), notesPending: true });
  const failingFetch = async () => { throw new Error("aborted"); };
  const mine = createMine({ db, fetchFn: failingFetch, online: () => true });
  await mine.load();

  // Silent background sync fails (as on iOS visibilitychange hidden): error is not persisted.
  const silentRes = await mine.sync({ silent: true });
  assert.equal(silentRes.ok, false);
  assert.equal(mine.status.error, "");
  assert.equal(db.device.has("notesSyncError"), false);
  assert.equal(mine.status.pending, true);

  // Explicit sync failure still records and persists notesSyncError.
  const loudRes = await mine.sync();
  assert.equal(loudRes.ok, false);
  assert.notEqual(mine.status.error, "");
  assert.equal(db.device.get("notesSyncError"), mine.status.error);
});

test("db.js recovers from unexpected IDB onclose on both main and device databases", async () => {
  const prev = globalThis.indexedDB;
  const opened = { tane: [], "tane-device": [] };
  globalThis.indexedDB = {
    open(name) {
      const req = {};
      queueMicrotask(() => {
        const handle = {
          name,
          closed: false,
          close() { this.closed = true; },
          transaction() {
            return {
              objectStore() {
                return {
                  get() {
                    const r = {};
                    queueMicrotask(() => { r.result = { key: "k", value: `open-${opened[name].length}` }; r.onsuccess?.(); });
                    return r;
                  },
                };
              },
            };
          },
        };
        opened[name].push(handle);
        req.result = handle;
        req.onsuccess?.();
      });
      return req;
    },
  };
  try {
    const db1 = await openDB();
    assert.equal(opened.tane.length, 1);
    assert.equal(await openDB(), db1, "reuses open handle before onclose");
    db1.onclose();
    const db2 = await openDB();
    assert.equal(opened.tane.length, 2, "reopens after onclose");
    assert.notEqual(db2, db1);

    // Same recovery for tane-device.
    assert.equal(await getDevice("k"), "open-1");
    assert.equal(opened["tane-device"].length, 1);
    opened["tane-device"][0].onclose();
    assert.equal(await getDevice("k"), "open-2");
    assert.equal(opened["tane-device"].length, 2);

    // Close handles so later tests don't retain references to the fake handles.
    db2.onclose();
    opened["tane-device"][1].onclose();
  } finally {
    if (prev === undefined) delete globalThis.indexedDB;
    else globalThis.indexedDB = prev;
  }
});

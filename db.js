// IndexedDB store: one database ("tane"), one object store per kind of data.
// Later phases add stores or indexes by bumping DB_VERSION (and SCHEMA in
// backup.js when an owner store changes) and adding a step to UPGRADES;
// existing data is never dropped by an upgrade.
import { TOMBSTONES, tombstoneId, withTombstones } from "./merge.js";

export const DB_NAME = "tane";
export const DB_VERSION = 6;

export const KEY_PATHS = { meta: "key", library: "id", notes: "id", myIdeas: "id", days: "id", marks: "id", visits: "id", collections: "id", collectionItems: "id", myVerses: "id", verseTies: "id", verseCards: "id", ambiances: "id", songs: "id", [TOMBSTONES]: "id" };

// UPGRADES[n] moves a database from version n to n+1.
export const UPGRADES = [
  (db) => {
    // Key-value app facts: { key, value }. Never in a backup.
    db.createObjectStore("meta", { keyPath: KEY_PATHS.meta });
    // The last library loaded from tane-data, one record:
    // { id: "current", data (the parsed file), loadedAt (ISO), source (repo/path) }.
    // Never in a backup: it reloads from tane-data. The demo library is never written here.
    db.createObjectStore("library", { keyPath: KEY_PATHS.library });
    // The owner's own content (phase 2), created now so it needs no migration:
    // notes { id, text, createdAt, editedAt, links: [{ to, kind: "about" | "agrees" | "disagrees" | "builds on" }], context, promptId?, pinned? }
    db.createObjectStore("notes", { keyPath: KEY_PATHS.notes }).createIndex("createdAt", "createdAt");
    // myIdeas: a note promoted to an idea of the owner's own, { id, text, fromNote, createdAt, editedAt, links }.
    db.createObjectStore("myIdeas", { keyPath: KEY_PATHS.myIdeas });
    // days: { id: "YYYY-MM-DD", ideaId, reason, shown, editedAt } (today.js has the shape).
    db.createObjectStore("days", { keyPath: KEY_PATHS.days });
  },
  (db) => {
    // v2 (phase 2, notes sync): tombstones, so a delete travels through sync:
    // { id: "<store>:<key as JSON>", store, key, at (ISO time deleted) }.
    db.createObjectStore(TOMBSTONES, { keyPath: KEY_PATHS[TOMBSTONES] });
  },
  (db) => {
    // v3 (wave 2, progress; progress.js has the record shapes): marks, set by
    // hand (covered, priority 1-3), and visits, kept by the app (first and
    // last open, open count). Both are owner stores: backed up and synced.
    db.createObjectStore("marks", { keyPath: KEY_PATHS.marks });
    db.createObjectStore("visits", { keyPath: KEY_PATHS.visits });
  },
  (db) => {
    // v4 (wave 4, collections; collections.js has the record shapes): the
    // owner's collections and, one record per item in one, their memberships.
    // Both are owner stores: backed up and synced.
    db.createObjectStore("collections", { keyPath: KEY_PATHS.collections });
    db.createObjectStore("collectionItems", { keyPath: KEY_PATHS.collectionItems });
  },
  (db) => {
    // v5 (wave 5, verses; verses.js and memorize.js have the record shapes):
    // verses the owner added (or their own words for one), their choices on
    // each verse per item (kept, set aside, added), and memorization cards.
    // All owner stores: backed up and synced.
    db.createObjectStore("myVerses", { keyPath: KEY_PATHS.myVerses });
    db.createObjectStore("verseTies", { keyPath: KEY_PATHS.verseTies });
    db.createObjectStore("verseCards", { keyPath: KEY_PATHS.verseCards });
  },
  (db) => {
    // v6 (wave 6, music; music.js has the record shapes): the owner's
    // ambiance per area, theme or idea, and their own songs for each (with
    // how often they played them). Both owner stores: backed up and synced.
    db.createObjectStore("ambiances", { keyPath: KEY_PATHS.ambiances });
    db.createObjectStore("songs", { keyPath: KEY_PATHS.songs });
  },
];

let dbPromise;

export function openDB() {
  if (dbPromise) return dbPromise;
  const p = new Promise((resolve, reject) => {
    if (!("indexedDB" in globalThis)) { reject(new Error("This browser has no IndexedDB.")); return; }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = req.result;
      for (let v = e.oldVersion; v < DB_VERSION; v++) UPGRADES[v](db, req.transaction);
    };
    req.onsuccess = () => {
      const db = req.result;
      // Another tab opened a newer version: close so its upgrade can run.
      db.onversionchange = () => { db.close(); if (dbPromise === p) dbPromise = undefined; };
      // iOS Safari closes idle IndexedDB handles: drop the cached handle so the next call reopens.
      db.onclose = () => { if (dbPromise === p) dbPromise = undefined; };
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error("tane is open in another tab with an older version. Close it and reload."));
  });
  dbPromise = p;
  p.catch(() => { if (dbPromise === p) dbPromise = undefined; });
  return p;
}

const done = (tx) => new Promise((resolve, reject) => {
  tx.oncomplete = () => resolve();
  tx.onerror = (e) => reject(tx.error ?? e.target?.error ?? new Error("Transaction failed"));
  tx.onabort = () => reject(tx.error || new Error("Transaction aborted"));
});

const result = (req) => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

export async function get(store, key) {
  const db = await openDB();
  return result(db.transaction(store).objectStore(store).get(key));
}

export async function getAll(store) {
  const db = await openDB();
  return result(db.transaction(store).objectStore(store).getAll());
}

// The owner's stores: every write through putMine/delMine stamps editedAt or
// leaves a tombstone, so sync's merge (merge.js) keeps the newer edit and
// carries deletes. The library and meta are written with plain put().
const stamped = (record, at) => ({ ...record, editedAt: at });

// Keep an old tab from saving an edit, a cached library or a visit after an
// erase. Check meta in the write transaction so another tab cannot erase in
// the gap. Synchronous errors (e.g. a bad key) must also abort earlier puts.
async function writeStores(names, expectEra, write, { edits = [], erase = false, expectStores = {} } = {}) {
  const db = await openDB();
  const stores = new Set(names);
  if (expectEra !== undefined) stores.add("meta");
  const tx = db.transaction([...stores], "readwrite");
  const finished = done(tx);
  let failure;
  const run = (fn) => {
    try {
      fn();
    } catch (err) { failure = err; tx.abort(); }
  };
  // Check the draft and erase generation before writing any part of a batch.
  // A promotion or deletion can change both a note and its own idea.
  const checks = edits.filter(e => "before" in e);
  const snapshots = Object.entries(expectStores);
  let remaining = checks.length + snapshots.length + Number(expectEra !== undefined);
  const ready = () => { if (--remaining === 0) write(tx); };
  run(() => {
    if (!remaining) { write(tx); return; }
    if (expectEra !== undefined) {
      const req = tx.objectStore("meta").get("syncEra");
      req.onsuccess = () => run(() => {
        const era = req.result?.value ?? null;
        if (era !== expectEra || (!era && !erase)) throw new Error("This phone's data changed in another tab. Reload before saving.");
        ready();
      });
    }
    // A tab can save during the erase prompt. Check whole stores (including
    // new keys) inside the clear transaction against the confirmed snapshot.
    for (const [name, expected] of snapshots) {
      const req = tx.objectStore(name).getAll();
      req.onsuccess = () => run(() => {
        if (JSON.stringify(req.result) !== JSON.stringify(expected)) {
          throw new Error("Your data changed while you were confirming. Export a backup or sync again before erasing.");
        }
        ready();
      });
    }
    for (const edit of checks) {
      const req = tx.objectStore(edit.store).get(edit.key ?? edit.record.id);
      req.onsuccess = () => run(() => {
        if (JSON.stringify(req.result ?? null) !== JSON.stringify(edit.before)) {
          throw new Error("This entry changed elsewhere. Copy any draft, then reload to see the latest version.");
        }
        ready();
      });
    }
  });
  try { await finished; } catch (err) { throw failure || err; }
}

export function put(store, record, expectEra) {
  return writeStores([store], expectEra, (tx) => tx.objectStore(store).put(record));
}

function stampWrites(tx, writes, at) {
  for (const w of writes) tx.objectStore(w.store).put(stamped(w.record, at));
  queueNotes(tx);
}

// Mark the exact local revision awaiting upload in the same transaction as
// the edit. It survives a restart even when the device database is full.
function queueNotes(tx) {
  tx.objectStore("meta").put({ key: "notesPending", value: freshSyncEra() });
}

export function acknowledgeNotes(pending, expectEra) {
  return writeStores(["meta"], expectEra, (tx) => {
    const meta = tx.objectStore("meta");
    const req = meta.get("notesPending");
    req.onsuccess = () => {
      if (req.result?.value === pending) meta.delete("notesPending");
    };
  });
}

// Several owner records, stamped together. All land or none do.
export function putMine(writes, at = new Date().toISOString(), expectEra) {
  return writeStores(["meta", ...writes.map(w => w.store)], expectEra, (tx) => stampWrites(tx, writes, at), { edits: writes });
}

// Leave a tombstone for each deletion so the next sync cannot resurrect it.
export function delMine(dels, writes = [], at = new Date().toISOString(), expectEra) {
  const names = ["meta", TOMBSTONES, ...dels.map(d => d.store), ...writes.map(w => w.store)];
  return writeStores(names, expectEra, (tx) => {
    const ts = tx.objectStore(TOMBSTONES);
    for (const { store, key } of dels) {
      tx.objectStore(store).delete(key);
      ts.put({ id: tombstoneId(store, key), store, key, at });
    }
    stampWrites(tx, writes, at);
  }, { edits: [...dels, ...writes] });
}

// Apply sync's merge result (merge.js diffStores) in one transaction, without
// stamping or tombstoning (the merged records and tombstones carry their own).
// A record that changed on this device since the dump the merge started from
// is left alone: the next sync carries that edit. Returns how many records
// (not counting tombstones) changed, how many were skipped, and whether the
// write was cancelled by an account/erase guard at the transaction boundary.
export async function applyChanges(changes, { canWrite, expectEra, markPending = false } = {}) {
  if (canWrite && !canWrite()) return { applied: 0, skipped: 0, cancelled: true };
  const checkEra = expectEra !== undefined;
  if (!changes.length) {
    if (checkEra && (await getMeta("syncEra", null)) !== expectEra) return { applied: 0, skipped: 0, cancelled: true };
    return { applied: 0, skipped: 0, cancelled: false, changed: false };
  }
  const db = await openDB();
  if (canWrite && !canWrite()) return { applied: 0, skipped: 0, cancelled: true };
  const stores = [...new Set([...changes.map((c) => c.store), ...(checkEra || markPending ? ["meta"] : [])])];
  const tx = db.transaction(stores, "readwrite");
  const finished = done(tx);
  let applied = 0, skipped = 0, cancelled = false, changed = false;
  const applyAll = () => {
    for (const c of changes) {
      const os = tx.objectStore(c.store);
      const req = os.get(c.key);
      req.onsuccess = () => {
        if (cancelled) return;
        if (canWrite && !canWrite()) {
          cancelled = true;
          try { tx.abort(); } catch {}
          return;
        }
        if (JSON.stringify(req.result ?? null) !== JSON.stringify(c.before ?? null)) { skipped++; return; }
        if (c.after) os.put(c.after); else os.delete(c.key);
        if (markPending && !changed) queueNotes(tx);
        changed = true;
        if (c.store !== TOMBSTONES) applied++;
      };
    }
  };
  if (checkEra) {
    const eraReq = tx.objectStore("meta").get("syncEra");
    eraReq.onsuccess = () => {
      if (cancelled) return;
      const curEra = eraReq.result ? eraReq.result.value : null;
      if ((canWrite && !canWrite()) || curEra !== expectEra) {
        cancelled = true;
        try { tx.abort(); } catch {}
        return;
      }
      applyAll();
    };
  } else {
    applyAll();
  }
  try {
    await finished;
  } catch (e) {
    if (cancelled) return { applied: 0, skipped: 0, cancelled: true };
    throw e;
  }
  return { applied, skipped, cancelled: false, changed };
}

let eraSeq = 0;
function freshSyncEra() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") return globalThis.crypto.randomUUID();
  return `${Date.now().toString(36)}-${++eraSeq}-${Math.random().toString(36).slice(2, 10)}`;
}

// Ensure a non-null per-erase generation token exists in the "meta" store of
// the "tane" database. Because eraseLocal() clears "meta" with zero put() writes,
// checking this token inside applyChanges()'s readwrite transaction atomically
// blocks stale syncs (both same-tab and cross-tab) after an erase.
export async function ensureSyncEra() {
  const db = await openDB();
  const tx = db.transaction("meta", "readwrite");
  const finished = done(tx);
  const os = tx.objectStore("meta");
  let era;
  const req = os.get("syncEra");
  req.onsuccess = () => {
    if (req.result && typeof req.result.value === "string" && req.result.value) {
      era = req.result.value;
    } else {
      era = freshSyncEra();
      os.put({ key: "syncEra", value: era });
    }
  };
  await finished;
  return era;
}

export async function getMeta(key, fallback) {
  const row = await get("meta", key);
  return row ? row.value : fallback;
}

export const setMeta = (key, value) => put("meta", { key, value });

// Every record in the named stores: { storeName: [records] }.
export async function dump(names) {
  const db = await openDB();
  const tx = db.transaction(names);
  const out = {};
  await Promise.all(names.map(async (n) => { out[n] = await result(tx.objectStore(n).getAll()); }));
  return out;
}

// Atomically snapshot the named stores AND meta.syncEra in one IndexedDB read
// transaction so sync callers can verify the dumped records belong to the same
// erase generation before uploading anything off-device.
export async function dumpWithEra(names) {
  const db = await openDB();
  const tx = db.transaction([...new Set([...names, "meta"])]);
  const stores = {};
  let eraRow, pendingRow;
  await Promise.all([
    ...names.map(async (n) => { stores[n] = await result(tx.objectStore(n).getAll()); }),
    (async () => { eraRow = await result(tx.objectStore("meta").get("syncEra")); })(),
    (async () => { pendingRow = await result(tx.objectStore("meta").get("notesPending")); })(),
  ]);
  return { stores, era: eraRow?.value ?? null, pending: pendingRow?.value ?? null };
}

// Replace the contents of every store named in `stores` in one transaction:
// either the whole import lands or none of it does. The tombstones are always
// reset to the file's own (none when it has none), so this device's old
// deletes can never drop imported records on the next sync.
export function replaceAll(fileStores, expectEra, expectStores) {
  const stores = withTombstones(fileStores);
  const names = Object.keys(stores);
  return writeStores(names, expectEra, (tx) => {
    for (const n of names) {
      const os = tx.objectStore(n);
      os.clear();
      for (const r of stores[n]) os.put(r);
    }
  }, { erase: "meta" in stores, expectStores });
}

// ---------- device-only store ----------
// A second, separate database for things that belong to this device and must
// never travel: the GitHub token. It is not part of dump() or replaceAll(), so
// it never lands in a backup or a synced file, and an import never overwrites it.

export const DEVICE_DB = "tane-device";
let devicePromise;

function openDevice() {
  if (devicePromise) return devicePromise;
  const p = new Promise((resolve, reject) => {
    if (!("indexedDB" in globalThis)) { reject(new Error("This browser has no IndexedDB.")); return; }
    const req = indexedDB.open(DEVICE_DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore("kv", { keyPath: "key" });
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => { db.close(); if (devicePromise === p) devicePromise = undefined; };
      db.onclose = () => { if (devicePromise === p) devicePromise = undefined; };
      resolve(db);
    };
    req.onerror = () => reject(req.error);
  });
  devicePromise = p;
  p.catch(() => { if (devicePromise === p) devicePromise = undefined; });
  return p;
}

export async function getDevice(key, fallback) {
  const db = await openDevice();
  const row = await result(db.transaction("kv").objectStore("kv").get(key));
  return row ? row.value : fallback;
}

export async function setDevice(key, value) {
  const db = await openDevice();
  const tx = db.transaction("kv", "readwrite");
  tx.objectStore("kv").put({ key, value });
  return done(tx);
}

export async function delDevice(key) {
  const db = await openDevice();
  const tx = db.transaction("kv", "readwrite");
  tx.objectStore("kv").delete(key);
  return done(tx);
}

// Check the device identity and commit related metadata in one transaction.
// Reads, writes and deletes all use the same key-value store. A stale operation
// can return false, but cannot undo a newer login or recreate its sync markers.
export async function updateSyncDevice(writes, deletes, opts = {}) {
  const db = await openDevice();
  if (opts.canWrite && !opts.canWrite()) return false;
  const checks = [];
  if ("expectToken" in opts) checks.push(["githubToken", v => v === opts.expectToken]);
  if ("expectOwner" in opts) checks.push(["accountOwner", v => v === opts.expectOwner]);
  if ("expectUser" in opts) checks.push(["accountSession", v => (v?.user?.id ?? null) === opts.expectUser]);
  if ("expectRefresh" in opts) checks.push(["accountSession", v => v?.refreshToken === opts.expectRefresh]);

  const tx = db.transaction("kv", "readwrite");
  const finished = done(tx);
  const os = tx.objectStore("kv");
  let ok = false;
  const apply = () => {
    if (opts.canWrite && !opts.canWrite()) return;
    for (const [key, value] of Object.entries(writes || {})) os.put({ key, value });
    for (const key of deletes || []) os.delete(key);
    ok = true;
  };
  let remaining = checks.length;
  if (!remaining) apply();
  for (const [key, matches] of checks) {
    const req = os.get(key);
    req.onsuccess = () => {
      if (matches(req.result?.value ?? null) && --remaining === 0) apply();
    };
  }
  await finished;
  return ok;
}

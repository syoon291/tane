// Wave 2 mobile & data-integrity regression tests (zero dependencies, CI-runnable):
// 1. Synthetic backup export/import round-trip preserving exact IDs, createdAt/editedAt, and content.
// 2. Offline IndexedDB library availability, rendering/search without network (see sw.test.mjs for the worker).
// 3. Account A -> Account B boundary checks, reload visibility, quota-safe erase, and interrupted sync.
// 4. Mobile 320x568 / 390x844 CSS layout guardrails and contrast floors.
// Made-up @demo / example.com fixtures only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";

import * as db from "../db.js";
import { buildBackup, parseBackup, FILE_STORES, OWNER_STORES } from "../backup.js";
import { buildExport, toMarkdown } from "../export.js";
import { mergeStores, diffStores, tombstoneId } from "../merge.js";
import { parseLibrary, buildIndex } from "../library.js";
import { createMine } from "../mine-store.js";
import { RESOLVERS } from "../progress.js";
import { parseHash } from "../router.js";
import { todayPage } from "../today-view.js";
import { renderExplore, sourceResults } from "../explore-view.js";
import { renderVerses } from "../verses-view.js";
import { renderMine } from "../mine-view.js";
import { contrastFailures } from "../scripts/contrast.mjs";

const REPO = new URL("..", import.meta.url);
const demoText = readFileSync(new URL("demo/library.json", REPO), "utf8");

// ---------- In-memory IndexedDB simulator for real db.js transactions ----------

function createMemoryIndexedDB() {
  const databases = new Map(); // name -> { version, stores: Map<storeName, { keyPath, rows: Map }> }
  const handles = [];
  const stats = { txCount: 0, putCalls: 0, clearCalls: 0, deleteCalls: 0, failSetDeviceKeys: new Set() };

  function makeReq(executor) {
    const req = {};
    queueMicrotask(() => {
      try {
        req.result = executor();
        req.onsuccess?.({ target: req });
      } catch (err) {
        req.error = err;
        req.onerror?.({ target: req });
      }
    });
    return req;
  }

  function makeDbHandle(name, entry) {
    const handle = {
      name,
      version: entry.version,
      onversionchange: null,
      onclose: null,
      createObjectStore(storeName, opts = {}) {
        const st = { keyPath: opts.keyPath, rows: new Map() };
        entry.stores.set(storeName, st);
        return { createIndex() {} };
      },
      close() {
        this.onclose?.();
      },
      transaction(storeNames, mode = "readonly") {
        stats.txCount++;
        const names = Array.isArray(storeNames) ? storeNames : [storeNames];
        let aborted = false;
        let pending = 0;
        let finished = false;
        // A failed transaction must roll back earlier successful requests too.
        const staged = new Map();
        const tx = {
          mode,
          error: null,
          oncomplete: null,
          onerror: null,
          onabort: null,
          abort() {
            if (aborted || finished) return;
            aborted = true;
            finished = true;
            queueMicrotask(() => tx.onabort?.({ target: tx }));
          },
          objectStore(storeName) {
            const source = entry.stores.get(storeName);
            if (!source || !names.includes(storeName)) throw new Error(`Missing object store: ${storeName}`);
            if (mode === "readwrite" && !staged.has(storeName)) {
              staged.set(storeName, { ...source, rows: new Map(source.rows) });
            }
            const st = staged.get(storeName) ?? source;
            const track = (fn) => {
              pending++;
              const req = {};
              queueMicrotask(() => {
                if (aborted) return;
                try {
                  req.result = fn();
                  req.onsuccess?.({ target: req });
                } catch (err) {
                  tx.error = err;
                  req.error = err;
                  req.onerror?.({ target: req });
                  if (!finished) {
                    finished = true;
                    aborted = true;
                    tx.onerror?.({ target: tx });
                  }
                  return;
                }
                pending--;
                if (pending === 0 && !aborted && !finished) {
                  finished = true;
                  for (const [store, next] of staged) entry.stores.set(store, next);
                  tx.oncomplete?.({ target: tx });
                }
              });
              return req;
            };
            return {
              get(key) {
                return track(() => {
                  const row = st.rows.get(key);
                  return row === undefined ? undefined : structuredClone(row);
                });
              },
              getAll() {
                return track(() => {
                  if (stats.failReadStore === storeName) throw new Error("Simulated read failure");
                  return [...st.rows.values()].map((r) => structuredClone(r));
                });
              },
              put(record) {
                if (mode !== "readwrite") throw new Error("ReadOnlyError");
                const key = record?.[st.keyPath];
                if (key === undefined || key === null || key === "") throw new Error("DataError: missing key");
                if ((name === db.DEVICE_DB && storeName === "kv" && stats.failSetDeviceKeys.has(key)) ||
                    (name === db.DB_NAME && stats.failPutKey === key)) {
                  return track(() => {
                    const err = new Error("QuotaExceededError");
                    err.name = "QuotaExceededError";
                    throw err;
                  });
                }
                stats.putCalls++;
                return track(() => {
                  st.rows.set(key, structuredClone(record));
                  return key;
                });
              },
              delete(key) {
                if (mode !== "readwrite") throw new Error("ReadOnlyError");
                stats.deleteCalls++;
                return track(() => {
                  if (name === db.DEVICE_DB && stats.failDeleteKey === key) throw new Error("Simulated delete failure");
                  st.rows.delete(key);
                  return undefined;
                });
              },
              clear() {
                if (mode !== "readwrite") throw new Error("ReadOnlyError");
                if (stats.failClear) throw new Error("Simulated storage failure");
                stats.clearCalls++;
                return track(() => {
                  st.rows.clear();
                  return undefined;
                });
              },
            };
          },
        };
        // Complete transactions that perform zero requests (defensive).
        queueMicrotask(() => {
          if (pending === 0 && !aborted && !finished) {
            finished = true;
            tx.oncomplete?.({ target: tx });
          }
        });
        return tx;
      },
    };
    handles.push(handle);
    return handle;
  }

  const indexedDB = {
    open(name, version = 1) {
      const req = {};
      queueMicrotask(() => {
        let entry = databases.get(name);
        const oldVersion = entry ? entry.version : 0;
        if (!entry) {
          entry = { version, stores: new Map() };
          databases.set(name, entry);
        }
        const handle = makeDbHandle(name, entry);
        req.result = handle;
        if (oldVersion < version) {
          entry.version = version;
          req.onupgradeneeded?.({ oldVersion, newVersion: version, target: req });
        }
        req.onsuccess?.({ target: req });
      });
      return req;
    },
  };

  function closeAllHandles() {
    while (handles.length) handles.pop().close();
  }

  return { indexedDB, databases, stats, closeAllHandles };
}

async function withMemoryIDB(fn) {
  const prev = globalThis.indexedDB;
  const mem = createMemoryIndexedDB();
  globalThis.indexedDB = mem.indexedDB;
  try {
    return await fn(mem);
  } finally {
    mem.closeAllHandles();
    if (prev === undefined) delete globalThis.indexedDB;
    else globalThis.indexedDB = prev;
  }
}

// ---------- 1. Synthetic export/import round-trip ----------

test("synthetic backup export/import round-trip preserves exact IDs, createdAt/editedAt timestamps, and content across all owner stores", async () => {
  await withMemoryIDB(async () => {
    const t1 = "2026-11-10T08:15:30.123Z";
    const t2 = "2026-11-12T19:45:00.456Z";
    const t3 = "2026-11-15T12:00:00.789Z";
    const fakeToken = "github_pat_" + "z".repeat(40);

    // Seed non-owner stores (library + device token) to verify they never enter backup and survive import untouched.
    const parsedDemo = parseLibrary(demoText);
    assert.equal(parsedDemo.ok, true);
    const cachedLib = { id: "current", data: parsedDemo.library, loadedAt: t1, source: "syoon291/tane-data/library/latest.json" };
    await db.put("library", cachedLib);
    await db.setDevice("githubToken", fakeToken);

    const expected = {
      notes: [
        {
          id: "note-syn-alpha",
          text: "Synthetic note one about deliberate pacing.\nSecond line kept verbatim.",
          createdAt: t1,
          editedAt: t2,
          links: [{ to: "idea-0a1b01", type: "idea", kind: "agrees" }],
          context: { screen: "idea", id: "idea-0a1b01" },
          promptId: "p-000001",
          ideaId: "mine-syn-alpha",
        },
        {
          id: "note-syn-beta",
          text: "Free-standing synthetic thought",
          createdAt: t2,
          editedAt: t3,
          links: [],
          context: { screen: "mine" },
        },
      ],
      myIdeas: [
        {
          id: "mine-syn-alpha",
          text: "Synthetic own idea promoted from note",
          fromNote: "note-syn-alpha",
          createdAt: t2,
          editedAt: t3,
          links: [{ to: "idea-0a1b01", type: "idea", kind: "builds on" }],
        },
      ],
      days: [
        { id: "2026-11-15", ideaId: "idea-0a1b01", reason: "priority", shown: ["idea-0a1b01", "idea-0a1b02"], editedAt: t3 },
      ],
      marks: [
        { id: "idea:idea-0a1b01", kind: "idea", itemId: "idea-0a1b01", covered: true, coveredAt: t2, priority: 1, prioritizedAt: t1, createdAt: t1, editedAt: t2 },
      ],
      visits: [
        { id: "idea:idea-0a1b01", kind: "idea", itemId: "idea-0a1b01", visitedAt: t1, lastOpenedAt: t3, openCount: 4, createdAt: t1, editedAt: t3 },
      ],
      collections: [
        { id: "col-syn-focus", name: "Quiet focus", createdAt: t1, editedAt: t2 },
      ],
      collectionItems: [
        { id: "col-syn-focus|idea:idea-0a1b01", collectionId: "col-syn-focus", type: "idea", itemId: "idea-0a1b01", addedAt: t1, editedAt: t2 },
        { id: "col-syn-focus|note:note-syn-alpha", collectionId: "col-syn-focus", type: "note", itemId: "note-syn-alpha", addedAt: t2, editedAt: t2 },
      ],
      myVerses: [
        { id: "psalm 46:10", reference: "Psalm 46:10", text: "Placeholder personal words for testing.", createdAt: t1, editedAt: t2 },
      ],
      verseTies: [
        { id: "psalm 46:10|idea:idea-0a1b02", ref: "psalm 46:10", reference: "Psalm 46:10", type: "idea", itemId: "idea-0a1b02", choice: "kept", editedAt: t2 },
      ],
      verseCards: [
        { id: "psalm 46:10", reference: "Psalm 46:10", step: 2, due: "2026-11-22", reviews: 3, lapses: 0, createdAt: t1, editedAt: t3 },
      ],
      ambiances: [
        { id: "area:area-a1c3e5", type: "area", targetId: "area-a1c3e5", kind: "playlist", spotifyId: "1234567890abcdefghijkl", label: "Quiet rain", setAt: t1, editedAt: t2 },
      ],
      songs: [
        { id: "idea:idea-0a1b01|plain:calm-drift", type: "idea", targetId: "idea-0a1b01", text: "Calm Drift — Synthetic Artist", note: "Slow tempo", plays: 5, addedAt: t1, lastPlayedAt: t3, editedAt: t3 },
      ],
      deleted: [
        { id: tombstoneId("notes", "note-deleted-earlier"), store: "notes", key: "note-deleted-earlier", at: t2 },
      ],
    };

    // Write exact records into IndexedDB (preserving exact timestamps).
    await db.replaceAll(expected);

    // 1. Export JSON backup (same path as Data sheet -> Export backup).
    const dumpedBefore = await db.dump(FILE_STORES);
    const backupText = JSON.stringify(buildBackup(dumpedBefore, new Date(t3)), null, 2);
    assert.ok(!backupText.includes(fakeToken), "device token must never enter backup");
    assert.ok(!backupText.includes('"library"'), "library store must never enter backup");

    // 2. Clear all owner stores in DB and verify empty.
    await db.replaceAll(Object.fromEntries(FILE_STORES.map((s) => [s, []])));
    const cleared = await db.dump(FILE_STORES);
    for (const s of FILE_STORES) assert.equal(cleared[s].length, 0, `${s} must be empty after clear`);

    // 3. Import backup using the exact data-view.js import flow (parse -> merge -> diff -> applyChanges).
    const parsed = parseBackup(backupText);
    assert.equal(parsed.ok, true, parsed.error);
    const incoming = Object.fromEntries(FILE_STORES.filter((k) => k in parsed.backup.stores).map((k) => [k, parsed.backup.stores[k]]));
    const local = await db.dump(FILE_STORES);
    const merged = mergeStores(local, incoming, db.KEY_PATHS, RESOLVERS);
    const result = await db.applyChanges(diffStores(local, merged, db.KEY_PATHS));
    assert.equal(result.skipped, 0);
    const expectedCount = OWNER_STORES.reduce((sum, s) => sum + expected[s].length, 0);
    assert.equal(result.applied, expectedCount, "all non-tombstone owner records restored");

    // 4. Assert exact preserved IDs, createdAt/editedAt timestamps, and full content in IndexedDB.
    const restored = await db.dump(FILE_STORES);
    const sortById = (arr) => [...arr].sort((a, b) => String(a.id).localeCompare(String(b.id)));
    for (const store of FILE_STORES) {
      assert.deepEqual(sortById(restored[store]), sortById(expected[store]), `store ${store} round-tripped identically`);
    }

    // 5. Verify Mine store reload and analysis export preserve exact IDs, timestamps, and content.
    const mine = createMine({ db, online: () => false });
    await mine.load();
    assert.deepEqual(mine.api().note("note-syn-alpha"), expected.notes[0]);
    assert.deepEqual(mine.api().idea("mine-syn-alpha"), expected.myIdeas[0]);
    assert.deepEqual(mine.api().mark("idea", "idea-0a1b01"), expected.marks[0]);
    assert.deepEqual(mine.api().visit("idea", "idea-0a1b01"), expected.visits[0]);
    assert.deepEqual(mine.api().card("psalm 46:10"), expected.verseCards[0]);

    const ix = buildIndex(parsedDemo.library);
    const exp = buildExport(restored, ix, new Date(t3));
    assert.deepEqual(exp.notes.find((n) => n.id === "note-syn-alpha").createdAt, t1);
    assert.deepEqual(exp.notes.find((n) => n.id === "note-syn-alpha").editedAt, t2);
    assert.match(toMarkdown(exp), /note-syn-alpha/);

    // Non-owner stores survived import untouched.
    assert.deepEqual(await db.get("library", "current"), cachedLib);
    assert.equal(await db.getDevice("githubToken"), fakeToken);
  });
});

// ---------- 2. Offline IndexedDB library availability & sw.js precache/fetch ----------

test("offline IndexedDB cached library survives reopen and powers rendering and search with zero network calls", async () => {
  await withMemoryIDB(async (mem) => {
    const parsed = parseLibrary(demoText);
    assert.equal(parsed.ok, true);
    await db.put("library", {
      id: "current",
      data: parsed.library,
      loadedAt: "2026-12-10T09:00:00.000Z",
      source: "syoon291/tane-data/library/latest.json",
    });

    // Simulate closing/reopening the app offline (drop open IDB handles, block global fetch).
    mem.closeAllHandles();
    const prevFetch = globalThis.fetch;
    let networkCalls = 0;
    globalThis.fetch = async () => { networkCalls++; throw new Error("Offline: no network allowed"); };
    try {
      const rec = await db.get("library", "current");
      assert.ok(rec, "cached library is available after reopen");
      const check = parseLibrary(rec.data);
      assert.equal(check.ok, true);
      const ix = buildIndex(check.library);
      const mine = createMine({ db, online: () => false });
      await mine.load();
      const api = { ...mine.api(ix), versesOn: true };

      // Render Today, Explore (Map & List), Idea, Verses, Mine, and source search completely offline.
      const todayHtml = todayPage(ix, api, { id: "2026-12-10", ideaId: "idea-0a1b01", reason: "fresh", shown: ["idea-0a1b01"] }, [], "2026-12-10");
      assert.match(todayHtml, /Doing fewer things well/);

      const mapHtml = renderExplore(parseHash("#explore"), ix, "From tane-data.", api, { view: "map", show: "all", folder: "", collection: "", priorityFirst: false });
      assert.match(mapHtml, /class="map-svg"/);

      const listHtml = renderExplore(parseHash("#explore"), ix, "From tane-data.", api, { view: "list", show: "all", folder: "", collection: "", priorityFirst: false });
      assert.match(listHtml, /Attention and time/);

      const searchHtml = sourceResults(ix, "@demo");
      assert.match(searchHtml, /idea-0a1b01/);
      assert.match(sourceResults(ix, "nonexistent-offline-query"), /No matches/);

      const versesHtml = renderVerses(parseHash("#verses"), ix, api, { filter: "shared" });
      assert.match(versesHtml, /Psalm 46:10/);

      const mineHtml = renderMine(parseHash("#mine"), ix, api, {});
      assert.match(mineHtml, /Nothing written yet/);

      assert.equal(networkCalls, 0, "zero network calls while reading, rendering, and searching cached library");
    } finally {
      globalThis.fetch = prevFetch;
    }
  });
});

// ---------- 3. Account A -> Account B boundaries, reload visibility & quota-safe erase ----------

const loaderHook = `
export async function resolve(specifier, context, nextResolve) {
  if (context.parentURL && context.parentURL.includes("test-account-cfg=1") && specifier === "./account-config.js") {
    return {
      shortCircuit: true,
      url: "data:text/javascript," + encodeURIComponent(
        'export const ACCOUNT_URL = "https://abcdefghijklmnopqrst.supabase.co";\\n' +
        'export const ACCOUNT_KEY = "sb_publishable_testkey1234567890";\\n'
      ),
    };
  }
  return nextResolve(specifier, context);
}
`;
register(`data:text/javascript,${encodeURIComponent(loaderHook)}`);

test("account boundaries enforce ownership across Account A -> Account B switch, reload visibility, and quota-safe erase", async () => {
  const av = await import("../account-view.js?test-account-cfg=1");

  const CFG_ORIGIN = "https://abcdefghijklmnopqrst.supabase.co";
  const cloudByUser = {
    "user-a": new Map(),
    "user-b": new Map([
      ['notes|"note-b-1"', {
        store: "notes",
        key: '"note-b-1"',
        data: { id: "note-b-1", text: "Account B synthetic note", createdAt: "2026-12-01T10:00:00.000Z", editedAt: "2026-12-01T10:00:00.000Z", links: [] },
        edited_at: "2026-12-01T10:00:00.000Z",
        deleted: false,
      }],
    ]),
  };
  const usersByEmail = {
    "alpha@example.com": { id: "user-a", email: "alpha@example.com", token: "tok-a" },
    "beta@example.com": { id: "user-b", email: "beta@example.com", token: "tok-b" },
  };
  const userByToken = new Map([["tok-a", "user-a"], ["tok-b", "user-b"]]);

  const jsonRes = (status, body) => ({
    ok: status >= 200 && status < 300,
    status,
    text: async () => (body === undefined ? "" : JSON.stringify(body)),
    json: async () => body,
  });

  const networkLog = [];
  const prevFetch = globalThis.fetch;
  const prevConfirm = globalThis.confirm;
  let confirmQueue = [];
  globalThis.confirm = (msg) => {
    if (!confirmQueue.length) throw new Error(`Unexpected confirm(): ${msg}`);
    return confirmQueue.shift()(msg);
  };
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    assert.equal(u.origin, CFG_ORIGIN, `Account test must mock ONLY configured Supabase origin, got ${u.origin}`);
    networkLog.push({ path: u.pathname, method: init.method || "GET", auth: init.headers?.Authorization || "" });

    if (u.pathname === "/auth/v1/otp") return jsonRes(200, {});
    if (u.pathname === "/auth/v1/verify") {
      const body = JSON.parse(init.body);
      const uinfo = usersByEmail[body.email];
      assert.ok(uinfo, `unknown email ${body.email}`);
      return jsonRes(200, { access_token: uinfo.token, refresh_token: `ref-${uinfo.id}`, expires_in: 3600, user: { id: uinfo.id, email: uinfo.email } });
    }
    if (u.pathname === "/auth/v1/logout") return jsonRes(204);

    const token = (init.headers?.Authorization || "").replace(/^Bearer /, "");
    const uid = userByToken.get(token);
    if (!uid) return jsonRes(401, { code: "bad_jwt" });
    const rows = cloudByUser[uid];

    if (u.pathname === "/rest/v1/records") {
      return jsonRes(200, [...rows.values()]);
    }
    if (u.pathname === "/rest/v1/rpc/push") {
      let n = 0;
      for (const r of JSON.parse(init.body).rows) {
        rows.set(`${r.store}|${r.key}`, r);
        n++;
      }
      return jsonRes(200, n);
    }
    return jsonRes(404, { message: "not found" });
  };

  let rerenders = 0, restores = 0, erases = 0;
  const waitIdle = async () => {
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 5));
      const html = await av.accountSection();
      if (!html.includes("Working…")) return html;
    }
    throw new Error("account-view stayed busy");
  };

  try {
    await withMemoryIDB(async (mem) => {
      av.setAccountHooks({
        demo: () => false,
        rerender: async () => { rerenders++; },
        restored: async () => { restores++; },
        erased: async () => { erases++; },
      });

      // Seed local data owned by Account A: note, library, meta, and GitHub token.
      const atA = "2026-12-02T09:00:00.000Z";
      await db.putMine([{ store: "notes", record: { id: "note-a-1", text: "Account A private synthetic note", createdAt: atA, links: [] } }], atA);
      await db.put("library", { id: "current", data: { schema: "tane-library", v: 1, areas: [], themes: [], ideas: [], videos: [] }, loadedAt: atA, source: "demo" });
      await db.setMeta("deviceNote", "account-a-meta");
      await db.setDevice("githubToken", "github_pat_" + "a".repeat(36));

      // 1. Account A signs in and approves sending local record to Account A.
      assert.equal(av.handleAccountSubmit({ dataset: { form: "account-email" }, elements: { email: { value: "alpha@example.com" } } }), true);
      await waitIdle();
      confirmQueue = [(msg) => { assert.match(msg, /alpha@example\.com/); return true; }];
      assert.equal(av.handleAccountSubmit({ dataset: { form: "account-code" }, elements: { code: { value: "123456" } } }), true);
      await waitIdle();

      assert.equal(await db.getDevice("accountOwner"), "user-a");
      assert.equal(av.accountLinked(), true);
      assert.equal(av.accountOther(), false);
      assert.ok(cloudByUser["user-a"].has('notes|"note-a-1"'), "Account A note synced to Account A cloud");
      assert.equal([...cloudByUser["user-a"].keys()].some((k) => k.startsWith("library|") || k.startsWith("meta|")), false, "library/meta never synced");

      // Simulate an automatic sync error recorded while Account A was signed in, then Account A signs out WITHOUT erasing.
      await db.setDevice("accountSyncError", "Account A transient error");
      confirmQueue = [
        (msg) => { assert.match(msg, /Sign out\?/); return true; },
        (msg) => { assert.match(msg, /Also erase/); return false; },
      ];
      assert.equal(av.handleAccountAct("account-signout"), true);
      await waitIdle();
      assert.equal(await db.getDevice("accountSession", null), null);
      assert.equal(await db.getDevice("accountOwner", null), "user-a");
      assert.equal((await db.getAll("notes")).length, 1);

      // Re-inject a stale Account A error (as happens after a 401 auto-sync session drop) to verify Account B never sees it.
      await db.setDevice("accountSyncError", "Account A expired session error");

      // 2. Account B signs in on the same device.
      networkLog.length = 0;
      assert.equal(av.handleAccountSubmit({ dataset: { form: "account-email" }, elements: { email: { value: "beta@example.com" } } }), true);
      await waitIdle();
      assert.equal(av.handleAccountSubmit({ dataset: { form: "account-code" }, elements: { code: { value: "654321" } } }), true);
      const mismatchHtml = await waitIdle();

      // Ownership boundary enforced: zero pushes to Account B, Account A stays owner, Account A metadata hidden.
      assert.equal(cloudByUser["user-b"].has('notes|"note-a-1"'), false, "Account A data must NEVER upload to Account B");
      assert.equal(networkLog.some((c) => c.path === "/rest/v1/rpc/push"), false, "no push call allowed under ownership mismatch");
      assert.equal(await db.getDevice("accountOwner"), "user-a");
      assert.equal(av.accountLinked(), false);
      assert.equal(av.accountOther(), true);
      assert.equal(av.accountError(), "", "Account A sync error must not leak via accountError()");
      assert.match(mismatchHtml, /beta@example\.com/);
      assert.match(mismatchHtml, /Last synced<\/dt><dd>not yet<\/dd>/, "Account A lastSyncedAt must not leak to Account B");
      assert.doesNotMatch(mismatchHtml, /Account A expired session error/, "Account A error must not render for Account B");
      assert.match(mismatchHtml, /data-act="account-erase"/);
      assert.doesNotMatch(mismatchHtml, /data-act="account-sync"/);

      // 3. Simulated page reload before erase: ownership block stays visible, auto-sync refuses to run.
      mem.closeAllHandles();
      networkLog.length = 0;
      await av.loadAccountStatus();
      await av.accountAutoSync(new Date("2026-12-30T00:00:00.000Z"));
      assert.equal(networkLog.length, 0, "auto-sync must make zero network calls when another account owns local data");
      assert.equal(av.accountOther(), true);
      assert.equal(av.accountLinked(), false);
      assert.equal(av.accountError(), "");

      // Failure between the two databases must leave account A's records locked.
      mem.stats.failClear = true;
      confirmQueue = [() => true];
      assert.equal(av.handleAccountAct("account-erase"), true);
      assert.match(await waitIdle(), /Simulated storage failure/);
      mem.stats.failClear = false;
      mem.closeAllHandles();
      assert.equal(await db.getDevice("accountOwner"), "user-a");
      assert.deepEqual((await db.getAll("notes")).map(n => n.id), ["note-a-1"]);
      await av.accountAutoSync(new Date("2026-12-30T00:00:00.000Z"));
      assert.equal(networkLog.length, 0);
      assert.equal(erases, 0);

      // 4. Account B clicks "Erase this phone's data…": verify quota-safe erase + Account B restore.
      // The restore and its retry marker must not depend on a second settings write.
      mem.stats.failSetDeviceKeys.add("notesPending");
      const putsBeforeErase = mem.stats.putCalls;
      let putsAtEraseCallback = null;
      let statusAtEraseCallback = null;
      av.setAccountHooks({
        demo: () => false,
        rerender: async () => { rerenders++; },
        restored: async () => { restores++; },
        erased: async () => {
          erases++;
          putsAtEraseCallback = mem.stats.putCalls;
          statusAtEraseCallback = { linked: av.accountLinked(), other: av.accountOther(), error: av.accountError() };
        },
      });

      confirmQueue = [(msg) => { assert.match(msg, /Erase all tane data/); return true; }];
      assert.equal(av.handleAccountAct("account-erase"), true);
      const afterEraseHtml = await waitIdle();

      assert.equal(erases, 1);
      assert.equal(putsAtEraseCallback, putsBeforeErase, "eraseLocal must perform ZERO IndexedDB put() writes (quota-safe)");
      assert.deepEqual(statusAtEraseCallback, { linked: false, other: false, error: "" }, "eraseLocal clears in-memory account status before hooks.erased() renders");
      assert.equal(restores, 1, "the restored records must be visible immediately");
      assert.ok(await db.getMeta("notesPending", null), "restored records must be queued for upload");

      // Zero Account A remnants anywhere in IndexedDB or tane-device!
      assert.equal(await db.get("library", "current"), undefined, "Account A library erased");
      assert.equal(await db.getMeta("deviceNote", null), null, "Account A meta erased");
      assert.equal(await db.getDevice("githubToken", null), null, "Account A GitHub token erased");
      assert.equal(await db.getDevice("accountOwner", null), "user-b");
      assert.deepEqual((await db.getAll("notes")).map((n) => n.id), ["note-b-1"], "ONLY Account B note exists locally");
      assert.equal(cloudByUser["user-b"].has('notes|"note-a-1"'), false, "Account A data never touched Account B cloud");
      assert.match(afterEraseHtml, /data-act="account-sync"/);
      assert.doesNotMatch(afterEraseHtml, /data-act="account-erase"/);

      // 5. Simulated page reload after erase: Account B linked cleanly, zero mismatch.
      mem.closeAllHandles();
      await av.loadAccountStatus();
      assert.equal(av.accountLinked(), true);
      assert.equal(av.accountOther(), false);
      assert.equal(av.accountError(), "");
      assert.deepEqual((await db.getAll("notes")).map((n) => n.id), ["note-b-1"]);

      // A tab that survived the erase must not adopt B's generation for a manual sync.
      av.setAccountHooks({ era: () => "previous-generation" });
      networkLog.length = 0;
      assert.equal(av.handleAccountAct("account-sync"), true);
      assert.match(await waitIdle(), /Reload before syncing/);
      assert.equal(networkLog.length, 0);
    });
  } finally {
    globalThis.fetch = prevFetch;
    globalThis.confirm = prevConfirm;
  }
});

// Each test gets its own Account module (including the displayed identity),
// storage and fake service. No real account, browser or network is involved.
const fakeSession = id => ({
  user: { id, email: id + "@example.com" }, accessToken: "access-" + id,
  refreshToken: "refresh-" + id, expiresAt: Date.now() + 3600000,
});
async function accountFixture(t, run) {
  const av = await import("../account-view.js?test-account-cfg=1&case=" + encodeURIComponent(t.name));
  await withMemoryIDB(async mem => {
    let era = await db.ensureSyncEra();
    av.setAccountHooks({ demo: () => false, era: () => era, erased: async () => { era = await db.ensureSyncEra(); } });
    const requests = [], prompts = [];
    const previous = globalThis.confirm;
    const service = {
      reply: () => Response.json([]),
      confirm: msg => !msg.includes("Also erase"),
    };
    globalThis.confirm = msg => { prompts.push(msg); return service.confirm(msg); };
    t.after(() => { if (previous === undefined) delete globalThis.confirm; else globalThis.confirm = previous; });
    t.mock.method(globalThis, "fetch", async (url, init) => {
      const path = new URL(url).pathname;
      requests.push(path);
      return service.reply(path, init);
    });
    const act = async action => {
      if (typeof action === "string") av.handleAccountAct(action);
      else av.handleAccountSubmit(action);
      await new Promise(resolve => setImmediate(resolve));
      const html = await av.accountSection();
      assert.doesNotMatch(html, /Working…/);
      return html;
    };
    await run({ av, mem, service, requests, prompts, act });
  });
}

const seedAccount = async (session = fakeSession("first")) => {
  await db.updateSyncDevice({ accountSession: session, accountOwner: session.user.id });
  await db.putMine([{ store: "notes", record: { id: "one", text: "Synthetic note" } }], "2026-01-01T00:00:00Z");
};

for (const scenario of ["zero accepted", "new note during push", "new note during logout", "malformed same-key record", "mismatched deletion"]) {
  test("sign-out warns before losing unsynced data: " + scenario, t => accountFixture(t, async ({ act, prompts, service, requests }) => {
    await seedAccount();
    service.reply = async path => {
      if (path === "/rest/v1/records" && ["malformed same-key record", "mismatched deletion"].includes(scenario)) {
        const edited_at = "2026-01-02T00:00:00Z";
        const deleted = scenario === "mismatched deletion";
        const data = deleted ? { id: tombstoneId("notes", "two"), store: "notes", key: "two", at: edited_at }
          : { id: "one", text: 42, editedAt: edited_at };
        return Response.json([{ store: "notes", key: '"one"', data, edited_at, deleted }]);
      }
      const push = path.endsWith("/push");
      if ((push && scenario === "new note during push") || (path.endsWith("/logout") && scenario === "new note during logout")) {
        await db.putMine([{ store: "notes", record: { id: "two", text: "Late edit" } }]);
      }
      return Response.json(push ? (scenario === "zero accepted" ? 0 : 1) : []);
    };
    await act("account-signout");
    assert.equal(await db.getDevice("accountSession", null), null);
    assert.match(prompts[1], /unsynced|not.*synced/i);
    assert.match(prompts[1], /cancel/i);
    assert.doesNotMatch(prompts[1], /keeps its copy/i);
    assert.equal((await db.get("notes", "one")).text, "Synthetic note");
    if (scenario.startsWith("new note")) assert.equal((await db.get("notes", "two")).text, "Late edit");
    if (scenario !== "new note during logout") assert.equal(await db.getDevice("accountLastSyncedAt", null), null);
    if (scenario.includes("malformed") || scenario.includes("mismatched")) assert.ok(!requests.includes("/rest/v1/rpc/push"));
  }));
}

for (const accepted of [0, 1]) {
  test("explicitly confirmed shared-phone erase after accepting " + accepted + " of 1", t => accountFixture(t, async ({ act, prompts, service }) => {
    await seedAccount();
    service.reply = path => Response.json(path.endsWith("/push") ? accepted : []);
    service.confirm = () => true;
    assert.match(await act("account-signout"), /data erased/i);
    assert.match(prompts[1], accepted ? /keeps its copy/i : /unsynced edits will be lost/i);
    assert.equal(await db.getDevice("accountOwner", null), null);
    assert.deepEqual(await db.getAll("notes"), []);
  }));
}

test("an unreadable logout snapshot keeps phone data without offering to erase", t => accountFixture(t, async ({ act, prompts, service, mem }) => {
  await seedAccount();
  service.reply = path => {
    if (path.endsWith("/logout")) mem.stats.failReadStore = "notes";
    return Response.json(path.endsWith("/push") ? 1 : []);
  };
  service.confirm = () => true;
  assert.match(await act("account-signout"), /could not check for unsynced edits/i);
  assert.equal(prompts.length, 1);
  assert.equal(await db.getDevice("accountOwner"), "first");
  assert.equal((await db.get("notes", "one")).text, "Synthetic note");
}));

test("a new edit after the erase prompt prevents the entire clear", t => accountFixture(t, async ({ act, prompts, service, mem }) => {
  await seedAccount();
  service.reply = path => Response.json(path.endsWith("/push") ? 1 : []);
  service.confirm = msg => {
    if (msg.includes("Also erase")) {
      // A second tab commits after this tab has decided what the user confirmed.
      const notes = mem.databases.get(db.DB_NAME).stores.get("notes");
      notes.rows.set("two", { id: "two", text: "Late edit" });
    }
    return true;
  };
  const html = await act("account-signout");
  assert.match(prompts[1], /keeps its copy|synced/i);
  assert.match(html, /could not be erased/i);
  assert.equal(mem.stats.clearCalls, 0);
  assert.equal(await db.getDevice("accountOwner"), "first");
  assert.equal((await db.get("notes", "two")).text, "Late edit");
}));

for (const method of ["code", "link"]) {
  test("a delayed sign-in cannot replace a newer session: " + method, t => accountFixture(t, async ({ av, act, service, requests }) => {
    const replacement = fakeSession("second");
    service.reply = async path => {
      if (path.endsWith("/otp")) return Response.json({});
      await db.setDevice("accountSession", replacement);
      const { user } = fakeSession("first");
      return Response.json(path.endsWith("/verify") ? { user, access_token: "first", refresh_token: "older" } : user);
    };
    if (method === "link") await av.acceptSignInLink("#access_token=first&refresh_token=older");
    else {
      await act({ dataset: { form: "account-email" }, elements: { email: { value: "first@example.com" } } });
      await act({ dataset: { form: "account-code" }, elements: { code: { value: "123456" } } });
    }
    assert.deepEqual(await db.getDevice("accountSession"), replacement);
    assert.equal(requests.some(p => p.startsWith("/rest/")), false);
    assert.match(await av.accountSection(), /account on this phone changed/i);
  }));
}

for (const action of ["account-signout", "account-delete", "account-sync"]) {
  test("a tab from before erase cannot act on a replacement session: " + action, t => accountFixture(t, async ({ act, requests, prompts }) => {
    const replacement = { ...fakeSession("second"), expiresAt: 0 };
    await db.setMeta("syncEra", "after-erase");
    await seedAccount(replacement);
    const html = await act(action);
    assert.deepEqual(requests, []);
    assert.deepEqual(prompts, []);
    assert.deepEqual(await db.getDevice("accountSession"), replacement);
    assert.match(html, /reload/i);
  }));
}

test("a rendered account action cannot sign out a replacement in the same generation", t => accountFixture(t, async ({ av, act, requests }) => {
  await seedAccount();
  await av.accountSection();
  const replacement = fakeSession("second");
  await db.setDevice("accountSession", replacement);
  await act("account-signout");
  assert.deepEqual(requests, []);
  assert.deepEqual(await db.getDevice("accountSession"), replacement);
}));

test("a new sign-in for the same user survives an in-flight logout", t => accountFixture(t, async ({ act, prompts, service }) => {
  await seedAccount();
  const replacement = { ...fakeSession("first"), refreshToken: "new-session" };
  service.reply = async path => {
    if (path.endsWith("/logout")) await db.setDevice("accountSession", replacement);
    return Response.json(path.endsWith("/push") ? 1 : []);
  };
  assert.match(await act("account-signout"), /account on this phone changed/i);
  assert.deepEqual(await db.getDevice("accountSession"), replacement);
  assert.equal(prompts.length, 1);
}));

test("a partial automatic sync preserves the last good timestamp and retries", t => accountFixture(t, async ({ av, service }) => {
  await seedAccount();
  await db.delMine([{ store: "notes", key: "gone" }]);
  const previous = "2025-12-01T09:00:00.000Z";
  await db.setDevice("accountLastSyncedAt", previous);
  let accepted = 1;
  service.reply = path => Response.json(path.endsWith("/push") ? accepted : []);
  await av.accountAutoSync();
  assert.match(av.accountError(), /1 of 2/);
  assert.equal(await db.getDevice("accountLastSyncedAt"), previous);
  accepted = 2;
  await av.accountAutoSync();
  assert.equal(av.accountError(), "");
  assert.notEqual(await db.getDevice("accountLastSyncedAt"), previous);
}));

test("invalid upload acknowledgements never count as a completed sync", t => accountFixture(t, async ({ act, service }) => {
  await seedAccount();
  for (const value of [true, [1], -1, 0.5, 2, null]) {
    service.reply = path => Response.json(path.endsWith("/push") ? value : []);
    assert.match(await act("account-sync"), /did not confirm/i);
    assert.equal(await db.getDevice("accountLastSyncedAt", null), null);
  }
}));

test("automatic sync reports a local edit made while another row was uploading", t => accountFixture(t, async ({ av, service }) => {
  await seedAccount();
  service.reply = async path => {
    if (!path.endsWith("/push")) return Response.json([]);
    await db.putMine([{ store: "notes", record: { id: "two", text: "Late edit" } }]);
    return Response.json(1);
  };
  await av.accountAutoSync();
  assert.match(av.accountError(), /changed while syncing/i);
  assert.equal(await db.getDevice("accountLastSyncedAt", null), null);
}));

test("a first upload retry cannot include deletions made after consent", async t => {
  const av = await import("../account-view.js?test-account-cfg=1&consent-retry");
  av.setAccountHooks({ demo: () => false });
  await withMemoryIDB(async () => {
    await db.delMine([{ store: "notes", key: "first" }]);
    const user = { id: "first", email: "first@example.com" };
    await db.setDevice("accountSession", { user, refreshToken: "mock", expiresAt: Date.now() + 3600000 });
    const sizes = [];
    t.mock.method(globalThis, "fetch", async (url, init) => {
      if (url.includes("/auth/v1/token")) return Response.json({ user, access_token: "new", refresh_token: "next", expires_in: 3600 });
      if (!url.includes("/rpc/push")) return Response.json([]);
      sizes.push(JSON.parse(init.body).rows.length);
      if (sizes.length === 2) return Response.json(1);
      await db.delMine([{ store: "notes", key: "later" }]);
      return Response.json({}, { status: 401 });
    });
    const previous = globalThis.confirm;
    globalThis.confirm = () => true;
    t.after(() => { if (previous === undefined) delete globalThis.confirm; else globalThis.confirm = previous; });
    av.handleAccountAct("account-sync");
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(sizes, [1, 1]);
    assert.equal((await db.getAll("deleted")).length, 2);
  });
});

test("a deletion alone needs consent and a lost upload response cannot release ownership", async t => {
  const av = await import("../account-view.js?test-account-cfg=1&deletion");
  av.setAccountHooks({ demo: () => false });
  await withMemoryIDB(async () => {
    await db.delMine([{ store: "notes", key: "gone" }]);
    const session = { user: { id: "first", email: "first@example.com" }, expiresAt: Date.now() + 3600000 };
    await db.setDevice("accountSession", session);
    const requests = [];
    t.mock.method(globalThis, "fetch", async url => {
      requests.push(new URL(url).pathname);
      if (url.includes("/rpc/push")) throw new Error("Simulated lost response");
      return Response.json([]);
    });
    let approve = false;
    const prompts = [];
    const previous = globalThis.confirm;
    globalThis.confirm = msg => { prompts.push(msg); return approve; };
    t.after(() => { if (previous === undefined) delete globalThis.confirm; else globalThis.confirm = previous; });
    const act = async action => {
      av.handleAccountAct(action);
      await new Promise(resolve => setImmediate(resolve));
      return av.accountSection();
    };
    await act("account-sync");
    assert.match(prompts[0], /1 record/);
    assert.deepEqual(requests, []);
    assert.equal(await db.getDevice("accountOwner", null), null);
    approve = true;
    await act("account-sync");
    assert.deepEqual(requests, ["/rest/v1/records", "/rest/v1/rpc/push"]);
    assert.equal(await db.getDevice("accountOwner"), "first");
    assert.match(await act("account-erase"), /account on this phone changed/);
    assert.equal((await db.getAll("deleted")).length, 1);
    await db.setDevice("accountSession", { ...session, user: { id: "second" } });
    await act("account-sync");
    assert.equal(requests.length, 2);
  });
});

test("a failed link change preserves current sync state and a stale tab cannot remove a newer link", async () => {
  await withMemoryIDB(async (mem) => {
    const opts = { db, online: () => false, fetchFn: async () => Response.json({ private: true }) };
    const first = createMine(opts);
    await first.load();
    await first.saveNote({ id: "test", text: "Synthetic offline edit" });
    mem.stats.failSetDeviceKeys.add("githubToken");
    await assert.rejects(first.changeLink("one"), /Quota/);
    assert.equal(first.status.pending, true);
    assert.equal(first.status.linked, false);
    mem.stats.failSetDeviceKeys.clear();
    await first.changeLink("one");
    const second = createMine(opts);
    await second.load();
    mem.stats.failDeleteKey = "githubToken";
    await assert.rejects(first.changeLink(null), /delete failure/);
    assert.equal(first.status.linked, true);
    assert.equal(first.status.pending, true);
    assert.equal(await db.getDevice("githubToken"), "one");
    mem.stats.failDeleteKey = null;
    await second.changeLink(null);
    await second.changeLink("two");
    await assert.rejects(first.changeLink(null), /Reload/);
    assert.equal(await db.getDevice("githubToken"), "two");
  });
});

test("an access check finishing after another tab erased the phone cannot restore the old link", async () => {
  await withMemoryIDB(async () => {
    const mine = createMine({ db, online: () => false, fetchFn: async () => {
      await db.replaceAll(Object.fromEntries(Object.keys(db.KEY_PATHS).map(n => [n, []])));
      await db.ensureSyncEra();
      return Response.json({ private: true });
    } });
    await mine.load();
    await assert.rejects(mine.changeLink("stale"), /Reload/);
    assert.equal(await db.getDevice("githubToken", null), null);
  });
});

test("offline edits survive a full settings database and an older tab finishing its upload", async () => {
  await withMemoryIDB(async (mem) => {
    await db.setDevice("githubToken", "synthetic");
    await db.setDevice("notesSyncedAt", new Date().toISOString());
    mem.stats.failSetDeviceKeys.add("notesPending");
    const writer = createMine({ db, online: () => false });
    await writer.load();
    await writer.saveNote({ id: "first", text: "First synthetic draft" });
    const uploads = [];
    const fetchFn = async (url, init) => {
      if (init.method === "PUT") {
        const backup = JSON.parse(Buffer.from(JSON.parse(init.body).content, "base64"));
        uploads.push(backup.stores.notes.map(n => n.id).sort());
        if (uploads.length === 1) await writer.saveNote({ id: "later", text: "Second synthetic draft" });
        return Response.json({ content: { sha: "new" } });
      }
      return url.endsWith("latest.json") ? new Response(null, { status: 404 }) : Response.json({ private: true });
    };
    mem.closeAllHandles();
    const tab = createMine({ db, online: () => false, fetchFn });
    await tab.load();
    assert.equal(tab.status.pending, true);
    assert.equal((await tab.sync()).ok, true);
    assert.equal(tab.status.pending, true, "the later edit still needs to go out");
    mem.closeAllHandles();
    const reopened = createMine({ db, online: () => true, fetchFn });
    await reopened.load();
    await reopened.autoSync();
    assert.deepEqual(uploads, [["first"], ["first", "later"]]);
    assert.equal(reopened.status.pending, false);
  });
});

test("a failed import rolls back every change and a tombstone-only import queues a retry", async () => {
  await withMemoryIDB(async (mem) => {
    const era = await db.ensureSyncEra();
    const first = { id: "first", text: "Keep this synthetic note" };
    await db.put("notes", first);
    const local = await db.dump(FILE_STORES);
    const tombstone = { id: tombstoneId("notes", "gone"), store: "notes", key: "gone", at: "2026-01-01T00:00:00Z" };
    const incoming = { notes: [{ id: "second", text: "Synthetic addition" }], deleted: [tombstone] };
    const apply = stores => db.applyChanges(diffStores(local, mergeStores(local, stores, db.KEY_PATHS), db.KEY_PATHS),
      { expectEra: era, markPending: true });
    mem.stats.failPutKey = tombstone.id;
    await assert.rejects(apply(incoming), /QuotaExceeded/);
    assert.deepEqual(await db.dump(FILE_STORES), local);
    const mine = createMine({ db, online: () => false });
    await mine.load();
    assert.equal(mine.status.pending, false);
    mem.stats.failPutKey = null;
    const result = await apply({ deleted: [tombstone] });
    assert.equal(result.applied, 0);
    assert.equal(result.changed, true);
    await mine.refresh();
    assert.equal(mine.status.pending, true);
    assert.deepEqual(await db.getAll("deleted"), [tombstone]);
  });
});

test("the Data sheet distinguishes empty, unavailable, rolled back and saved-but-not-refreshed backups", async () => {
  await withMemoryIDB(async (mem) => {
    const { initDataSheet, openDataSheet } = await import("../data-view.js");
    const previous = { document: globalThis.document, confirm: globalThis.confirm };
    const handlers = {};
    const sheet = { addEventListener() {} };
    const message = {};
    const elements = {
      "#data-sheet": sheet, "#data-msg": message,
      "#data-dialog": { open: true, addEventListener() {} },
      "#import-file": { addEventListener: (event, handler) => { handlers[event] = handler; } },
    };
    globalThis.document = { querySelector: sel => elements[sel] };
    globalThis.confirm = () => true;
    try {
      const mine = createMine({ db, online: () => false });
      await mine.load();
      initDataSheet({ mine, state: {} });
      await openDataSheet();
      assert.match(sheet.innerHTML, /nothing yet/);
      await mine.saveNote({ id: "initial", text: "Synthetic original" });
      await openDataSheet();
      assert.match(sheet.innerHTML, /1 record/);
      const file = { text: async () => JSON.stringify(buildBackup({ notes: [{ id: "extra", text: "Synthetic import" }] })) };
      const perform = () => handlers.change({ target: { files: [file] } });
      mem.stats.failPutKey = "notesPending";
      await perform();
      assert.match(message.textContent, /Import failed, nothing changed/);
      assert.equal(await db.get("notes", "extra"), undefined);
      mem.stats.failPutKey = null;
      mine.refresh = async () => { throw new Error("Simulated refresh failure"); };
      await perform();
      assert.match(message.textContent, /backup was merged.*Reload/);
      assert.equal((await db.get("notes", "extra")).text, "Synthetic import");
      await db.replaceAll(Object.fromEntries(Object.keys(db.KEY_PATHS).map(n => [n, []])));
      await openDataSheet();
      assert.match(sheet.innerHTML, /count unavailable/);
      await perform();
      assert.match(message.textContent, /Reload before importing/);
      assert.deepEqual(await db.getAll("notes"), []);
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete globalThis[key]; else globalThis[key] = value;
      }
    }
  });
});

test("refreshing while a note is open keeps the draft available and protects the newer version", async () => {
  await withMemoryIDB(async () => {
    const { initNoteSheet, editNote } = await import("../note-sheet.js");
    const previous = globalThis.document;
    const handlers = {}, message = {};
    const dialog = { open: true, addEventListener() {}, close() { this.open = false; } };
    const elements = {
      "#note-sheet": { addEventListener: (event, fn) => { handlers[event] = fn; }, querySelector: () => null },
      "#note-dialog": dialog, "#note-links-wrap": {}, "#note-msg": message,
    };
    globalThis.document = { querySelector: sel => elements[sel] };
    try {
      const mine = createMine({ db, online: () => false });
      await mine.load();
      await mine.saveNote({ id: "shared", text: "Synthetic draft", links: [] });
      initNoteSheet({ mine, index: () => null });
      editNote("shared");
      handlers.input({ target: { id: "note-text", value: "Unsaved changes" } });
      await db.put("notes", { id: "shared", text: "Newer text", links: [] });
      await mine.refresh();
      handlers.submit({ preventDefault() {} });
      await new Promise(resolve => setImmediate(resolve));
      assert.match(message.textContent, /changed elsewhere/);
      assert.equal(dialog.open, true);
      assert.equal((await db.get("notes", "shared")).text, "Newer text");
    } finally {
      if (previous === undefined) delete globalThis.document; else globalThis.document = previous;
    }
  });
});

test("an older note draft cannot overwrite, delete, promote or revive a newer tab's work", async () => {
  await withMemoryIDB(async () => {
    const current = createMine({ db, online: () => false });
    const older = createMine({ db, online: () => false });
    await current.load();
    await current.saveNote({ id: "shared", text: "Initial synthetic draft", links: [] });
    await older.load();
    const draft = { ...older.api().note("shared"), text: "Stale edit" };
    await current.saveNote({ ...current.api().note("shared"), text: "Current edit" });
    await assert.rejects(older.saveNote(draft), /changed/);
    await assert.rejects(older.deleteNote("shared"), /changed/);
    await assert.rejects(older.promote(draft), /changed/);
    assert.equal((await db.get("notes", "shared")).text, "Current edit");
    assert.deepEqual(await db.getAll("myIdeas"), []);
    await current.deleteNote("shared");
    await assert.rejects(older.saveNote(draft), /changed/);
    assert.deepEqual(await db.getAll("notes"), []);
  });
});

test("a suspended tab cannot add, delete or prefetch data after an erase, even if the same user signs back in", async () => {
  await withMemoryIDB(async () => {
    await db.setDevice("githubToken", "synthetic");
    await db.setDevice("accountOwner", "same-user");
    let requests = 0;
    const old = createMine({ db, online: () => false, fetchFn: async () => { requests++; throw Error(); } });
    await old.load();
    await db.replaceAll(Object.fromEntries(Object.keys(db.KEY_PATHS).map(n => [n, []])));
    const fresh = createMine({ db, online: () => false });
    await fresh.load();
    assert.notEqual(fresh.era, old.era);
    await fresh.saveNote({ id: "shared", text: "current" });
    await assert.rejects(old.refresh(), /Reload/);
    assert.notEqual(fresh.era, old.era);
    await assert.rejects(old.saveNote({ id: "stale", text: "old" }), /Reload/);
    await assert.rejects(old.deleteNote("shared"), /Reload/);
    await assert.rejects(db.replaceAll(Object.fromEntries(Object.keys(db.KEY_PATHS).map(n => [n, []])), old.era), /Reload/);
    await assert.rejects(db.put("library", { id: "current" }, old.era), /Reload/);
    await old.recordVisit("idea", "old");
    assert.equal((await old.sync()).ok, false);
    assert.equal(requests, 0);
    assert.equal((await db.get("notes", "shared")).text, "current");
    for (const store of ["library", "deleted", "visits"]) assert.deepEqual(await db.getAll(store), []);
    assert.equal((await db.getAll("notes")).length, 1);
  });
});

test("in-flight tane-data notes sync invalidated by eraseLocal cannot contaminate Account B even at the transaction boundary", async () => {
  await withMemoryIDB(async () => {
    const remoteA = buildBackup({
      notes: [{ id: "remote-only-a", text: "Account A private remote note", createdAt: "2026-12-01T00:00:00Z", editedAt: "2026-12-01T00:00:00Z" }],
    }, new Date("2026-12-01T00:00:00Z"));
    const remoteJson = JSON.stringify(remoteA);

    function makePrivateRepoFetch({ pauseOnPut = false } = {}) {
      let putCount = 0;
      let releasePutStarted;
      const putStarted = new Promise((r) => { releasePutStarted = r; });
      let allowPutFinish;
      const putGate = new Promise((r) => { allowPutFinish = r; });
      const fetchFn = async (url, init = {}) => {
        const u = new URL(url);
        const method = (init.method || "GET").toUpperCase();
        const accept = init.headers?.Accept || "";
        // Repository privacy check (GET /repos/syoon291/tane-data)
        if (method === "GET" && u.pathname.endsWith("/repos/syoon291/tane-data")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ private: true, permissions: { push: true } }),
            text: async () => "",
          };
        }
        // app/latest.json metadata (object media type)
        if (method === "GET" && u.pathname.endsWith("/contents/app/latest.json") && accept.includes("object+json")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ sha: "sha-account-a-1" }),
            text: async () => "",
          };
        }
        // app/latest.json raw text
        if (method === "GET" && u.pathname.endsWith("/contents/app/latest.json")) {
          return {
            ok: true,
            status: 200,
            json: async () => JSON.parse(remoteJson),
            text: async () => remoteJson,
          };
        }
        // PUT merged app/latest.json
        if (method === "PUT" && u.pathname.endsWith("/contents/app/latest.json")) {
          putCount++;
          if (pauseOnPut) {
            releasePutStarted();
            await putGate;
          }
          return {
            ok: true,
            status: 200,
            json: async () => ({ content: { sha: "sha-account-a-2" } }),
            text: async () => "",
          };
        }
        return { ok: false, status: 404, json: async () => ({ message: "not found" }), text: async () => "" };
      };
      return { fetchFn, putStarted, finishPut: () => allowPutFinish(), getPutCount: () => putCount };
    }

    // Interleaving A: erase + switch to Account B happens while mergeSync PUT is in flight.
    await db.setDevice("githubToken", "test-account-a");
    await db.setDevice("accountOwner", "user-a");
    const mockA = makePrivateRepoFetch({ pauseOnPut: true });
    const mineA = createMine({ demo: false, online: () => true, db, fetchFn: mockA.fetchFn });
    await mineA.load();
    const syncA = mineA.sync();
    await mockA.putStarted;

    mineA.cancelSync();
    await db.updateSyncDevice({}, ["githubToken", "notesSha", "notesSyncedAt", "notesSyncError", "notesPending", "accountOwner"]);
    await db.replaceAll(Object.fromEntries(Object.keys(db.KEY_PATHS).map((n) => [n, []])));
    await db.setDevice("accountOwner", "user-b");
    await db.put("notes", { id: "note-b-clean", text: "Account B only", createdAt: "2026-12-05T00:00:00Z", editedAt: "2026-12-05T00:00:00Z" });

    mockA.finishPut();
    const resA = await syncA;
    assert.equal(mockA.getPutCount(), 1, "valid private-repo mock must reach PUT mergeSync");
    assert.equal(resA.ok, false);
    assert.deepEqual((await db.getAll("notes")).map((n) => n.id), ["note-b-clean"]);
    assert.equal(await db.getDevice("notesSha", null), null);
    assert.equal(await db.getDevice("notesSyncedAt", null), null);
    assert.equal(await db.getDevice("notesSyncError", null), null);

    // Interleaving B: erase + switch to Account B happens AFTER mergeSync succeeds, right at the applyChanges transaction boundary!
    await db.replaceAll(Object.fromEntries(Object.keys(db.KEY_PATHS).map((n) => [n, []])));
    await db.updateSyncDevice({}, ["githubToken", "notesSha", "notesSyncedAt", "notesSyncError", "notesPending", "accountOwner"]);
    await db.setDevice("githubToken", "test-account-a");
    await db.setDevice("accountOwner", "user-a");

    const mockB = makePrivateRepoFetch({ pauseOnPut: false });
    let triggeredBoundaryErase = false;
    const wrappedDb = {
      ...db,
      applyChanges: async (changes, opts) => {
        if (!triggeredBoundaryErase) {
          triggeredBoundaryErase = true;
          // Erase and switch to Account B right as applyChanges enters its write boundary.
          mineB.cancelSync();
          await db.updateSyncDevice({}, ["githubToken", "notesSha", "notesSyncedAt", "notesSyncError", "notesPending", "accountOwner"]);
          await db.replaceAll(Object.fromEntries(Object.keys(db.KEY_PATHS).map((n) => [n, []])));
          await db.setDevice("accountOwner", "user-b");
          await db.put("notes", { id: "note-b-boundary", text: "Account B boundary", createdAt: "2026-12-06T00:00:00Z", editedAt: "2026-12-06T00:00:00Z" });
        }
        return db.applyChanges(changes, opts);
      },
    };
    const mineB = createMine({ demo: false, online: () => true, db: wrappedDb, fetchFn: mockB.fetchFn });
    await mineB.load();
    const resB = await mineB.sync();
    assert.equal(mockB.getPutCount(), 1, "Interleaving B must exercise full private-repo mergeSync");
    assert.equal(triggeredBoundaryErase, true, "erase must fire at applyChanges boundary");
    assert.equal(resB.ok, false);
    assert.deepEqual((await db.getAll("notes")).map((n) => n.id), ["note-b-boundary"], "Account A remote record must NEVER land in Account B DB");
    assert.equal(await db.getDevice("notesSha", null), null, "stale notesSha must not be written after boundary erase");
    assert.equal(await db.getDevice("notesSyncedAt", null), null, "stale notesSyncedAt must not be written after boundary erase");
    assert.equal(await db.getDevice("notesSyncError", null), null, "stale notesSyncError must not be written after boundary erase");

    // Interleaving C (cross-tab, NO cancelSync): another tab erases and switches to Account B
    // AFTER Tab 1's stale() pre-check passes and right before applyChanges enters its IndexedDB tx.
    await db.replaceAll(Object.fromEntries(Object.keys(db.KEY_PATHS).map((n) => [n, []])));
    await db.updateSyncDevice({}, ["githubToken", "notesSha", "notesSyncedAt", "notesSyncError", "notesPending", "accountOwner"]);
    await db.setDevice("githubToken", "test-account-a");
    await db.setDevice("accountOwner", "user-a");

    const mockC = makePrivateRepoFetch({ pauseOnPut: false });
    let triggeredCrossTabErase = false;
    const crossTabWrappedDb = {
      ...db,
      applyChanges: async (changes, opts) => {
        if (!triggeredCrossTabErase) {
          triggeredCrossTabErase = true;
          // Simulate Tab 2 erasing + switching to Account B WITHOUT calling mineC.cancelSync() in Tab 1!
          await db.updateSyncDevice({}, ["githubToken", "notesSha", "notesSyncedAt", "notesSyncError", "notesPending", "accountOwner"]);
          await db.replaceAll(Object.fromEntries(Object.keys(db.KEY_PATHS).map((n) => [n, []])));
          await db.setDevice("accountOwner", "user-b");
          await db.put("notes", { id: "note-b-crosstab", text: "Account B cross-tab", createdAt: "2026-12-07T00:00:00Z", editedAt: "2026-12-07T00:00:00Z" });
        }
        return db.applyChanges(changes, opts);
      },
    };
    const mineC = createMine({ demo: false, online: () => true, db: crossTabWrappedDb, fetchFn: mockC.fetchFn });
    await mineC.load();
    const resC = await mineC.sync();
    assert.equal(mockC.getPutCount(), 1, "Interleaving C must exercise full private-repo mergeSync");
    assert.equal(triggeredCrossTabErase, true, "cross-tab erase must fire at applyChanges boundary");
    assert.equal(resC.ok, false);
    assert.deepEqual((await db.getAll("notes")).map((n) => n.id), ["note-b-crosstab"], "Cross-tab Account A remote record must NEVER land in Account B DB even without cancelSync");
    assert.equal(await db.getDevice("notesSha", null), null, "stale notesSha must not be written after cross-tab erase");
    assert.equal(await db.getDevice("notesSyncedAt", null), null, "stale notesSyncedAt must not be written after cross-tab erase");
    assert.equal(await db.getDevice("notesSyncError", null), null, "stale notesSyncError must not be written after cross-tab erase");

    // Interleaving D (cross-tab pre-dump upload attack): Tab 1 (Account A) passes its final
    // pre-dump stale() check and pauses right before dumpWithEra; Tab 2 erases A, links B,
    // writes B's secret note (and even establishes B's syncEra). Tab 1 resumes and MUST abort
    // before making ANY network/PUT call so B's records are never uploaded under A's credentials.
    await db.replaceAll(Object.fromEntries(Object.keys(db.KEY_PATHS).map((n) => [n, []])));
    await db.updateSyncDevice({}, ["githubToken", "notesSha", "notesSyncedAt", "notesSyncError", "notesPending", "accountOwner"]);
    await db.setDevice("githubToken", "test-account-a");
    await db.setDevice("accountOwner", "user-a");

    const mockD = makePrivateRepoFetch({ pauseOnPut: false });
    let fetchCallsD = 0;
    let triggeredPreDumpErase = false;
    const preDumpWrappedDb = {
      ...db,
      dumpWithEra: async (names) => {
        if (!triggeredPreDumpErase) {
          triggeredPreDumpErase = true;
          await db.updateSyncDevice({}, ["githubToken", "notesSha", "notesSyncedAt", "notesSyncError", "notesPending", "accountOwner"]);
          await db.replaceAll(Object.fromEntries(Object.keys(db.KEY_PATHS).map((n) => [n, []])));
          await db.setDevice("accountOwner", "user-b");
          await db.ensureSyncEra();
          await db.put("notes", { id: "note-b-secret", text: "Account B secret", createdAt: "2026-12-08T00:00:00Z", editedAt: "2026-12-08T00:00:00Z" });
        }
        return db.dumpWithEra(names);
      },
    };
    const mineD = createMine({
      demo: false,
      online: () => true,
      db: preDumpWrappedDb,
      fetchFn: async (...args) => { fetchCallsD++; return mockD.fetchFn(...args); },
    });
    await mineD.load();
    const resD = await mineD.sync();
    assert.equal(triggeredPreDumpErase, true, "pre-dump erase must fire right before dumpWithEra");
    assert.equal(resD.ok, false);
    assert.equal(fetchCallsD, 0, "Account A must make ZERO network requests after pre-dump cross-tab erase");
    assert.equal(mockD.getPutCount(), 0, "Account B's records must NEVER be uploaded under Account A's credentials");
    assert.deepEqual((await db.getAll("notes")).map((n) => n.id), ["note-b-secret"]);

    // Interleaving E: cross-tab erase + switch to Account B during mergeSync (after dumpWithEra,
    // right before PUT) aborts inside build(remote) with ZERO PUTs.
    await db.replaceAll(Object.fromEntries(Object.keys(db.KEY_PATHS).map((n) => [n, []])));
    await db.updateSyncDevice({}, ["githubToken", "notesSha", "notesSyncedAt", "notesSyncError", "notesPending", "accountOwner"]);
    await db.setDevice("githubToken", "test-account-a");
    await db.setDevice("accountOwner", "user-a");

    const mockE = makePrivateRepoFetch({ pauseOnPut: false });
    let erasedBeforePut = false;
    const mineE = createMine({
      demo: false,
      online: () => true,
      db,
      fetchFn: async (url, init = {}) => {
        const res = await mockE.fetchFn(url, init);
        // Trigger cross-tab erase right after GET raw latest.json, before mergeSync calls build() -> PUT.
        if (!erasedBeforePut && String(url).includes("/contents/app/latest.json") && String(init?.headers?.Accept || "").includes("raw")) {
          erasedBeforePut = true;
          await db.updateSyncDevice({}, ["githubToken", "notesSha", "notesSyncedAt", "notesSyncError", "notesPending", "accountOwner"]);
          await db.replaceAll(Object.fromEntries(Object.keys(db.KEY_PATHS).map((n) => [n, []])));
          await db.setDevice("accountOwner", "user-b");
          await db.put("notes", { id: "note-b-preput", text: "Account B pre-put", createdAt: "2026-12-09T00:00:00Z", editedAt: "2026-12-09T00:00:00Z" });
        }
        return res;
      },
    });
    await mineE.load();
    const resE = await mineE.sync();
    assert.equal(erasedBeforePut, true);
    assert.equal(resE.ok, false);
    assert.equal(mockE.getPutCount(), 0, "mergeSync must abort before PUT when account/era changed during GET");
    assert.deepEqual((await db.getAll("notes")).map((n) => n.id), ["note-b-preput"]);
  });
});

// ---------- 4. Mobile 320x568 & 390x844 CSS layout guardrails ----------

test("styles.css maintains 320x568 / 390x844 overflow-prevention rules and contrast floors", () => {
  const css = readFileSync(new URL("styles.css", REPO), "utf8");
  assert.deepEqual(contrastFailures(css), [], "all light and dark tokens meet WCAG contrast floors");
  assert.match(css, /\.switch::after\s*\{[^}]*inset:\s*-7px\s+0;/, "switch hit area must not overflow horizontally");
  assert.match(css, /\.facts\s+dd\s*\{[^}]*min-width:\s*0;[^}]*overflow-wrap:\s*anywhere;/, "Data sheet facts must wrap long emails at 320px");
  assert.match(css, /\.crumbs:has\(li:only-child\),\s*\.crumbs:has\(li:only-child\)\s+ol\s*\{/, "single-crumb ol stays visually hidden cleanly");
  assert.match(css, /\.nav-title\s*\{[^}]*visibility:\s*hidden;/, "unscrolled compact nav title is hidden");
  assert.match(css, /\.top\.scrolled\s+\.nav-title\s*\{[^}]*visibility:\s*visible;/, "scrolled compact nav title is visible");
  assert.match(css, /\.top,\s*\.nav-title,\s*\.top\.scrolled\s+\.nav-title\s*\{\s*transition:\s*none;\s*\}/, "reduced-motion disables scrolled nav-title transition");
  assert.doesNotMatch(css, /\.resume-ctx\s*\{[^}]*white-space:\s*nowrap/, "Continue card context wraps cleanly at 320px");
});

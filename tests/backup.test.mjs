import { test } from "node:test";
import assert from "node:assert/strict";
import { buildBackup, backupFileName, parseBackup, countRecords, APP_ID, SCHEMA, OWNER_STORES, FILE_STORES } from "../backup.js";
import { mergeStores, tombstoneId } from "../merge.js";

const now = new Date("2026-01-02T03:04:05.000Z");
const note = { id: "n1", text: "a made-up note", createdAt: "2026-01-01T00:00:00Z", links: [] };

test("a backup holds only the owner's stores: never the token, meta or the library", () => {
  const fakeToken = "github_pat_" + "x".repeat(40);
  const b = buildBackup({ notes: [note], meta: [{ key: "githubToken", value: fakeToken }], library: [{ id: "current", data: {} }], kv: [{ key: "githubToken", value: fakeToken }] }, now);
  assert.equal(b.app, APP_ID);
  assert.equal(b.schema, SCHEMA);
  assert.deepEqual(Object.keys(b.stores), FILE_STORES);
  assert.deepEqual(b.stores.notes, [note]);
  assert.deepEqual(b.stores.myIdeas, []);
  assert.ok(!JSON.stringify(b).includes("github_pat_"));
});

test("an exported backup parses back", () => {
  const r = parseBackup(JSON.stringify(buildBackup({ notes: [note] }, now)));
  assert.equal(r.ok, true);
  assert.deepEqual(r.backup.stores.notes, [note]);
  assert.deepEqual(countRecords(r.backup.stores), { notes: 1, myIdeas: 0, days: 0, marks: 0, visits: 0, collections: 0, collectionItems: 0, myVerses: 0, verseTies: 0, verseCards: 0, ambiances: 0, songs: 0 });
});

test("the file name is dated", () => {
  assert.equal(backupFileName(now), "tane-backup-2026-01-02.json");
});

test("rejects bad files with a message", () => {
  const bad = (v) => parseBackup(typeof v === "string" ? v : JSON.stringify(v));
  assert.match(bad("{x").error, /not valid JSON/);
  assert.match(bad({ app: "genki", schema: 1, stores: {} }).error, /not a tane backup/);
  assert.match(bad({ app: "tane", schema: 0, stores: {} }).error, /schema/);
  assert.match(bad({ app: "tane", schema: SCHEMA + 1, stores: {} }).error, /newer version/);
  assert.match(bad({ app: "tane", schema: 1, stores: { library: [] } }).error, /unknown section "library"/);
  assert.match(bad({ app: "tane", schema: 1, stores: { meta: [] } }).error, /unknown section "meta"/);
  assert.match(bad({ app: "tane", schema: 1, stores: {} }).error, /no data/);
  assert.match(bad({ app: "tane", schema: 1, stores: { notes: {} } }).error, /not a list/);
  assert.match(bad({ app: "tane", schema: 1, stores: { notes: [{ text: "no id" }] } }).error, /valid "id"/);
});

test("the delete tombstones travel in a backup, and a schema 1 file still imports", () => {
  const b = buildBackup({ notes: [], deleted: [{ id: 'notes:"n1"', store: "notes", key: "n1", at: "2026-11-21T10:00:00.000Z" }] });
  assert.equal(b.schema, SCHEMA);
  assert.equal(b.stores.deleted.length, 1);
  assert.ok(parseBackup(JSON.stringify(b)).ok);
  const old = parseBackup(JSON.stringify({ app: APP_ID, schema: 1, stores: { notes: [{ id: "n1", text: "x" }] } }));
  assert.ok(old.ok);
  assert.deepEqual(countRecords({ notes: [{ id: 1 }], deleted: [{ id: 2 }] }), { notes: 1, myIdeas: 0, days: 0, marks: 0, visits: 0, collections: 0, collectionItems: 0, myVerses: 0, verseTies: 0, verseCards: 0, ambiances: 0, songs: 0 });
});

test("a record with bad text or links is refused", () => {
  const file = (rec) => JSON.stringify({ app: "tane", schema: 2, stores: { notes: [rec] } });
  assert.equal(parseBackup(file({ id: "n1", text: 3 })).ok, false);
  assert.equal(parseBackup(file({ id: "n1", text: "ok", links: "x" })).ok, false);
  assert.equal(parseBackup(file({ id: "n1", text: "ok", links: [null] })).ok, false);
  assert.equal(parseBackup(file({ id: "n1", text: "ok", links: [] })).ok, true);
});

test("notes need text and tombstones need a store and a time", () => {
  const file = (stores) => JSON.stringify({ app: "tane", schema: 2, stores });
  assert.equal(parseBackup(file({ myIdeas: [{ id: "m1" }] })).ok, false);
  assert.equal(parseBackup(file({ deleted: [{ id: "notes:\"n1\"" }] })).ok, false);
  assert.equal(parseBackup(file({ deleted: [{ id: "notes:\"n1\"", store: "notes", key: "n1", at: "2026-01-01T00:00:00Z" }] })).ok, true);
});

test("rejects the whole backup when a deletion's id, store and key disagree", () => {
  const deletion = { id: tombstoneId("notes", note.id), store: "notes", key: note.id, at: now.toISOString() };
  for (const change of [{ key: "n2" }, { store: "myIdeas" }, { id: "notes:n1" }, { id: "notes:1", key: "1" }]) {
    const file = buildBackup({ notes: [note], deleted: [deletion, { ...deletion, ...change }] });
    const parsed = parseBackup(JSON.stringify(file));
    assert.equal(parsed.ok, false, JSON.stringify(change));
    assert.match(parsed.error, /deleted/);
  }
});

test("rejects deletions outside owner stores, invalid keys and unreadable times", () => {
  const rejected = (store, key, at = now.toISOString()) => {
    const deleted = [{ id: tombstoneId(store, key), store, key, at }];
    const parsed = parseBackup(JSON.stringify(buildBackup({ deleted })));
    assert.equal(parsed.ok, false, JSON.stringify(deleted));
    assert.match(parsed.error, /deleted/);
  };
  for (const store of ["meta", "library", "deleted", "unknown"]) rejected(store, note.id);
  for (const key of [undefined, null, "", false, {}, ["n1"]]) rejected("notes", key);
  for (const at of [null, 0, "", "bad date"]) rejected("notes", note.id, at);
});

test("schema 2 deletions still merge by exact key, including numbers and quoted strings", () => {
  const deleted = [0, 'n:"1"'].map(key => ({ id: tombstoneId("notes", key), store: "notes", key, at: now.toISOString() }));
  const parsed = parseBackup(JSON.stringify({ app: APP_ID, schema: 2, stores: { deleted } }));
  assert.equal(parsed.ok, true);
  const notes = [0, "0", 'n:"1"', "n1"].map(id => ({ ...note, id }));
  const restored = mergeStores({ notes }, parsed.backup.stores, { notes: "id" });
  assert.deepEqual(restored.notes.map(r => r.id), ["0", "n1"]);
  assert.deepEqual(restored.deleted, deleted);
});

// Backup format: build an export file of the owner's own data from a store
// dump, and parse/validate one before it replaces anything. Pure functions
// (no DOM, no IndexedDB) so they run under `node --test` as well as in the browser.
//
// Only the owner's stores travel (FILE_STORES: notes, myIdeas, days, marks,
// visits, collections, verses, music and the delete tombstones). The library is left out (it reloads from tane-data), and
// so is meta. The GitHub token lives in a separate device-only database
// (db.js) that a backup never reads. The same file format is what notes sync
// writes to tane-data app/latest.json.
import { TOMBSTONES, tombstoneId } from "./merge.js";
import { validAmbiance, validSong } from "./music.js";

export const APP_ID = "tane";
// Bump with DB_VERSION in db.js whenever the owner's stores change shape.
// 2: the "deleted" section (tombstones). 3: "marks" and "visits" (progress.js).
// 4: "collections" and "collectionItems" (collections.js).
// 5: "myVerses", "verseTies" and "verseCards" (verses.js, memorize.js).
// 6: "ambiances" and "songs" (music.js).
// Older files still import (they leave the stores they lack alone).
export const SCHEMA = 6;
export const OWNER_STORES = ["notes", "myIdeas", "days", "marks", "visits", "collections", "collectionItems", "myVerses", "verseTies", "verseCards", "ambiances", "songs"];
export const FILE_STORES = [...OWNER_STORES, TOMBSTONES];

// dump: { storeName: [records...] }; anything but the owner's stores is dropped.
export function buildBackup(dump, now = new Date()) {
  const stores = {};
  for (const name of FILE_STORES) stores[name] = Array.isArray(dump?.[name]) ? dump[name] : [];
  return { app: APP_ID, schema: SCHEMA, exportedAt: now.toISOString(), stores };
}

export function backupFileName(now = new Date()) {
  return `tane-backup-${now.toISOString().slice(0, 10)}.json`;
}

// Returns { ok: true, backup } or { ok: false, error } with a message fit to show.
// Every owner store has keyPath "id".
export function parseBackup(text) {
  let data;
  try { data = JSON.parse(text); }
  catch { return { ok: false, error: "That file is not valid JSON." }; }
  if (!data || typeof data !== "object" || Array.isArray(data) || data.app !== APP_ID) return { ok: false, error: "That file is not a tane backup." };
  if (!Number.isInteger(data.schema) || data.schema < 1) return { ok: false, error: "The backup has no valid schema version." };
  if (data.schema > SCHEMA) return { ok: false, error: "The backup comes from a newer version of tane. Update the app first." };
  return validateStores(data.stores) ?? { ok: true, backup: data };
}

// File imports and account restores share the same owner records. Return an
// error before merge or upload, or null if every supplied section is valid.
export function validateStores(stores) {
  if (!stores || typeof stores !== "object" || Array.isArray(stores)) return { ok: false, error: "The backup has no data." };
  for (const [name, records] of Object.entries(stores)) {
    if (!FILE_STORES.includes(name)) return { ok: false, error: `The backup has an unknown section "${name}".` };
    if (!Array.isArray(records)) return { ok: false, error: `The "${name}" section is not a list.` };
    if (records.some((r) => !r || typeof r !== "object" || Array.isArray(r))) return { ok: false, error: `The "${name}" section has a bad record.` };
    if (records.some((r) => !validKey(r.id))) return { ok: false, error: `The "${name}" section has a record without a valid "id".` };
    // Text and links must have the shape the views read, or one bad record could blank the Mine tab.
    if ((name === "notes" || name === "myIdeas") && records.some((r) => typeof r.text !== "string")) return { ok: false, error: `The "${name}" section has a record without text.` };
    // Marks and visits name the item they are about; the counts and priorities must be numbers.
    if ((name === "marks" || name === "visits") && records.some((r) => typeof r.kind !== "string" || typeof r.itemId !== "string")) return { ok: false, error: `The "${name}" section has a record without its item.` };
    if (name === "marks" && records.some((r) => ("priority" in r && ![0, 1, 2, 3].includes(r.priority)) || ("covered" in r && typeof r.covered !== "boolean"))) return { ok: false, error: `The "${name}" section has a bad priority or covered mark.` };
    if (name === "visits" && records.some((r) => "openCount" in r && !(Number.isInteger(r.openCount) && r.openCount >= 0))) return { ok: false, error: `The "${name}" section has a bad open count.` };
    // A day names the idea it showed; the ideas shown that day are a list of ids.
    if (name === "days" && records.some((r) => typeof r.ideaId !== "string" || ("shown" in r && (!Array.isArray(r.shown) || r.shown.some((x) => typeof x !== "string"))))) return { ok: false, error: `The "${name}" section has a day without its idea.` };
    // A collection has a name; a membership names its collection and the item.
    if (name === "collections" && records.some((r) => typeof r.name !== "string" || !r.name.trim())) return { ok: false, error: `The "${name}" section has a collection without a name.` };
    if (name === "collectionItems" && records.some((r) => typeof r.collectionId !== "string" || typeof r.type !== "string" || typeof r.itemId !== "string")) return { ok: false, error: `The "${name}" section has a record without its collection or item.` };
    // A verse has its reference; a tie names its verse, item and choice; a card its reference and due day.
    if (name === "myVerses" && records.some((r) => typeof r.reference !== "string" || !r.reference.trim() || ("text" in r && typeof r.text !== "string"))) return { ok: false, error: `The "${name}" section has a verse without its reference.` };
    if (name === "verseTies" && records.some((r) => typeof r.ref !== "string" || typeof r.type !== "string" || typeof r.itemId !== "string" || !["kept", "rejected", "added"].includes(r.choice))) return { ok: false, error: `The "${name}" section has a record without its verse, item or choice.` };
    if (name === "verseCards" && records.some((r) => typeof r.reference !== "string" || typeof r.due !== "string" || !(Number.isInteger(r.step) && r.step >= 0))) return { ok: false, error: `The "${name}" section has a card without its reference or schedule.` };
    // An ambiance names its item and a Spotify link; a song its item, its words and a whole play count.
    if (name === "ambiances" && records.some((r) => !validAmbiance(r))) return { ok: false, error: `The "${name}" section has an ambiance without its item or Spotify link.` };
    if (name === "songs" && records.some((r) => !validSong(r))) return { ok: false, error: `The "${name}" section has a song without its item, name or play count.` };
    if (name === TOMBSTONES && records.some((r) => !validTombstone(r))) return { ok: false, error: `The "${name}" section has a bad record.` };
    if (records.some((r) => ("text" in r && typeof r.text !== "string") || ("links" in r && (!Array.isArray(r.links) || r.links.some((l) => !l || typeof l !== "object"))))) return { ok: false, error: `The "${name}" section has a record with bad text or links.` };
  }
  if (!Object.keys(stores).length) return { ok: false, error: "The backup has no data." };
  return null;
}

function validKey(k) {
  return (typeof k === "string" && k !== "") || (typeof k === "number" && Number.isFinite(k));
}

// Merge matches by id, while account sync addresses the row by store and key.
// Both must refer to the same owner record.
function validTombstone({ id, store, key, at }) {
  return OWNER_STORES.includes(store) && validKey(key) && id === tombstoneId(store, key)
    && typeof at === "string" && Number.isFinite(Date.parse(at));
}

export function countRecords(stores) {
  return Object.fromEntries(OWNER_STORES.map((k) => [k, stores?.[k]?.length ?? 0]));
}

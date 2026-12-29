---
owns:
  - db.js
  - backup.js
  - merge.js
status: current
---

# Data Flow

## Stores

IndexedDB database `tane` ([version 6 in db.js](../db.js#L8)). Upgrades add stores or indexes by bumping the version and adding a step to `UPGRADES`; existing data is never dropped.

| Store | Key | Holds | In a backup | Phase |
|-------|-----|-------|-------------|-------|
| `meta` | `key` | Small app facts `{ key, value }` | no | 1 |
| `library` | `id` | One record `{ id: "current", data, loadedAt, source }`: the last library loaded from tane-data (parsed and normalized) | no (it reloads from tane-data) | 1 |
| `notes` | `id` (index `createdAt`) | The owner's notes: `{ id, text, createdAt, editedAt, links: [{ to, type, kind }], context, promptId?, ideaId? }` ([notes.md](notes.md#records-notesjs-pure)) | yes | 2 |
| `myIdeas` | `id` | Notes made into the owner's own ideas: `{ id, text, fromNote, createdAt, editedAt, links }` | yes | 2 |
| `days` | `id` (`YYYY-MM-DD`) | The day's idea, why it came up and the ideas shown that day ([today.md](today.md)) | yes | created in 1, used in wave 3 |
| `marks` | `id` (`<kind>:<itemId>`) | Covered and priority marks the owner sets by hand ([progress.md](progress.md#records-progressjs-pure)) | yes | wave 2 (DB v3) |
| `visits` | `id` (`<kind>:<itemId>`) | First open, last open and open count per item, kept by the app; merged field by field in sync | yes | wave 2 (DB v3) |
| `collections` | `id` (`col-…`) | The owner's collections `{ id, name, createdAt }` ([collections.md](collections.md)) | yes | wave 4 (DB v4) |
| `collectionItems` | `id` (`<collectionId>\|<type>:<itemId>`) | One record per item in a collection | yes | wave 4 (DB v4) |
| `myVerses` | `id` (ref key) | Verses the owner added, or their own words for one `{ id, reference, text, createdAt }` ([verses.md](verses.md)) | yes | wave 5 (DB v5) |
| `verseTies` | `id` (`<ref key>\|<type>:<itemId>`) | The owner's choice on a verse for one item: kept, set aside or added | yes | wave 5 (DB v5) |
| `verseCards` | `id` (ref key) | Memorization: step, due day, reviews | yes | wave 5 (DB v5) |
| `ambiances` | `id` (`<type>:<targetId>`) | The owner's ambiance for an area, theme or idea: a Spotify link `{ kind, spotifyId, label? }` ([music.md](music.md)) | yes | wave 6 (DB v6) |
| `songs` | `id` (`<type>:<targetId>\|<key>`) | The owner's songs for an item, with a note and how often they played them | yes | wave 6 (DB v6) |
| `deleted` | `id` (`<store>:<key as JSON>`) | Tombstones `{ id, store, key, at }`, so a delete travels through sync ([sync.md](sync.md#notes-sync)) | yes | 2 (DB v2) |

Local edits use `putMine` to stamp `editedAt` or `delMine` to leave a tombstone. Each transaction checks the tab’s erase generation (`meta.syncEra`) and writes a fresh upload marker (`meta.notesPending`) alongside the change. Note and idea edits also check that the saved version still matches the original draft.

`dumpWithEra` reads the records, generation and upload marker in one snapshot. Only the records travel. `applyChanges` skips records edited since that snapshot and cancels the merge if the generation changed. Imports and account restores queue an upload in the same transaction, even if only tombstones changed.

A separate database, `tane-device` (store `kv`), holds what belongs to this device only: the GitHub token (`githubToken`) and the notes sync state (`notesSha`, `notesSyncedAt`, `notesSyncError`), the widget's (`widgetKey`, `widgetSentAt`, `widgetError`; [widget.md](widget.md)), and the account's (`accountSession`, `accountOwner`, `accountLastSyncedAt`, `accountSyncError`; [accounts.md](accounts.md)). It is never part of `dump()` or `replaceAll()`, so it never lands in a backup or a synced file, and an import never overwrites it. `updateSyncDevice` checks the expected token, owner or session and commits the requested metadata changes in the same transaction. An erase uses delete-only transactions so it can succeed when storage is full.

## Where things come from

- **Source** (read-only): tane-data `library/latest.json` → `sync.js` `fetchLibrary` → `library.js` `parseLibrary` → `library` store → `buildIndex` → Explore. A file that fails to parse is never cached; the last good copy stays.
- **Verses**: the library's suggestions (`verses`, read-only) joined in `verses.js` with the owner's `verseTies` / `myVerses` / `verseCards` ([verses.md](verses.md)).
- **Music**: the library's `sounds` (read-only, the songs most used in the videos) beside the owner's `ambiances` / `songs` ([music.md](music.md)). Nothing comes from Spotify itself: links are read offline, and the player loads Spotify's embed only on Play.
- **Demo**: `demo/library.json` → memory only, while `?demo=1` is in the URL. Never written to any store.
- **Mine**: written on the phone into `notes` / `myIdeas` (`days`, Today's pick, saved quietly like a visit), the progress marks and visits into `marks` / `visits`, collections into `collections` / `collectionItems`, and verse choices, own verses and memorization into `verseTies` / `myVerses` / `verseCards`, ambiances and songs into `ambiances` / `songs`, synced to tane-data `app/latest.json` in the backup format (see [sync.md](sync.md#notes-sync)) and, once accounts are on, to the person's rows in the backend's `tane.records` ([accounts.md](accounts.md)); the library never goes there. In the demo, notes, marks and visits stay in memory only.

## Backup

Each deletion must name an owner store, give a nonempty string or finite numeric key and include a parseable deletion time. Its `id` must exactly match `tombstoneId(store, key)`. The merge uses `id` to remove a local record and account sync uses `store` and `key` to address the remote row. If they disagree, `validateStores` rejects the entire file before import or sync can apply the deletion.

`backup.js` builds `{ app: "tane", schema: 6, exportedAt, stores: { notes, myIdeas, days, marks, visits, collections, collectionItems, myVerses, verseTies, verseCards, ambiances, songs, deleted } }` from a dump of the owner's stores and tombstones only (see the [store list in backup.js](../backup.js#L22)); anything else handed to it is dropped. `parseBackup` rejects other apps, a newer schema, unknown sections (including `library` and `meta`), non-list sections and records without an `id`. Schema 1 files (no `deleted`), schema 2 files (no `marks` or `visits`) schema 3 files (no collections) schema 4 files (no verses) and schema 5 files (no music) still import. Marks must carry a kind, item, a boolean covered and a priority of 0-3; visits a kind, item and a whole open count; days a string idea id and a list of shown ids; collections a non-blank name; collection items a collection id, type and item id; own verses a reference (text a string); verse ties a verse key, type, item id and a choice of kept, rejected or added; cards a reference, a due day and a whole step of 0 or more; ambiances a known type, item, Spotify kind and 22-character id; songs a known type, item, non-blank text, a whole play count and a valid Spotify link when they have one. Import (Data sheet, after a `confirm()`) merges the file into the device with the sync's merge (`mergeStores` with `RESOLVERS`, then `applyChanges`; owner decision: import merges, never replaces): a record on one side only is kept, the newer edit wins, and a tombstone at least as new as a record drops it. Nothing on the device is replaced wholesale. A record edited on the device while the import runs is left as it is, and the import says so (import again to finish). Bump the backup schema and database version together when an owner store changes shape.

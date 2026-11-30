---
owns:
  - collections.js
  - collections-view.js
  - collect-sheet.js
status: current
---

# Collections

Wave 4: the owner's own folders. An idea, a video, a quote, an own idea or a note can sit in any number of collections, so after reviewing everything the owner can see where everything is. Collections are the owner's content (`--mine`, own stores, synced and backed up); they never touch the library, and they sit alongside the saved-video Folder filter rather than replacing it.

## Records (`collections.js`, pure)

- `collections`: `{ id: "col-…", name, createdAt, editedAt }`. A name is trimmed, inner spaces collapsed, at most 60 characters, and unique ignoring case (`newCollection`, `nameTaken`).
- `collectionItems`: one record per item in a collection, `{ id: "<collectionId>|<type>:<itemId>", collectionId, type, itemId, addedAt, editedAt }`, type `idea | video | quote | myIdea | note`.
- Memberships are records of their own on purpose: adding one item on the phone and another on a second device both survive the merge, and a removal travels as a tombstone like any delete ([sync.md](sync.md#notes-sync)). A collection's rename is the ordinary newer-`editedAt` merge.
- Deleting a collection deletes its memberships (the items stay). Deleting a note or an own idea deletes the memberships that point at it (`mine-store.js`).
- `resolveMember` turns a membership into its title and link (an idea's page; a video or quote opens the first idea it sits behind; an own idea its Mine page). Something no longer there stays as "No longer here" with Remove, so a re-export never silently empties a collection.
- `collectionFilter` is the map's test: a collection holds its ideas plus the ideas behind its videos and quotes, and its own ideas; "Not in a collection yet" (the value "none") is the opposite. An id that is no longer a collection filters nothing. `coverage` counts the library's active ideas that sit in at least one collection.

## Screens

- **Idea page** and **own idea page**: a collect line under the marks bar: "In" and a chip per collection (a link to it), then "+ Add to collection" (or "Collections" once it is in one).
- **Videos and quotes** on an idea page, and **note cards**: "+ Collect" under "+ Note" (or beside Edit on a note); it reads "Collected ✓" once the item is in one.
- **The collect sheet** (`collect-sheet.js`, a `<dialog>`): a checkbox per collection, saved the moment it changes, and a name box with "Make it and add this". Opened from Mine's "New collection" it has only the name box, and the new collection opens after.
- **Mine**: a "Collections (N)" section under My queue (folds like it, key `collections` in `tane.folds`): a row per collection with its item count, "X of N ideas from the videos are in a collection" with "Show the other Y on the map", and "New collection".
- **A collection** (`#mine/collection/<id>`, back goes to Mine): its items grouped Ideas, Videos, Quotes, Your ideas, Notes (notes as their cards), each with Remove; "Show on the map"; "Rename or delete" (a disclosure with the name form and Delete, which asks first).
- **The map**: a Collection select beside the Folder select (shown once a collection exists): All collections, each collection, "Not in a collection yet". It filters the map like Folder does (this visit only); the list view is never filtered. "Show on the map" sets it and opens Explore on the map.

## Export

The Mine export lists each collection with its items (type, id, current text, `source` for library items) and gives each note and own idea the names of its collections ([notes.md](notes.md#export-exportjs)).

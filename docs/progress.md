---
owns:
  - progress.js
  - progress-view.js
status: current
---

# Progress and resume

Wave 2: the owner marks what they have covered and what to read next, and the app helps them pick up where they left off. Marks are the owner's own content (`--mine` accent, own stores); they never touch the library.

## Records (`progress.js`, pure)

- `marks` (set by hand): `{ id: "<kind>:<itemId>", kind, itemId, covered, coveredAt?, priority 0-3, prioritizedAt? }`, kind `area | theme | idea`. Priority 0 is none; 1 is first. `markRecord` builds the next record from the previous one and a change.
- `visits` (kept by the app): `{ id: "<kind>:<itemId>", kind, itemId, visitedAt, lastOpenedAt, openCount }`, kind `area | theme | idea | discussion | myIdea`. `visitedAt` is the first open. Opens less than 30 minutes after the last one count once (`visitRecord`).
- Marks and visits are separate stores on purpose: one is written by hand, the other by the app, so an automatic open never rewrites a deliberate mark.
- `combineVisits` is the merge resolver for visits: field by field, the earliest `visitedAt`, the latest `lastOpenedAt`, the highest `openCount`. It is idempotent, so an open on one phone never undoes an open on another. Marks use the ordinary newer-`editedAt` merge ([sync.md](sync.md#notes-sync)). `RESOLVERS` also carries Today's `combineDays` ([today.md](today.md#the-days-record-todayjs-pure)) and the songs' `combineSongs` ([music.md](music.md#records-owner-stores-db-v6)).
- Lists: `recentOf` (latest opened), `mostVisited` (two or more opens), `prioritySort` (stable, prioritized first), `queueGroups` (Priority 1, 2, 3; inside each, uncovered oldest-first, then covered; an item no longer in the library stays as a `missing` entry so the mark is not lost). `resolveItem` turns a mark or visit into its title and link.
- Scroll positions (`readScrolls`, `saveScroll`, `scrollOf`): per item, in `localStorage` `tane.scroll` (a map, capped at 60), device-only: not in a backup, not synced. Every read and write is in a try.

## Screens (`progress-view.js`, HTML strings)

- Marks bar on area, theme and idea pages: a "Mark covered" button that becomes a "Covered" pill (`aria-pressed`), and a Priority control (None / 1 / 2 / 3, a segmented control). Both are plain actions handled by `app.js`.
- Row marks on lists and the map's list view: P1-P3, Covered, and (ideas only) Visited. Every mark is a word, never colour alone.
- Areas, below search: a Continue card (the last item opened, a link that restores its scroll position) and a folded "Recent and most visited". The fold key `jump-back-open` in `tane.folds` means opened (the default is folded; see [notes.md](notes.md#collapsed-state-collapsejs)).
- Mine, below the writing: "My queue", the priority groups with a check button per row (covered) and Remove for a missing item. Fold key `queue`.
- Priority first: a chip beside Map | List ([frontend.md](frontend.md#explore)), remembered in `localStorage` `tane.priorityFirst`.

## When things are written

- App (`app.js`): each navigation and boot records an open, only for an item that resolves in the library or the owner's ideas. Scroll is saved when leaving a screen and when the app is hidden; it is restored only when the page was opened from Continue, Recent or Most visited (links marked `data-resume`), never on ordinary navigation.
- Store (`mine-store.js`): `setMark` writes the record and schedules a sync like a note edit. `recordVisit` writes and marks sync pending, but never starts a sync on its own, so reading does not cause network calls. Demo mode keeps both in memory only.
- Both stores are in the backup and in tane-data `app/latest.json` ([data-flow.md](data-flow.md#backup)).

## Design decisions

- Follows "continue reading / watching" (Kindle, Netflix): resume from where you stopped, not a task list.
- Visits merge per field so concurrent devices only ever add information.
- Scroll positions stay on the device: they depend on the screen and are not worth syncing.

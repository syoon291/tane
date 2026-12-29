---
owns:
  - notes.js
  - mine-view.js
  - mine-store.js
  - note-sheet.js
  - export.js
  - collapse.js
status: current
---

# Notes and the Mine tab

What the owner writes (phase 2). It is always kept apart from the source content: its own stores (`notes`, `myIdeas`), its own look (the `--mine` accent and a "You · <date>" line), and its own section on source pages ("Your notes", after and outside the source block). A note only ever *points at* a source item; it never copies its text.

## Records (`notes.js`, pure)

- `notes`: `{ id: "note-…", text, createdAt, editedAt, links, context, promptId?, ideaId? }`
- `myIdeas`: `{ id: "mine-…", text, fromNote, createdAt, editedAt, links }`
- a link: `{ to, type, kind }`, type `area | theme | idea | video | quote | myIdea`, kind `about | agrees | disagrees | builds on` (shown as About / Agrees with / Disagrees with / Builds on). One link per target.
- a reply to Claude's take: a note with a link of type `perspective` or `discussion`, always kind `reply` ("Replying to"); `reply` goes with no other type (`cleanLinks` enforces both). Reply starts the note with that link plus links to what the take is about (`replyLinks`: a perspective's area, theme or idea, or a discussion's sides, kind `about`), so it also shows in "Your notes" there. A reply is the owner's own note, stored and synced like any other.
- `context`: where it was written (`{ screen, type?, id? }`); `promptId`: the idea question it answers.
- `editedAt` is stamped by `db.js` on every save (`putMine`); deletes leave tombstones (`delMine`). See [sync.md](sync.md#notes-sync).

A link whose target is gone (a video dropped by a re-export, an own idea deleted) still shows, marked, so the note keeps its meaning. A note on one of an idea's videos or quotes counts as being about that idea.

## The "+" quick note (`note-sheet.js`)

The round `--mine` "+" button (fixed beside the tab bar, every screen) opens the note sheet linked to what is on screen (`contextFor`): an area, theme or idea page links to it (`about`); an own idea's page links to it (`builds on`); Today links to the day's idea (`about`, context screen `today`); Areas and Mine start free-standing. Idea pages also have "+ Note" on each video and quote and "Write" beside each question (that note keeps `promptId` and shows the question).

In the sheet: the text, the links (each with a kind select and a remove button; none left = a free-standing thought), "+ Add a link" (search over areas, themes, active ideas and own ideas: `linkTargets`), Save, "Make this an idea" (saves the note and an own idea with its words and links, then opens the idea), and Delete (with `confirm()`). Closing with unsaved text asks first. One tap saves once. If another tab or a sync changes the entry while the editor is open, the sheet keeps the draft available to copy and asks the owner to reopen the entry. The same check protects deletion and promotion.

## Replying to Claude's take

"Reply" inside an opened "Claude's take" (an area, theme, idea or discussion page) opens the note sheet titled "Reply to Claude", with Claude's question above the text box and the take's link fixed at "Replying to" (no kind picker; it can still be removed). Note cards of a reply show "Replying to Claude's take on <item>" (or "Claude's discussion: <title>") in the `--claude` color, linking to the page with the take. On a discussion page the "+" button starts a reply too.

## Mine tab (`mine-view.js`)

- When there is writing, "Organize ↓" focuses the first tool below it: "My queue" ([progress.md](progress.md#screens-progress-viewjs-html-strings)), then "Collections" ([collections.md](collections.md)) and "Music" (each item with an ambiance or songs, only when any; [music.md](music.md#screens-music-viewjs-music-sheetjs-html-strings)).
- `#mine`: "Your ideas" then "Notes", newest first, each with "You · <date>", its text and its links (tap to jump to the source idea); filters Everything / Replies to Claude (`aria-pressed` chips; replies are notes and own ideas with a take link); search over the owner's words and the names of what they link to (`searchMine`; only the results redraw so the box keeps focus); the sync line; Export.
- Collapsing: every note and own idea card (in Mine, in "Your notes", on an own idea's page) has a head button (`aria-expanded`, `aria-controls`) that collapses it to its "You · <date>" line and the first line of its words (`firstLine`, ellipsized), and expands it again. Mine also has Collapse all / Expand all (the entries shown). Entries start expanded.
- An own idea's page shows its source note once, under "From your note", even when that note also links to the idea; "Building on it" leaves it out (two copies would share one `fold-<id>`).
- `#mine/collection/<id>`: one collection ([collections.md](collections.md)).
- Note cards have "+ Collect" beside Edit; an own idea's page has the collect line under its label.
- `#mine/idea/<id>`: an own idea: what it grew from, the note it came from, notes and ideas building on it, Edit, "Write a note on it".
- Mine works without a library loaded (links then read "Not in the library on this device").

## Collapsed state (`collapse.js`)

The "Your notes" section on area, theme, idea and discussion pages collapses as a whole to "Your notes (N)" (one choice, `your-notes`, for every page); each entry collapses on its own (keyed by its note or idea id, so the choice follows it everywhere). The collapsed keys are a Set kept in `localStorage` `tane.folds` (a JSON list, newest last, capped at 500); every read and write is in a try, so blocked storage just means everything starts expanded. Views read the Set from the api app.js hands them (`folds`), so a background re-render (sync, reload) keeps what was collapsed, and focus stays on the same button. The "Recent and most visited" fold on Areas and the "My queue" fold on Mine use the same store (keys `jump-back-open` and `queue`). Device-only: not in a backup, not synced.

## Export (`export.js`)

Export Markdown / Export JSON on Mine: every note and own idea, newest first, with each link's id, type, kind and the current text of its target (`source: true` for library items), the question a note answers, and `fromNote`/`ideaId`. A reply carries `replyTo`: the take it answers with Claude's words (`verdict`, `take`, `better`, `question`, and `on` for a perspective's item or `title` and `sides` for a discussion), or `missing: true` when the take is no longer in the library; the Markdown quotes them as "Claude …", apart from the owner's words. Each collection with its items, and each entry's collection names (`collections`; Markdown: "## My collections" and "In your collections: …"). The verses the owner kept, added or memorizes (`verses`: reference, their own words only, each choice with the item's text, memorizing; Markdown "## My verses"; see [verses.md](verses.md#export)). The owner's music (`music`: each item with an ambiance or songs, by name, songs most played first; Markdown "## My music"; see [music.md](music.md#export)). `{ app: "tane-export", v: 1, … }`. For reading on the computer (a later review skill); the app never analyzes anything.

## Store and demo (`mine-store.js`)

Loads `notes`, `myIdeas`, `marks`, `visits`, `days`, `collections`, `collectionItems`, the verse stores, `ambiances` and `songs`, saves through `db.js` (`putMine`, `delMine`), and runs the notes sync (passing the visits and days resolvers). `setMark` and `recordVisit` write progress records ([progress.md](progress.md#when-things-are-written)); `saveDay` writes Today's pick quietly, like a visit ([today.md](today.md)); each sync plans Today a week ahead (`planDays`, saved the same quiet way) and then writes the widget's file when it changed ([widget.md](widget.md)). `cancelSync()` invalidates any in-flight or queued sync on unlink or account erase, and `syncOnce` enforces both the in-tab epoch and DB-resident `syncEra` at the `applyChanges` transaction boundary plus atomic `updateSyncDevice` metadata commits so a stale sync (same-tab or cross-tab) cannot write back erased data. In demo mode (`?demo=1`) notes live in memory only and never reach IndexedDB, a backup or GitHub, so made-up demo links never mix into the owner's real notes.

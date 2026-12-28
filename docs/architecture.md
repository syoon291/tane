---
owns:
  - index.html
  - manifest.webmanifest
  - package.json
  - nav.js
status: current
---

# tane - Architecture

## Overview

tane (種, "seed") is an installable, offline-capable web app (PWA) for a phone, for exploring the ideas extracted from the owner's saved videos: areas > themes > ideas > the videos behind them, with links between ideas, journaling prompts, threads and core beliefs. There is no server of its own and no build step: the repo is the website, served by GitHub Pages. Optional accounts on the owner's backend (off until `account-config.js` is filled) can keep a second copy of what a person writes ([accounts.md](accounts.md)). The library is written by furikaeri's `export` on the owner's computer into the private repo `syoon291/tane-data` (`library/latest.json`); the app reads it with a device-only token and caches it in IndexedDB.

Two kinds of content are always kept apart: **source** content (the library, read-only) and **mine** (what the owner writes: notes, own ideas, days; phase 2). They live in different stores, travel differently (the library never enters a backup; the owner's stores never come from the library) and look different (the `--mine` accent and the separate "Your notes" section).

Built so far: the app shell, the store, linking to tane-data and loading the library, Explore as a drill-down list with breadcrumbs and idea pages, the made-up demo library, and JSON backup (phase 1); the "+" quick note on every screen, editing links, the Mine tab, own ideas, the export, and notes sync to tane-data `app/latest.json` (phase 2); the interactive map as Explore's main view, with filters and the list as a toggle (3); the iPhone (Apple HIG) look with a navigation bar and back control on every level, and collapsible entries (wave 1); progress and resume, with covered marks, priorities, a Continue card and a queue (wave 2); Today, the daily idea and its rotation, where the app opens (wave 3); collections, the owner's own folders for ideas, videos, quotes and notes, in Mine and as a map filter (wave 4); verses (NIV) on themes and ideas, the verses that tie them together, and memorizing them (wave 5); music, an ambiance per area, theme and idea played in a Spotify dock while reading, the owner's own songs ranked by plays, and the sounds from the videos (wave 6); Today's quote on the iPhone home screen through a Scriptable widget reading a file tane keeps in tane-data (wave 7). The product plan lives in the owner's knowledge hub, not here.

## System Overview

| Surface | Path | Role |
|---------|------|------|
| Page shell | `index.html` | The [navigation bar](frontend.md#shell) (brand or parent link, compact title, Data button), the demo bar, `<main id="view">`, the tab bar (Today, Explore, Verses, Mine), the "+" button, the note sheet `<dialog>`, a toast, the polite live region `#announcer`, the Data sheet, note, collect, verse and music `<dialog>`s, the player dock (`#player`, outside `#view`), PWA meta tags, the Content Security Policy meta (see [sync.md](sync.md#content-security-policy)) |
| App logic | `app.js`, `router.js`, `ui.js`, `nav.js` | Boot, library choice (demo or cached), hash routing, rendering, focus on navigation, the navigation bar's back control (`nav.js`: each screen's parent). See [frontend.md](frontend.md) |
| Notes and Mine | `notes.js`, `mine-view.js`, `mine-store.js`, `note-sheet.js`, `export.js`, `collapse.js` | The owner's notes and own ideas: the "+" note sheet, the Mine tab, the export, the owner's store, collapsed entries remembered on the device. See [notes.md](notes.md) |
| Today | `today.js`, `today-view.js` | The day's idea: the rotation (priority 1, untouched ideas by area, "go deeper"), the saved day record, the Today screen. See [today.md](today.md) |
| Collections | `collections.js`, `collections-view.js`, `collect-sheet.js` | The owner's own folders: records and the map filter (pure), the collect line and "+ Collect" buttons, the collect sheet. See [collections.md](collections.md) |
| Verses | `verses.js`, `memorize.js`, `verses-view.js`, `verse-sheet.js` | Bible verses on themes and ideas: references, the owner's keep/set aside/add choices, shared verses, memorization (spaced repetition, first letters), the Verses tab and the add sheet. See [verses.md](verses.md) |
| Music | `music.js`, `music-view.js`, `music-sheet.js`, `player.js` | Ambiances and the owner's songs per area, theme and idea, inheritance, the ranking by plays, Spotify links read offline, the sounds from the videos, the Music section, the music sheet and the player dock. See [music.md](music.md) |
| Widget | `widget.js`, `scriptable/tane-quote.js` | Today planned a week ahead, written to tane-data `widget/today.json` on each sync; the Scriptable script that shows it on the home screen. See [widget.md](widget.md) |
| Progress | `progress.js`, `progress-view.js` | Covered marks and priorities set by hand, visits kept by the app, the Continue card, Recent and most visited, the Mine queue, scroll positions (pure logic and HTML strings). See [progress.md](progress.md) |
| Explore | `explore-view.js`, `map-view.js`, `map-model.js` | The drill-down screens (areas, area, theme, idea) as HTML strings; the zoomable map (SVG, its filters and force layout), with the list as a toggle. See [frontend.md](frontend.md#explore) |
| Library | `library.js`, `demo/library.json` | Library schema check, normalization and the index (pure, unit-tested); the made-up demo library. See [library.md](library.md) |
| Link to tane-data | `sync.js`, `merge.js`, `data-view.js` | GitHub Contents API (pure, mocked in tests): library reads, the notes' merging sync; the Data sheet (token, Reload, Unlink, notes sync, backup). See [sync.md](sync.md) |
| Accounts | `account.js`, `account-view.js`, `account-config.js` | Sign-in by emailed code and the account sync of the owner's stores to the backend (pure calls, mocked in tests); the Account section of the Data sheet. Off while the config is empty. See [accounts.md](accounts.md) |
| Store and backup | `db.js`, `backup.js` | IndexedDB `tane` (meta, library, notes, myIdeas, days, marks, visits, collections, collectionItems, myVerses, verseTies, verseCards, ambiances, songs, deleted) and the device-only `tane-device` (token); backup build/parse. See [data-flow.md](data-flow.md) |
| Offline | `sw.js` | The worker serves in-scope GETs network first and falls back to Tane's current shell cache. See [deployment.md](deployment.md#offline-service-worker) |
| Look | `styles.css`, `icons/` | Design tokens (light and dark), components, the seed icon. See [design-system.md](design-system.md) |
| Tooling | `scripts/`, `tests/`, `.github/workflows/pages.yml` | The fast check, contrast floors, icon generator; unit tests; CI and Pages deploy. See [local-dev.md](local-dev.md) |

## Docs index

- [local-dev.md](local-dev.md) - running and testing locally
- [deployment.md](deployment.md) - GitHub Pages, CI, the service worker
- [frontend.md](frontend.md) - shell, routing, Explore screens and source search, accessibility
- [library.md](library.md) - the library file format and the index
- [notes.md](notes.md) - notes, own ideas, the "+" sheet, the Mine tab, the export
- [today.md](today.md) - Today: the daily idea, its rotation and the day record
- [collections.md](collections.md) - collections: records, the collect sheet, Mine, the map filter
- [verses.md](verses.md) - verses: suggestions, keep or set aside, shared verses, memorizing, the Verses tab
- [music.md](music.md) - music: ambiances, the owner's songs and their ranking, the sounds from the videos, the player dock
- [widget.md](widget.md) - the home screen widget: the planned days, widget/today.json, the Scriptable script
- [progress.md](progress.md) - marks, priorities, visits, Continue, the queue, Priority first
- [data-flow.md](data-flow.md) - stores, what travels where, backup
- [sync.md](sync.md) - linking to tane-data, errors, CSP
- [accounts.md](accounts.md) - accounts: sign-in by email code, the account sync, erase and delete
- [design-system.md](design-system.md) - tokens, type, components, icon
- [DESIGN.md](DESIGN.md) - phone layout and three-voice presentation rules
- [docsic.json](docsic.json) and [gate.json](gate.json) - release metadata and documentation gate settings
- [worklog/](worklog/) - release entries by PR

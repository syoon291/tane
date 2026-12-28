---
owns:
  - widget.js
  - scriptable/**
status: current
---

# Home screen widget

Wave 7: Today's quote on the iPhone home screen and Lock Screen. A web app (PWA) cannot make an iOS widget, so the widget is a script for the free Scriptable app (see [service URLs](docsic.json)) (`scriptable/tane-quote.js`) that reads a small file tane keeps in tane-data. A native widget comes only if this falls short.

## How it fits

```
tane (phone)  --each sync-->  tane-data widget/today.json  <--GitHub API, read-only token--  Scriptable widget
```

- **Planned ahead** (`today.js` `planAhead`): each notes sync plans Today for the next seven days, today included. Each day is exactly Today's pick given the days before it as shown, so the widget shows the day's quote before tane is opened that day, and Today then shows the same idea. Planned days are `days` records with `planned: true` (details in [today.md](today.md#planned-days-the-widget)).
- **The file** (`widget.js`, pure): `widget/today.json` in tane-data, schema `tane-widget` v 1: `{ schema, v, generatedAt, open, days: [{ day, ideaId, claim, area, theme, quote: { text, creator, video } | null, take }] }`. `quote` is the one Today shows that day (`dayContent`); an idea without a quote carries Claude's take instead. `open` is the app's address with `#today` (empty on an `http:` page, so a local server never writes one).
- **Writing** (`mine-store.js` after a successful notes sync, `sync.js` `writeWidget`): the plan is made again after the merge, and the file is written only when its content changed (a fingerprint in the device key `widgetKey`; the write time is not part of it) or the last write failed. It refuses a public tane-data, like the notes, and on a conflict takes the new sha and writes again: the file is derived, so the newest write wins. A failure is kept in `widgetError` and shown in the Data sheet; it never fails the notes sync. Never in the demo.
- **The script** (`scriptable/tane-quote.js`, published with the app): fetches the file with the raw media type and a token from Scriptable's Keychain (`tane-widget-token`), keeps the last copy in Scriptable's cache for offline, and shows the entry for the local day. With no entry for today (tane not opened for a week) it shows the latest earlier one and says "open to refresh". Tapping opens `open` (Today) only when it is tane's own Pages address, the request never follows a redirect with the token, and a field that is not text is left out. It asks iOS to refresh just after midnight (hourly while stale); iOS decides the actual times. Sizes: small, medium, large, and on the Lock Screen rectangular and inline.

## Setting it up (owner steps)

The Data sheet's "Home screen widget" section (linked, not demo) has **Copy the widget script** (the clipboard write starts inside the tap, which Safari needs), "Show the script", and the steps:

1. Install Scriptable (App Store, free).
2. A fine-grained token only for the widget: tane-data, **Contents: Read-only**. The app's own token can write, so it should not be on the widget.
3. Paste the script into a new Scriptable script named "tane quote", run it once, paste the token (kept in Scriptable's Keychain on that phone; it is never in the script).
4. Add a Scriptable widget (home screen or Lock Screen) and choose the script.

Running the script inside Scriptable offers a preview, changing the token, or removing it.

## Checks

The [fast check](../.claude/test-manifest.json) parses every script in `scriptable/` and rejects one holding something shaped like a token; `tests/widget.test.mjs` covers the file and the script's reads; `tests/today.test.mjs` the plan; `tests/sync.test.mjs` the write.

---
owns:
  - scripts/**
  - .claude/test-manifest.json
status: current
---

# Local Development

## Prerequisites

- Any static file server (the manifest's dev server uses Python 3's built-in one).
- Node 22 or newer, for the unit tests and the fast check.

Nothing to install: no packages, no build, no env files.

## Setup

Serve the repo root (the exact command and port are in `.claude/test-manifest.json`). Opening `index.html` from disk does not work: module scripts need an http origin. The service worker registers only over https, so it never runs on localhost.

## Environment Variables

None. The only secret is the owner's GitHub token, pasted into the app on the phone and kept in the browser's `tane-device` database.

## Running

- Open the served root: with no token it shows the welcome card.
- Add `?demo=1` (or tap "Look around with demo ideas") to explore the made-up demo library without a token.
- Use the demo routes in the manifest to check Today, Explore, Verses and Mine. In Explore, search for `@demo`, open a result, use browser Back, then try a non-match and clear the search. The original query should survive Back but not a full reload.
- To test against GitHub without a token, mock `https://api.github.com/**` in the browser test.

## Testing

- [Manifest](../.claude/test-manifest.json) stack **unit** runs unit tests (Node's built-in runner) for the library schema and index, routing, the Explore and Mine screens, notes (links, context, search, promote), the export, the sync merge and tombstones, the GitHub calls including the notes sync (mocked fetch), backup, verses (references, choices, shared verses, memorization, the screens), music (Spotify links, inheritance, the songs' ranking and merge, sounds, backup, export, the screens), the widget (the week planned ahead, its file, its write, the Scriptable script), accounts (sign-in calls, rows and stores, the account sync against a mocked backend, the config rules), and the check script.
- Manifest stack **check** runs the fast check (`scripts/check.mjs`): every module parses, the manifest is valid, every module and file is precached by `sw.js` and copied by the Pages workflow, every Scriptable script in `scriptable/` parses, the CSP is exact (scripts from this site only; network only to this site and `api.github.com`; frames only from `open.spotify.com`), only `sync.js` calls GitHub, the account config is empty or a `*.supabase.co` address with a publishable key and matches the CSP, only `account.js` calls the backend and only `account-view.js` reads its config, no inline handlers or styles, the demo library is valid and made up (`@demo` creators and links, and verses whose words are marked as placeholders, so no Bible text ships), nothing token-shaped ships, and the color tokens meet their contrast floors (`scripts/contrast.mjs`).
- The mobile regression suite uses invented records and an in-memory IndexedDB to exercise restore, offline search, account changes and erasure during sync. The worker tests cover cache isolation, install, stalled requests and offline navigation.
- The two checks are independent and can run in parallel.

## Scripts

- `scripts/check.mjs` - the fast check (above).
- `scripts/account-rules.mjs` - what `account-config.js` may hold, shared by the check and `scripts/set-account.mjs` (which points tane at the owner's backend project; [accounts.md](accounts.md#turned-on-by-config)).
- `scripts/contrast.mjs` - contrast floors for the tokens in `styles.css` (including `--mine-ink` on `--mine`, the `--claude` set, and the iOS component tokens `--pressed`, `--seg-on`, `--bar` and `--chevron`), and the hue gap that keeps the three voices (`--accent`, `--mine`, `--claude`) apart, used by the check.
- `scripts/icons.mjs` (the `icons` script in [package.json](../package.json)) - draws `icons/icon.svg` and the 180/192/512 PNGs with no dependencies. Run after changing the mark.

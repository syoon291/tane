---
owns:
  - sw.js
  - .github/**
status: current
---

# Deployment

## Hosting

GitHub Pages, source GitHub Actions. The URL is in `docs/docsic.json`. The repo is public; it holds code and made-up demo data only.

## CI and deploy

`.github/workflows/pages.yml` runs on every pull request and on pushes to `main`: unit tests, the fast check, then it stages an explicit list of app files into `_site/` (docs, tests and scripts stay out). Only a push to `main` (or a manual run) deploys, so a merge to `main` is a live deploy. A new root module or folder must join the copy list; the check fails until it does.

## Offline (service worker)

`sw.js` precaches the shell (every module, `styles.css`, the manifest, icons and `demo/library.json`). The current cache is `tane-v17`. Installation reloads all shell files and calls `skipWaiting()` only after the full set is cached. Bump `CACHE` when updating the shell. Cache storage is shared across the Pages origin. Activation deletes only older numbered `tane-vN` caches and leaves newer versions and other apps' caches alone.

Only GETs inside the registration scope go through the worker. It revalidates with the network first and saves successful 200 responses in the current cache. On network failure or after 2.5 seconds, it looks in that cache alone, ignoring the query string. Only navigations can fall back to its `index.html`. A miss keeps a slow request alive or returns a network error if the request failed. A late response can still refresh the cache.

Sibling sites and GitHub API calls bypass the worker. The library's offline copy lives in IndexedDB. Explore searches the in-memory library index without an additional request or persistent search index.

## Owner steps

- Create `syoon291/tane-data` (private) and let furikaeri's export write `library/latest.json`.
- Make the fine-grained token (the app's welcome card lists the exact settings) and paste it into the Data sheet once.
- Add the app to the iPhone home screen.
- Accounts (optional, later): once the backend project exists, run `node scripts/set-account.mjs <project url> <publishable key>`, then the [fast check](../.claude/test-manifest.json), and ship `account-config.js` and `index.html` in their own PR ([accounts.md](accounts.md#turned-on-by-config)).

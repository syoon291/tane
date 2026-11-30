# tane

An installable phone web app for exploring the ideas pulled from your saved videos (areas, themes, ideas, and the videos behind them) and writing your own thoughts next to them. It runs in the browser, on GitHub Pages. This repo holds code and made-up demo data only: your library and notes live in a private data repo and on your phone.

## What it does

- Explore a library of ideas from big areas down to single ideas, or on a zoomable map, with the videos, quotes, connections and journaling questions behind each.
- Today: a daily idea that rotates, plus Continue, Recent and Most visited, and covered/priority marks.
- Write your own notes, collections and memorized Bible verses, kept visibly apart from what came from the videos; sync and export them to a private data repo.
- Play ambient music per area, theme or idea, from Spotify, sounds from your videos, or your own songs.
- Show Today's quote on the iPhone home screen through a Scriptable widget.
- Loads the library from a private GitHub repo with a device-only token, works offline from the last copy, and has a made-up demo library with no setup.

## Surfaces and stack

- Web app (PWA): plain HTML, CSS and JavaScript modules, IndexedDB storage, a service worker for offline use, hosted on GitHub Pages.
- iPhone home-screen widget: a Scriptable script (`scriptable/`) that reads a small daily-quote file tane keeps in the private data repo.

## Next

- [Architecture](docs/architecture.md) - start here, it links every doc
- [Local development](docs/local-dev.md)
- [Deployment](docs/deployment.md)

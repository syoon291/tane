# tane

tane is an installable phone web app for revisiting ideas from saved videos. Find a quote, trace it back to the video and write down what you think. This public repo contains only code and made-up demo data.

## What it does

- Search claims, quotes, creators and video details, or explore connected ideas on a zoomable map or in a list.
- Write notes from any screen and group them with ideas, videos and quotes in collections. Mine opens on your writing, kept separate from sources and analysis.
- Revisit a daily idea in Today, pick up where you left off and mark what to read next. Show the day's quote on your iPhone Home Screen or Lock Screen.
- Practice Bible verses linked to themes and ideas with spaced repetition.
- Set Spotify music for an area, theme or idea and keep listening as you browse.
- Try the demo without setup, or link a private GitHub repository with a device-only token. Read the last saved library offline, sync your writing and export backups.

## Surfaces and stack

- **Web app** — HTML, CSS and JavaScript modules on GitHub Pages, with IndexedDB and a service worker for offline use.
- **iPhone widget** — A Scriptable script in `scriptable/` reads daily quotes from the private repository.
- **Optional accounts** — Email-code sign-in and sync to a configured backend are [off by default](docs/accounts.md).

## Next

- [Architecture](docs/architecture.md) - start here, it links every doc
- [Local development](docs/local-dev.md)
- [Deployment](docs/deployment.md)

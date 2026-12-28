# tane

Start at `docs/architecture.md` - it indexes every doc. Exact commands (unit tests, the fast check, the dev server) are in `.claude/test-manifest.json`; release facts are in `docs/docsic.json`. Never copy them here.

## Gotchas

- Public repo: code and made-up demo data only. Never put a real idea, video, creator, quote, note or library export in code, `demo/`, test fixtures, commits or PR text. The manifest's fast check rejects demo videos whose creator or link is not a made-up `@demo` one.
- A merge to `main` is a live deploy (GitHub Pages).
- Source content (the library) is read-only and must always look separate from the owner's own content (`--mine` accent, the "Your notes" section). Never mix the two in one block or one store.
- IndexedDB stores and backup files live on the owner's devices: a store change needs a `DB_VERSION` bump with an upgrade step in `db.js` (and the `SCHEMA` bump in `backup.js` when an owner store changes), never a rename or drop of existing data.
- The GitHub token lives only in the separate `tane-device` database; it must never reach a backup, a synced file, a message or a URL.
- Add every new root `.js` module to `sw.js` SHELL and to the Pages workflow's copy list. The manifest's fast check fails until both include it.
- Read docs/DESIGN.md before UI work. Keep analysis apart from source quotes and personal writing. Check demo search, drill-down and Back; never use a linked account to test the library.

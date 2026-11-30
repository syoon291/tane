---
owns:
  - music.js
  - music-view.js
  - music-sheet.js
  - player.js
status: current
---

# Music

Wave 6: an ambiance for each area, theme and idea that keeps playing while the owner reads, the owner's own songs for each one (ranked by how often they play them from tane, so the best ones for a folder rise over time), and the songs most used in the TikToks behind a theme, to find new music from. The sounds come from furikaeri's export (read-only, in the library); every ambiance and song is the owner's own content (`--mine`, owner stores, synced and backed up).

## No Spotify login

There is no Spotify account link and no Spotify Web API: its recommendations are closed to new apps, and an OAuth app would need a server tane does not have. The owner pastes a Spotify link (Share › Copy link); tane reads it offline and plays it through Spotify's public embed player, which plays full tracks for a listener logged in to Spotify in the browser and 30-second previews otherwise. Community recommendations and shared rankings wait for accounts and are not built.

## Links (`music.js`, pure)

- `parseSpotify(input)`: `https://open.spotify.com/[intl-xx/]{track|album|playlist|artist|episode|show}/<22-char id>[?si=…]` (with or without `https://`, `www.`, `embed/`, spaces around it) and `spotify:<kind>:<id>` read as `{ kind, id }`; anything else is `{ error }` with a reason fit to show. Short links (`spotify.link/…`, `spoti.fi/…`) are refused (they redirect, which tane cannot follow offline): the reason tells the owner to use Share › Copy link and paste the full link.
- `embedUrl` (`https://open.spotify.com/embed/<kind>/<id>`), `openUrl` (`https://open.spotify.com/<kind>/<id>`), `searchUrl(track, artist)` (`https://open.spotify.com/search/<encoded "track artist">`), and `readsAs` for the sheet's live line ("Reads as a Spotify playlist").

## Records (owner stores, DB v6)

- `ambiances` `{ id: "<type>:<targetId>", type, targetId, kind, spotifyId, label?, setAt }`: one per area, theme or idea. Changing it rewrites the record; Remove deletes it (a tombstone carries it).
- `songs` `{ id: "<type>:<targetId>|<key>", type, targetId, kind?, spotifyId?, text, note?, plays, addedAt, lastPlayedAt? }`: `key` is `<kind>:<spotifyId>` for a Spotify link, else the text lowercased with spaces collapsed, so the same song added twice to one item is one record (adding it again keeps its plays and takes the new name and note). `text` is what the owner calls it ("Song — Artist"; a link without a name is "Spotify track"); a plain-text song has no `kind` and gets a Spotify search link instead of Play. `note` is the owner's word on it ("my kind of indie"). Playing a song from tane adds one to `plays` and sets `lastPlayedAt` (a write; it syncs a few seconds later).
- Merge: one record per pair, like `verseTies`; the newer edit wins, and songs use `combineSongs` (in `progress.js` `RESOLVERS`): the newer edit's words, the larger play count and the latest play, so plays on two phones never go down.
- Backups reject an ambiance without a known type, its item, a known kind and a 22-character Spotify id (a string label when present), and a song without a known type, its item, non-blank text, a whole `plays` of 0 or more, a valid Spotify kind and id when it has either, and a string note when present.

## Reading (`music.js`)

- `ambianceFor(ix, mine, type, id)`: the item's own ambiance, else the nearest above it (an idea: its theme, then its area; a theme: its area): `{ record, from: { type, id, name } | null }`, or null.
- `soundsFor(ix, type, id)`: the library's tracks for an area or theme; an idea uses its theme's (`from` names it). Null when there are none.
- `songsFor(mine, type, id)`: the owner's songs there, most played first, then the newest.
- `musicTargets(ix, mine)`: every item with an ambiance or songs, areas then themes then ideas (Mine and the export).

## Screens (`music-view.js`, `music-sheet.js`, HTML strings)

- **Area, theme and idea pages**: a collapsed "Music" section after Verses (not behind the verses switch; `data-keep-open`, so it stays open through a re-render). Its summary says "ambiance set" and the song count.
  - **Ambiance**: the owner's own in a `--mine` card ("Your ambiance", Play, Open in Spotify, Change, Remove); or the inherited one ("From <theme>", a link to it, Play, "Set one for this idea"); or, with none anywhere, a line and "Set an ambiance".
  - **Sounds from your videos** (source, plain style): each track "Track — Artist", "in N videos" and a Spotify search link (new tab). On an idea, the theme's, said so. Left out when there are none.
  - **Your songs** (`--mine`): numbered in ranked order, each with Play (a link) or Find on Spotify (plain text), its note, "played N times", Remove; "+ Add a song".
- **The sheet** (`music-sheet.js`, `#music-dialog`): "Set an ambiance" (a Spotify link and an optional name) or "Add a song" (a link or "Song — Artist", what you call it, a word on it). A live line under the link says what it reads as or why it cannot be used.
- **Today**: the day's idea card shows "Play ambiance" when the idea has one (its own or inherited).
- **Mine**: a "Music" section listing each item with an ambiance or songs (name linking to its page, the ambiance's name, the song count), only when there is any.

## The player (`player.js`)

The dock (`#player` in `index.html`, outside `<main id="view">`) sits just above the tab bar, hidden until the owner taps a Play. Play makes the one Spotify embed `<iframe>` (80px high, `loading="lazy"`, `allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"`, title "Spotify player: <label>") and shows a label ("Ambiance · <name>" or "Song · <name>") and Close player. It survives every render and hash change; playing something else replaces the `src`. Close removes the iframe, so the music stops and nothing stays connected to Spotify. While it shows, `body.has-player` pads `main` and moves the "+" and the toast up by the dock's height. Nothing loads from Spotify until a Play is tapped; the CSP allows frames from `https://open.spotify.com` only ([sync.md](sync.md#content-security-policy)).

## Export

The Mine export lists each item with an ambiance or songs (`music`: its type, id and name, the ambiance's name, kind and Spotify link, and the songs most played first with their notes, plays and links; Markdown "## My music").

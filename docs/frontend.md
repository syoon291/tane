---
owns:
  - app.js
  - router.js
  - ui.js
  - explore-view.js
  - map-view.js
  - map-model.js
  - data-view.js
  - nav.js
status: current
---

# Frontend

Plain ES modules, no framework. `app.js` boots, picks the library, and renders `#view` from the URL hash; screens are HTML strings built by pure functions (`explore-view.js`), so they render under `node --test` too. All library text goes through `esc()`.

## Shell

- Navigation bar (`#navbar`, iOS style, sticky, safe-area aware): on the left the brand (seed mark + "tane", a link to `#explore`) at the top of a tab, or the **back control** on every level below it; in the middle the compact title; on the right the Data button (a tinted bar button), which opens the Data sheet (`data-view.js`, a `<dialog>` bottom sheet). app.js fills it on every render (`updateNav`).
- The back control is a real link to the parent level (`nav.js` `parentOf`), so it works without history. An area goes to Areas, a theme to its area, an idea to its theme (or Areas for a missing theme or unknown idea), Discussions to Areas, a discussion to Discussions, an own idea or collection to Mine, a verse and the review to Verses. Today has none. The accessible name is always "Back to <parent's full name>", including when the [compact layout](design-system.md#components) shows just "Back".
- Each screen's `h2` is an iOS large title (34px, or 26px serif for an idea's claim). An `IntersectionObserver` watches it scroll under the bar. The bar then gains a hairline (`.scrolled`) and shows the compact title (`barLabel` of the h2, up to 24 characters). The compact copy is `aria-hidden` so the h2 stays the heading. With reduced motion the change has no fade.
- Demo bar: shown while the demo library is active ("Demo library · Sample ideas", Leave demo).
- Tab bar (fixed at the bottom): Today, Explore, Verses (only while the Bible verses switch is on) and Mine, the current one `aria-current="page"`. `router.js` `TABS` lists them. An empty hash opens Today; an unknown tab opens Explore.
- The "+" button (fixed beside the tab bar, `--mine`): a quick note linked to what is on screen ([notes.md](notes.md#the--quick-note-note-sheetjs)). A short toast confirms a save or delete (the live region speaks it).

## Routing

| Hash | Screen |
|------|--------|
| `#today` (or empty) | Today: the day's idea ([today.md](today.md)) |
| `#explore` | Areas |
| `#explore/area/<id>` | An area's themes |
| `#explore/theme/<id>` | A theme's ideas |
| `#explore/idea/<id>` | An idea |
| `#explore/discussions` | Claude's discussions (tensions between ideas) |
| `#explore/discussion/<id>` | One discussion |
| `#verses` | Verses: memorizing, shared verses, yours, all ([verses.md](verses.md)) |
| `#verses/verse/<key>` | One verse (its key is its normalized reference) |
| `#verses/review` | The memorization review |
| `#mine` | Mine: what the owner wrote ([notes.md](notes.md#mine-tab-mine-viewjs)) |
| `#mine/idea/<id>` | One of the owner's own ideas |
| `#mine/collection/<id>` | One of the owner's collections ([collections.md](collections.md)) |

Ids are URI-encoded. Every row and breadcrumb is a real link, so browser back (and the iOS back swipe) moves up through history. An unknown id shows Not found with a link back to Areas.

## Explore

The “Search” field includes a full label naming the searchable sources. Short phones place the totals below the list or map to make room for browsing. Keyboard focus scrolls clear of the floating tabs.

Explore opens on the **map** (`map-view.js` draws it, `map-model.js` decides what is on it); a **Map | List** toggle above the areas, area and theme levels switches to the plain list of the same level (for fast reading and screen readers). The choice is remembered on the device (`localStorage` `tane.exploreView`, read in a try, so a blocked storage just means Map). A "Priority first" chip beside the toggle (remembered in `localStorage` `tane.priorityFirst`) sorts the list with prioritized items first and, on the map, fades the nodes without a priority. The Map | List toggle is an iOS segmented control; going up a level is the navigation bar's back control.

### Finding evidence

Explore → Areas searches active claims and their linked video titles, creators, quotes, key points and summaries. Matches are literal (Unicode-normalized and case-insensitive). Results replace the browse view. Each idea appears once: **Matching ideas** first, then **Found in videos** with the first matching source as context. **Clear search** restores browsing and focuses the input, including after a search with no hits. Results link to ideas, not external sites. Personal writing and generated perspectives are excluded. The query lives only in app memory so browser Back restores it without putting it in a URL or sync.

### The map

- Hand-written SVG, no library. Each level is one SVG (viewBox 360 wide, scaled to the screen): **Areas** as bubbles sized by idea count (square root, so area follows count); an **area** as its themes, sized the same way; a **theme** as dots for its ideas (sized by videos behind them, the claim cut to two lines under the dot). Ideas from another theme that link to one here join as faded, dashed "ghost" dots ("from another theme"). Tap an area or theme bubble and the map zooms into it (a CSS scale from the tapped point, then the next level scales in; none with reduced motion); tap an idea dot for the idea page.
- Lines are the library's links: supports (green, solid), contradicts (red, dashed), builds on (cyan, dotted), so the kind never relies on color alone; a key under the map names the ones shown. On the areas and area levels the links between their ideas are summed per pair and kind (thicker for more).
- The owner's own ideas are `--mine` diamonds with their words underneath, joined by a dash-dot `--mine` line to what they link to on that level (an idea, or the theme or area holding it; a video or quote counts as its ideas). One linked only to the area or theme on screen sits on its own; one with no links shows on the areas level. Tap opens it in Mine. A small `--mine` dot on a bubble or idea means the owner wrote about it.
- **Map filters** (this visit only): the disclosure shows the active count when any filters are set. Inside: All, I've written about, Not yet touched, My ideas only (chips), a Folder select (the saved-video folder of the themes; shown when there are two or more), and beside it a Collection select (the owner's collections and "Not in a collection yet"; shown once a collection exists, see [collections.md](collections.md)). They count and show only matching ideas (an area or theme the owner wrote about directly still shows under the first and last); "Not yet touched" hides own ideas. Nothing left: "Nothing here matches these filters" with Show everything (which clears the collection too). The list view is never filtered.
- Layout (`layout()` in `map-model.js`): nodes start on a golden-angle spiral, lines pull, a weak pull keeps the map round, overlaps are pushed apart, x stays inside the width. No randomness: the same data always draws the same map.
- Progress on the map: a P1-P3 tag, a check for covered and a ring for visited on bubbles and dots, each explained in the key (shapes and words, never colour alone).
- Each bubble and dot is an SVG `<a href>` with a full `aria-label` ("Attention and time, 6 ideas, 2 themes, you wrote once about it"); lines are `aria-hidden`. The SVG is `role="group"` labelled "Map of <level>. Tap ... to zoom in."

### Levels (the list view, and the parts around the map)

- **Areas**: totals for areas, themes, ideas and videos above search. Below search, a Continue card and the folded "Recent and most visited" above the map or numbered list ([progress.md](progress.md#screens-progress-viewjs-html-strings)); name, summary, "N themes · M ideas"; a source line (when the library was loaded, or "Demo library").
- **Area, theme and idea pages**: a marks bar under the title (Mark covered, Priority None/1/2/3); idea pages add the collect line under it ("+ Add to collection", and the collections it is in), and each video and quote a "+ Collect" under "+ Note"; rows carry P1-P3, Covered and Visited badges.
- **Area**: its themes with "N ideas · from M videos" (map or list), then Claude's take and Your notes.
- **Theme**: its active ideas (claim, "from N videos") (map or list), then Claude's take and Your notes.
- **Idea**: the claim (and detail when present), then the source block: the videos (title, creator, summary, key points, quotes, "Open in TikTok" with `target="_blank" rel="noopener noreferrer"`), connected ideas grouped by kind (Supports / Contradicts / Builds on, each with a text label, a shaped mark and its color, the direction, and the one-line why), "Write about it" prompts, and "Part of" (core beliefs and threads, a thread's title above its question). Each video and quote has "+ Note", each question "Write". After the source block, a separate "Your notes" section in the `--mine` style (it collapses to "Your notes (N)", and each entry collapses on its own; see [notes.md](notes.md#collapsed-state-collapsejs)): the owner's own ideas and notes linked to this idea (or one of its videos or quotes), newest first, each with "You · <date>" and its kind ("Disagrees with this"), and "Write a note". Area and theme pages show "Your notes" only when something links there.
- **Verses**: area (when a verse is tied there), theme and idea pages carry a collapsed "Verses (N)" section under Claude's take: keep or set aside each suggestion, add your own, Memorize ([verses.md](verses.md)).
- **Music**: area, theme and idea pages carry a collapsed "Music" section after Verses (always, not behind the verses switch): the ambiance (own, inherited or none), the sounds from the videos and the owner's songs ([music.md](music.md)). Play puts Spotify's player in the dock above the tab bar (`player.js`), which keeps playing through navigation.
- **Claude's take**: area, theme and idea pages carry a collapsed `<details>` "Claude's take" (under the title on an idea page; under the map or list on area and theme pages), in the `--claude` style with a "Claude · perspective" label and a sparkle mark, apart from both the videos' block and "Your notes". Opened: the verdict (word, never color alone), the take, "A better version" when there is one, "Claude asks" and Reply (see [notes.md](notes.md#replying-to-claudes-take)); an idea page also lists the discussions it is a side of. An opened take stays open through a background re-render (`data-keep-open`). Pages show no section when Claude has nothing on the item.
- **Discussions**: a `--claude` row under the areas leads to the list; a discussion page shows its sides as regular idea rows ("from the videos"), Claude's take collapsed, Reply, and "Your notes" (replies to it).
- Retired ideas are left out of lists but open by id with a "retired" badge; when their theme is gone the breadcrumb is Areas › idea.

Opening an item (every navigation and boot) records a visit; scroll is saved when leaving and restored only when opened from Continue, Recent or Most visited. See [progress.md](progress.md#when-things-are-written).

## Breadcrumb

`<nav aria-label="Breadcrumb"><ol>` on every level, under the large title and de-emphasized (footnote size): Areas › Area › Theme › Idea (a long claim is shortened at a word). Each ancestor is a link; the current page is `aria-current="page"`. A trail of one (the top of a tab) is kept for screen readers but hidden visually, since it only repeats the title.

## Accessibility

- The page has one visually hidden `h1` ("tane", in the navigation bar); each screen has one `h2` (`tabindex="-1"`, `data-focus`); after a hash change the app scrolls to the top and moves focus to it, so a screen reader reads the new page. Headings inside a screen never skip a level (Claude's take uses `h3`).
- Lists built from templates carry `role="list"`, since Safari drops list semantics from a `ul`/`ol` styled with `list-style: none`.
- Controls repeated in one list say which item they act on in visually hidden text ("+ Note on the quote \"…\"", "Edit the note \"…\"", "Write about: …"), so VoiceOver's controls list tells them apart.
- Reduced motion turns off every transition and the map zoom, the pressed scale of buttons and the "+" included.
- Lists are real `ul`/`ol`, sections have headings, rows are links, actions are buttons; tap targets are at least 44px.
- Link kinds never rely on color alone (text label and mark shape too; dash pattern on the map).
- List shows the same level as the map. Each map node is a labelled link. Area and theme links announce the visible name and idea count before additional details, even when the name wraps across lines.
- `#announcer` (polite live region) speaks a finished library load or import, and how many entries match a search in Explore, Mine or Verses once typing pauses (the results themselves are not a live region, so the list is not read on each keystroke).
- Collapse controls are real buttons with `aria-expanded` and `aria-controls`; the collapsed content is `hidden`.
- A background reload or sync re-renders the view and puts focus back on the same link, button (a collapse button included), the map's folder or collection select or the Explore, Mine or Verses search box (caret kept). Changing a map filter or the view is announced.
- The note sheet is a `<dialog>` with a heading; focus goes to the text box; each link's kind select and remove button are labelled with the linked item's name.
- When a sheet closes, focus goes back to the control that opened it, found again by its id or `data-*` when saving redrew the view (`ui.js` `keepOpenerFocus`). In the Data sheet, Reload, Sync now and Unlink leave focus on the same button (or the sheet's heading when it is gone), and the status line sticks to the top of the sheet while it scrolls, so a tap far down still shows its result.
- Links that open a new tab say so in visually hidden text.
- Without `IntersectionObserver` the compact title follows a passive scroll listener instead.

## Data sheet

At the top, the "Bible verses (NIV)" switch (a `role="switch"` button; off hides every verse feature, see [verses.md](verses.md#the-switch)). Library section: when not linked, the token steps and the token form; when linked, last loaded / exported times, the idea count, the last error, Reload and Unlink; in demo mode, Leave the demo. "Verses" section (when the library has verses): what the suggested words are and the NIV notice. "Account" section (only once accounts are set up, not demo; [accounts.md](accounts.md)): the privacy note, the email and code forms, then signed in as, last synced, the last automatic failure, Sync now (or Erase this phone's data... for a phone linked to another account), Sign out and Delete my account...; it redraws itself and keeps focus on the tapped button or the Account heading, and erasing also clears device-local `localStorage` keys (collapsed ids, scroll positions, view/verse preferences), in-memory search/filter state and the player dock. "Your notes" section (linked, not demo): last synced, the last error, Sync now. "Home screen widget" section (linked, not demo): when the quotes were last sent, the last error, Copy the widget script, Show the script, and the setup steps in a disclosure ([widget.md](widget.md#setting-it-up-owner-steps)). Backup section: export and import (see [data-flow.md](data-flow.md#backup)). Messages go to a `role="status"` line in the sheet. The Mine tab's sync line also shows when the phone holds another account's un-erased data or when an automatic account sync failed, with Open Account (the sheet opened at the Account section).

## Library choice at boot

1. `?demo=1` in the URL: fetch `demo/library.json`, keep it in memory only.
2. Otherwise the cached record in the `library` store, if any.
3. No library: "Look around with demo ideas" followed by the setup card with token settings and "Paste the token"; if linked but nothing loaded yet, "Waiting for your library" with the last error and Reload.

If storage will not open (or the demo library cannot be read), the page shows "tane could not open" with the cause and a Try again button that reloads the page.

When linked, the library reloads by itself once a local day (`reloadDue`) while online.

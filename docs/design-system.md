---
owns:
  - styles.css
  - icons/**
status: current
---

# Design System

Calm and reading-first, built to feel like a native iOS app (Apple HIG) on a 390px iPhone, in light and dark (`prefers-color-scheme`). One column, max 600px.

## Tokens (`:root`, redefined for dark)

| Token | Use |
|-------|-----|
| `--bg`, `--surface`, `--surface-2`, `--line` | Sage paper / black (palette in [DESIGN.md](DESIGN.md)), grouped cells and cards, fills (the segmented track, quiet buttons), separators and hairlines (also the sheet grabber) |
| `--ink`, `--muted` | Label, secondary label (7:1 on every surface, so darker than iOS's own) |
| `--pressed`, `--seg-on`, `--bar`, `--chevron` | A row while pressed, the selected segment, the bars' material (under a blur), a row's trailing chevron |
| `--accent`, `--accent-ink` | The tint: links, the back control, bar buttons, the current tab, primary buttons, the seed mark. Green, not iOS blue, because blue is Claude's voice |
| `--supports` (green), `--contradicts` (red), `--extends` (cyan) | Link kinds between ideas; always with a text label and a mark shape (square, diamond, circle). `--supports`/`--contradicts` also color good/bad messages |
| `--mine`, `--mine-soft`, `--mine-ink` | The owner's own content and actions only: "Your notes", note and idea cards, the "+" button, the note sheet's top edge, Mine buttons (`--mine-ink` on `--mine`). Never used for source content |
| `--claude`, `--claude-soft`, `--claude-ink` | Claude's take only (perspectives, discussions, the "Replying to" line, the Replies to Claude chip): a blue third voice, with a "Claude · …" label and a sparkle mark (`.claude-mark`), never used for the videos or the owner |
| `--demo-soft` | The demo bar |
| `--serif`, `--sans`, `--display` | The system font stack (`-apple-system`, SF Pro Text / Display, `system-ui`, …) for UI and titles; serif (New York / Georgia) for the reading content: claims, quotes, prompts, the take |

Contrast floors are enforced by `scripts/contrast.mjs` through the fast check (command in docs/docsic.json): ink and muted 7:1 on bg/surface/surface-2, colored text 4.5:1, ink 7:1 on the soft backgrounds, ink 7:1 and muted 4.5:1 on `--pressed` and `--bar`, ink 7:1 on `--seg-on`, the tint and `--mine` 4.5:1 on `--bar`, the chevron 3:1 on `--surface`. The three voices (`--accent`, `--mine`, `--claude`) keep their hues at least 60° apart in both themes, so they are never confusable. Change lightness, not hue.

## Type (iOS scale)

Large title 34 bold (`h2.page-title`; an idea's claim 26 serif), title 22, headline and bar title 17 semibold, body 17, subheadline 15, footnote 13 (section headers, the breadcrumb, meta lines), tab labels 11.

## Components

- The navigation bar (`.top`) starts with the page background and no hairline. Scrolling past the heading reveals a hairline and a centered title. The title and parent name each have room for two 20px lines in the 44px bar. At widths up to 600px, the scrolled bar uses solid `--bar` and the tinted chevron reads "Back". Scrolling to the top restores the parent name. Wider screens keep the parent name and use translucent material on scroll. The Data button stays a tinted glyph. The pressed Back link uses underlined full-contrast ink. The compact title stays hidden until scroll and appears immediately with reduced motion.
- Source search (`.source-summary`): the muted result count and **Clear search** share a row. Clear uses the source `--accent`, not the personal-note tint. Separate headings distinguish claims from evidence found only in videos.
- Inset grouped lists (`.rows`, `.row`): one `--surface` card with 18px corners on the grouped background; rows have no borders of their own, hairline separators inset 16px from the left, a trailing chevron (`--chevron`), 44px minimum height, `--pressed` while pressed. Section headers (`h3`) are footnote, uppercase, `--muted`, inset 16px like the rows.
- Collapsible entries (`.fold-head`, `.fold-title`, `.fold-sum`, `.fold-chev`, `.fold-body`, `.fold-all`): a full-width head button with a `--mine` disclosure chevron (down open, right collapsed); collapsed, `.fold-sum` shows the first line, ellipsized.

- Progress marks (owner content, so `--mine`; every mark has a word): `.prio-badge` (P1-P3, solid `--mine`), `.covered-badge` (check and "Covered" on `--mine-soft`), `.visited-badge` (outlined, `--muted`, the only non-owner-accent one because a visit is not a decision); `.marks-bar` with `.mark-btn` (pill, `aria-pressed` fills it) and `.prio-seg` (the segmented control with the chosen priority in `--mine`); `.resume-card` (Continue, `--mine` left edge); `.jump` and `.queue-section` folds with `.queue-row` and the round `.queue-check` (44px). On the map: `.prio-tag`, covered check, visited ring, `.dim` for faded non-priority nodes.
- The breadcrumb (`.crumbs`) wraps below the large title in footnote type. Ancestors are underlined links with 44px-tall tap areas and `›` separators. A single crumb is visually clipped with its list. The Continue card wraps long context across lines.
- Video card (`.card.video`), quotes (`.quote`, serif italic with a left rule), prompts (serif cards).
- Link groups (`.link-group.kind-*`): a colored heading with its mark, items with a colored left edge, a direction line and the why.
- Your notes (`.mine-section`): dashed `--mine` border on `--mine-soft`, always after and outside the source block.
- The owner's cards (`.mine-card`): a `--mine` left edge and a "You · <date>" line (`.you`); an own idea (`.mine-card.idea`) on `--mine-soft` with a "Your idea" badge. Their links (`.mine-links`): kind, name, type.
- Claude's take (`.claude-take`): a `<details>` on `--claude-soft` with a solid `--claude` edge (thicker on the left), a summary with the label, a serif "Claude's take" and a chevron; inside, the verdict pill (`.verdict`), take, better version, question and the Reply button (`--mine`, because it writes the owner's note). `.claude-row` for the Discussions rows, `.reply-to` on reply cards, `.chip` / `.chip-claude` for Mine's filters.
- The map (`.map`, `.map-svg`): a dotted `--surface` panel; bubbles (`.bubble`) in an accent tint with an `--accent` edge and a serif label, idea dots (`.dot`, `--accent`), ghosts (`.ghost`, dashed `--muted`), own ideas (`.mine-node`, a `--mine` diamond), the wrote-about dot (`.wrote-mark`); lines `.edge-supports` solid, `.edge-contradicts` dashed, `.edge-extends` dotted, `.edge-mine` dash-dot; the key (`.map-legend`, `.key-*`). The bar above it: the Map | List iOS segmented control (`.seg` track on `--surface-2`, `.seg-btn[aria-pressed]` raised on `--seg-on` with `--seg-shadow`), a Map filters disclosure (`.map-options`) with an active count, chips and selects. SVG text overrides the global `svg { stroke }` rule.
- On the Areas map at widths up to 480px and heights up to `calc(76vw + 350px)`, tighten the gaps around the map bar, closed filters and key. Keep 5px above search for its focus outline. Taller screens retain the usual spacing.
- The map’s Folder select (`#map-folder`) uses 16px text and an explicit 44px height because WebKit can ignore `min-height` on native selects.
- Tab bar (`.tabs`): floating translucent capsule, icon over an 11px label (10px up to 360px wide); beside it the "+" button (`.fab`, 56px, `--mine`), the toast (`.toast`), the note sheet (`.mine-sheet`, `.note-form`, `.note-links`, `.link-search`).
- Buttons: `.btn` (tint, 50px, 14px corners), `.btn.ghost` (tint text on `--surface-2`; `--mine` text in the note sheet), `.icon-btn` (44px round), `.link-btn`. Pressed buttons dim and scale down slightly.
- Verses (`.verses-take`, `.verse-card`, `.verse-text`, `.niv-link`, `.shared-badge`): suggested verses are source-like (a `<details>` on `--surface` with an `--accent` left edge, serif italic words with an `--accent` rule); the owner's choices are `--mine` (`.mark-btn` Keep / Memorize, `.mine-verse` cards with "You added"). "Shared" is an outlined `--accent` badge with its word. The review: `.verse-ref-big`, `.verse-letters` (monospace first letters, wide spacing), `.grade-row` (Not yet / Got it side by side), `.mode-seg` (the hint segmented control). The tab bar's Verses icon is an open book.
- Music (`.music-take`, `.amb-card`, `.sound-list`, `.song-card`, `.player`): the section is a `<details>` like Verses but with a `--mine` edge and note mark, since what it holds to act on is the owner's; the owner's ambiance (`.mine-amb`) and songs (`.song-card`, numbered by rank) on `--mine-soft` with a `--mine` border; an inherited ambiance on `--bg` with a dashed `--mine` edge; the sounds from the videos plain (serif names with an `--accent` rule, source style). The player dock (`.player`) is the tab bar's `--bar` material just above it, with a 13px label, a 44px Close player and Spotify's 80px player; `body.has-player` moves `main`'s padding and the toast up by `--dock-h`.
- The switch (`.switch`, `.switch-knob`, `.switch-row`): an iOS switch, `--accent` when on, its state also in words in the hint beside it; its vertical hit area widens to 45px (`inset: -7px 0`) without overflowing horizontally at `320px`. In dark mode the knob of an on switch is `--accent-ink` (white on the light green track is under 3:1).
- Bottom sheet: `<dialog>` with `.sheet`: iOS sheet with 26px top corners and a grabber (`.sheet::before`, decorative; `--mine` on the note sheet), safe-area padding; `.facts` rows wrap long values (such as email addresses) via `min-width: 0; overflow-wrap: anywhere` so they fit at `320px`.

Safe-area insets (`env(safe-area-inset-*)`) pad the navigation bar (top and sides), the tab bar (bottom and sides), body sides and sheets; tap targets are at least 44px (segmented controls, map filter chips and selects, the priority segments 44px wide too, breadcrumb and list links); body text 17px.

### Today

Collections (wave 4) are the owner's, so `--mine`: the collect line (`.collect-line`) with `.col-chip` links on `--mine-soft` and a `.mark-btn`; "+ Collect" (`.collect-on`) stacked under "+ Note" in `.item-btns`; the collect sheet's checkbox rows (`.col-picks`, `accent-color: var(--mine)`) and name form (`.col-form`); collection pages reuse the queue rows and `.queue-check.remove`; the map's Collection select reuses `.folder-pick`.

The day's idea is a regular `.card` (source content). Its reason is a word chip (`.today-chip`): Priority 1 in the `--mine` fill (like the P badges), Go deeper in `--mine-soft` with a `--mine` outline, Not touched yet in the `--accent` fill, From your library in the quiet `--surface-2` fill; the word always says it. The claim is 23–29px serif; the quote uses `.quote`; an idea with no quote shows Claude's take in a `--claude-soft` box (`.today-take`). Below the reading card, the question is 19px serif; the day's answers are the usual `--mine` note cards.

### Home screen widget

In the Data sheet: `.script-link` ("Show the script", an `--accent` 44px link) and `.widget-steps` (a disclosure whose summary is a 44px `--accent` row). The Account section ([accounts.md](accounts.md)) reuses `.token-form` for its email and code forms and adds `.privacy` (the privacy note: a disclosure like `.widget-steps`, its list in `--ink`) and `.check-row` (the 44px "I've read" checkbox row, a 22px box). The widget itself (Scriptable) uses its own colors that follow light and dark: a warm off-white or dark gray ground, the quote in Georgia italic in the ink color, the creator and claim in a softer gray, and "tane · Today" in the accent green.

## Icon

A cream seed with one leaf on the accent green (`icons/icon.svg`, rounded; the PNGs are full-bleed squares for iOS and maskable use). `scripts/icons.mjs` draws all of them from one set of shapes, with no dependencies; the header mark in `index.html` uses the same geometry.

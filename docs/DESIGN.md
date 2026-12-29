---
owns:
  - styles.css
status: current
---

# tane — Design System (`DESIGN.md`)

Apple HIG-native, editorial, zero-dependency phone PWA design contract (`390×844` primary, `320×568` floor). Preserves `tane`'s strict three-voice separation (source ideas vs. owner's `--mine` voice vs. offline `--claude` analysis), OLED dark mode, collapsing large-title navigation bar, and automated WCAG contrast floors (`scripts/contrast.mjs`).

## 1. Three-Voice Palette (Contrast-Verified)

| Voice / Surface | Light | Dark | Role |
|---|---|---|---|
| `--bg` / `--surface` / `--surface-2` | `#f3f4ed` / `#fffef9` / `#e6eae0` | `#000000` / `#181e1a` / `#292f2b` | Sage paper and cream cards; green-black surfaces over OLED black |
| `--accent` (Botanical Green) | `#3b6633` | `#93c486` | Navigation tint, links, primary CTAs, seed mark |
| `--mine` (Violet) | `#7a3d8c` | `#d6a2e8` | Owner's notes, own ideas, priority/covered marks, collections, FAB |
| `--claude` (Blue) | `#2b5397` | `#9fbcee` | Offline analyst perspectives & discussions |
| `--supports` / `--contradicts` / `--extends` | Semantic | Semantic | Idea graph edge types (always paired with text labels) |

The fast check enforces contrast of at least 7:1 for `ink` and `muted` and 4.5:1 for colored text on all surfaces.

## 2. Typography & Editorial Pairing

- **Display / UI (`--display` / `--sans`):** SF Pro Display & SF Pro Text (`34px` collapsing Large Title, `22px` Title 2, `17px` body/rows, `15px` subheadline, `13px` uppercase section headers).
- **Ideas, Quotes & Verses (`--serif`):** `ui-serif, "New York", "Iowan Old Style", Georgia, serif` so claims and verses read with book-like calm.
- **Tabular numerals:** Counts and progress positions stay aligned cleanly.

## 3. Native iOS Chrome, Sheets & Motion

- **Collapsing navigation bar** — When the heading scrolls under the bar, show a 0.5px hairline and a centered title of up to two lines. At 600px and below use solid `--bar` and a short "Back" link. Wider screens keep the parent name and translucent `saturate(180%) blur(24px)` material. See [navigation components](design-system.md#components).
- **Narrow screens** — At 320px, long Data values and Continue context wrap. Keep the switch hit area inside the row horizontally. Pressed Back and toolbar controls stay legible in `--ink`, with an underline on Back. Reduced motion disables the title fade.
- **Bottom navigation:** Keep the floating tab capsule and the violet quick-note button side by side, below the player. Use a solid fill for the current tab (green, violet for Mine).
- **Short phones**. At up to 480px wide and 740px high, Areas pairs the large title with search and moves the totals below browsing. At 320×568, 360×600 and 361×600, check that the entire key on the opening demo map sits above the tabs and the search focus outline stays visible. Reserve 84px plus the safe area below focused items.
- **Bottom Sheets (`<dialog>`):** Modern `26px` top corner radius, top grabber pill, `@starting-style` + `transition-behavior: allow-discrete` spring slide-up/down (`--spring-sheet`), and blurred backdrop (`blur(4px)`).
- **Spring Physics (CSS `linear()`):** `--spring-snappy` for iOS toggle switches (`51×31px`), FAB, buttons, chips, segmented controls, and toasts; full `@media (prefers-reduced-motion: reduce)` disablement.
- **View Transitions:** `document.startViewTransition()` on hash navigation (`navigated()`), keeping `.top`, `.tabs`, and `.fab` pinned while `<main>` transitions smoothly.

## 4. Guardrails

- Zero third-party scripts or runtime AI; strict CSP (only Spotify embed frame on explicit tap Play, and GitHub API for private `tane-data`).
- Never mix read-only library content with owner's `--mine` content in one block or store.

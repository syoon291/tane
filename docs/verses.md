---
owns:
  - verses.js
  - memorize.js
  - verses-view.js
  - verse-sheet.js
status: current
---

# Verses

Wave 5: Bible verses (NIV) tied to the owner's themes and ideas, the places where one verse ties several of them together, and memorizing them. Suggestions come from furikaeri's export (read-only, in the library); every choice the owner makes is their own content (`--mine` buttons, owner stores, synced and backed up).

## The switch

A "Bible verses (NIV)" switch at the top of the Data sheet turns every verse feature on or off: the Verses tab, the Verses section on area, theme and idea pages, and Today's review link (and the Data sheet's notice). Off hides them only; nothing is deleted, the owner's choices and memorizing keep syncing, and the Mine export still lists the verses. A `#verses` link while off shows "Bible verses are off" with "Turn on Bible verses". The choice is remembered on the device (`localStorage` `tane.versesOn`, read in a try) and starts off. Views get it as `versesOn` on the owner's content (`app.js` `mineApi`).

## Where the verses come from

- The library's `verses` and `verses_notice` ([library.md](library.md)): 0-3 suggestions per theme and idea, each with a one-line reason. The words are the model's (`text_source: "model"`), never checked against a Bible, so every reference links to Bible Gateway in the NIV (`gatewayUrl`), and the page says the words are unchecked. `verses_notice` (the NIV copyright notice) shows under every list of verses and in the Data sheet.
- No Bible text in this public repo: the demo library has real references with made-up placeholder words, and the fast check fails on a demo verse whose words are not marked as a placeholder. Real NIV text lives only in the private tane-data repo and on the owner's devices.

## References (`verses.js`, pure)

- `normalizeReference`: "prov 3:5-6" → "Proverbs 3:5-6". The 66 books as the NIV names them ("Psalm", "Song of Songs"), a unique prefix or a known short form ("Ps", "Jn", "Phil", "1 Cor", "II Tim", "1st John"), "Book C", "C:V", "C:V-V", "C:V-C:V" (a range within one chapter is shortened). Anything else (an unknown or ambiguous book, no chapter) is refused.
- A verse is known by `refKey` (the normalized reference, lowercased), so a suggestion and the same verse added by hand are one verse, and its page is `#verses/verse/<key>`.

## Records (owner stores, DB v5)

- `verseTies` `{ id: "<ref key>|<type>:<itemId>", ref, type, itemId, choice, reference }`, one per verse and item, `choice` `kept | rejected | added`. One record per pair (like collection memberships) so choices made on two phones both survive a sync; undoing a choice deletes the record (a tombstone carries it).
- `myVerses` `{ id: <ref key>, reference, text, createdAt }`: a verse the owner added, or their own words for a suggested one. Their words win over the model's everywhere (the page, the review, the export); emptying them goes back to the suggestion's.
- `verseCards` `{ id: <ref key>, reference, step, due, reviews, lapses, addedAt, lastAt? }`: memorization (below).

`allVerses(ix, mine)` joins the library's suggestions and the owner's records by key: each verse's ties (every one, set-aside ones included), `targets` (the ties that count: not set aside), `kept` (kept or added somewhere, own words, or memorizing) and `shared` (two or more targets). `versesFor` buckets one page's verses into suggested, kept and set aside.

## Memorizing (`memorize.js`, pure)

- Spaced repetition by steps: "Got it" waits `INTERVALS[step]` days (1, 3, 7, 14, 30, 60, 120) and moves up a step; "Not yet" starts over and comes back tomorrow. Days are the phone's local days (`today.js` `dayKey`).
- A review session (`#verses/review`, memory only; leaving the page ends it): today's due cards, oldest first. A missed card comes back once at the end of the same session for another try, which is not recorded again. "Practise all" and a verse's "Practise it" go through cards without moving any schedule.
- Hints: **First letters** (each word cut to its first letter, punctuation kept: "F G s l t w,") or **From memory** (nothing). The choice is remembered on the device (`localStorage` `tane.verseMode`).

## Screens (`verses-view.js`, HTML strings)

- **Area, theme and idea pages**: a collapsed "Verses (N)" section under Claude's take (`data-keep-open`, so it stays open through a re-render): "Yours here" (kept, with Memorize; added ones in the `--mine` card with "You added" and Remove), "Suggested" (Keep / Not for this), "Set aside (N)" folded with Bring back, "+ Add a verse", the notice. Each verse: its reference (to its page), an NIV link (new tab), the words and where they come from, the reason, and "Also ties in" (the other themes and ideas it is tied to). Area pages show the section only when a verse is tied there.
- **The add sheet** (`verse-sheet.js`, a `<dialog>`): a reference box that says how it reads ("Reads as John 3:16") and optional words (needed to memorize). A verse the library already suggests there is saved as kept; anything else as added.
- **Verses tab** (`#verses`, between Explore and Mine): the Memorize card (due today, Review N, Practise all), filters Shared (the default when any verse is shared: where themes meet, most ties first), Yours, All, and a search over references, words and the names of what they tie to.
- **A verse** (`#verses/verse/<key>`, back goes to Verses): the words, Read it in the NIV, Memorize and Practise it, how well it is known and when it is next due, "Where it ties in" (each theme or idea with its reason and Keep / Not for this / Remove), set-aside ties, and "Use your own words" (a form; Delete for a verse only the owner added).
- **Review** (`#verses/review`): the hint toggle, "1 of N", the reference, the hint, Show the verse, then Not yet / Got it, and Done with the count. Focus moves to the reference, the shown words and Done in turn.
- **Today** links to the review when verses are due ("2 verses to review today").

## Export

The Mine export lists the verses the owner kept, added or memorizes: the reference, their own words (never the suggested ones), each choice with the item's text, and the memorizing state ([notes.md](notes.md#export-exportjs)).

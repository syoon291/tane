---
owns:
  - today.js
  - today-view.js
status: current
---

# Today

Wave 3: one idea a day from the library, with a quote, its video and a question, so the owner writes a little every day. The app opens on Today (an empty hash); `#today` is its address. No AI and no reminders: the rotation is plain code on the phone.

## The day's record (`today.js`, pure)

- `days` (an owner store since phase 1, now used): `{ id: "YYYY-MM-DD" (local day), ideaId, reason, shown: [idea ids], editedAt }`. `ideaId` is the idea showing now; `shown` is every idea shown that day, in order. `reason` is `deeper | priority | fresh | any`.
- The day's idea is picked the first time Today renders that day and saved at once, so it stays the same all day and, after a sync, on every device. The save is quiet, like a visit (`mine-store.js` `saveDay`): it marks the sync pending but never starts one.
- A saved day whose idea left the rotation (retired, or its theme moved to relatable) is picked again (`dayValid`).
- "Answered" is not stored: it is any note about the idea (its videos and quotes included) written that local day (`answeredOn`).
- Merge (`combineDays`, in `progress.js` `RESOLVERS`): the newer edit wins and the `shown` lists add up, so "Another" on one phone never brings back an idea the other already skipped. Backups reject a day without a string `ideaId` or with a `shown` that is not a list of ids.

## The rotation (`pickToday`)

In order, the first that has something:

1. **Go deeper**, every 4th day (counted by day number): an idea the owner wrote about at least 21 days ago, the oldest writing first, not brought back in those 21 days.
2. **Priority 1**: ideas marked P1, then the ideas of P1 themes, then of P1 areas (oldest mark first), not covered.
3. **Not touched yet**: nothing written about it and not covered. One life area per day (the area turns with the day number and with each "Another"); inside it, ideas never opened first, then library order.
4. **Go deeper** on any other day, when 2 and 3 are empty.
5. **Anything**: never shown first, then the longest ago.

An idea shown in the last 14 days waits in steps 2 and 3. Themes in the `relatable` folder never come up here but stay in Explore. "Another" picks again leaving out the day's `shown`; once every idea has been shown it goes round again, the one shown longest ago that day first, never the current one. The same day, library and owner data always give the same pick.

## Planned days (the widget)

`planAhead` (run by each notes sync, [widget.md](widget.md)) saves the [next seven days](../today.js#L195), today included, as `days` records with `planned: true` and `shown: [ideaId]`, so the home screen widget can show the day's quote before tane is opened.

- Today's day: a valid saved day stays (it may have been shown); none yet is planned now. Later days that are planned are planned again on every sync (only the ones that changed are saved), each counting the days before it as shown, so new marks and notes reach the plan. A day that is not planned is never replanned.
- When Today opens on a planned day it shows that idea and saves the day without `planned` (quietly), so it counts as shown from then on.
- `lastShown` only looks at days before the current one, so future planned days never hold an idea back from today.
- `combineDays`: a planned side's idea is never added to the other side's `shown` (it was never shown), and a day really shown on one device beats a day only planned on another, whatever the edit times.

## The screen (`today-view.js`)

- The date (eyebrow), the large title "Today".
- The idea card (source style): the reason as a word chip ("Priority 1", "Go deeper · you wrote about this 4 weeks ago", "Not touched yet · from <area>", "From your library"), area › theme, the claim (a link to the idea page) with its marks, and one quote with its creator, video and "Open in TikTok"; an idea with no quote shows Claude's take in the `--claude` style instead. The footer pairs the video count with "Open the idea". Quote and question are chosen per day (a hash of the day and the idea), so they stay put all day.
- On a go-deeper day, "What you wrote before": the latest earlier note, in the `--mine` style.
- The question (the idea's own prompt, else Claude's question), then the day's answers ("You wrote about this today", the notes themselves), and the buttons: Write about it (Write more once answered; opens the note sheet linked to the idea and the question), Another idea.
- Earlier days: the last six days, each with "You wrote about it" when it was answered that day.
- The "+" button on Today links the note to the day's idea.
- On the day's idea card, when the idea has an ambiance (its own, its theme's or its area's): "Play ambiance", which plays it in the player dock ([music.md](music.md)).
- Under the day's question, when verses are due: "N verses to review today", a row that opens the review ([verses.md](verses.md)).

## Design decisions

- The pick is stored, not recomputed: reading the idea (a visit) or covering it would otherwise change the day's idea under the owner.
- Priority first, per the v2 plan: what the owner marked to read first beats the untouched rotation; "go deeper" interrupts only every few days.

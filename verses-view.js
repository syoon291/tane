// Verses as HTML (wave 5; the logic is in verses.js and memorize.js): the
// collapsed "Verses" section on area, theme and idea pages (keep or set aside
// each suggestion, add your own), the Verses tab (memorizing, the verses
// shared across themes, yours, all), one verse's page, and the review.
// Suggested words are the model's: each reference links to Bible Gateway
// (NIV) to check, and the NIV notice shows wherever verses do. What the
// owner added wears --mine. No DOM, so it renders under `node --test`.
import { esc } from "./ui.js";
import { plural } from "./library.js";
import { allVerses, versesFor, resolveTarget, gatewayUrl, verseHref, filterVerses, searchVerses, sharedVerses, VERSE_FILTERS } from "./verses.js";
import { dueCards, dueLabel, strength, firstLetters, MODES, isRetry } from "./memorize.js";

const heading = (text, cls = "") => `<h2 class="page-title ${cls}" tabindex="-1" data-focus>${esc(text)}</h2>`;
const crumbs = (items) => `<nav class="crumbs" aria-label="Breadcrumb"><ol>${items.map((c, i) => (i === items.length - 1 ? `<li><span aria-current="page">${esc(c.label)}</span></li>` : `<li><a href="${esc(c.href)}">${esc(c.label)}</a></li>`)).join("")}</ol></nav>`;
const VERSES = { label: "Verses", href: "#verses" };
const TYPE_WORD = { area: "Area", theme: "Theme", idea: "Idea" };
const bookMark = `<svg class="verse-mark" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5C4 4.7 4.7 4 5.5 4H11v16H5.5c-.8 0-1.5-.7-1.5-1.5zM20 5.5c0-.8-.7-1.5-1.5-1.5H13v16h5.5c.8 0 1.5-.7 1.5-1.5z"/></svg>`;

// Every verse for this render (library and the owner's, joined).
export const versesOf = (ix, mine) => allVerses(ix, mine?.verseData ?? {});

// The NIV notice (from the library) as a footnote, wherever verses show.
export function noticeLine(ix) {
  return ix?.versesNotice ? `<p class="hint verse-notice">${esc(ix.versesNotice)}</p>` : "";
}

const nivLink = (reference, cls = "niv-link", label = "NIV") => `<a class="${cls}" href="${esc(gatewayUrl(reference))}" target="_blank" rel="noopener noreferrer">${label}<span aria-hidden="true"> ↗</span><span class="visually-hidden">: ${esc(reference)} on Bible Gateway (opens a new tab)</span></a>`;

const sourceNote = (v) => (v.textSource === "you" ? `<p class="verse-src mine-src">Your words</p>` : v.textSource === "model" ? `<p class="verse-src">Words as suggested, not checked: compare them with the NIV.</p>` : "");

const words = (v) => (v.text ? `<blockquote class="verse-text">${esc(v.text)}</blockquote>` : `<p class="hint">No words yet. Add them from your Bible on the verse's page to memorize it.</p>`);

// A choice button on a verse for one item. choice: what it sets ("" undoes).
function tieBtn(v, type, id, choice, label, pressed, what) {
  return `<button class="mark-btn verse-btn" type="button" id="vt-${esc(choice || "undo")}-${esc(v.key)}-${esc(id)}" data-act="verse-tie" data-key="${esc(v.key)}" data-ref="${esc(v.reference)}" data-type="${esc(type)}" data-id="${esc(id)}" data-choice="${esc(choice)}"${pressed == null ? "" : ` aria-pressed="${pressed}"`}>${label}<span class="visually-hidden">: ${esc(v.reference)} ${esc(what)}</span></button>`;
}

export function memorizeBtn(v) {
  const on = !!v.card;
  return `<button class="mark-btn verse-btn memo-btn" type="button" id="vm-${esc(v.key)}" data-act="verse-card" data-key="${esc(v.key)}" data-ref="${esc(v.reference)}" aria-pressed="${on}"${!on && !v.text ? " disabled" : ""}>${on ? `Memorizing <span aria-hidden="true">✓</span>` : "Memorize"}<span class="visually-hidden">: ${esc(v.reference)}</span></button>`;
}

// The other places a verse ties in (links), for "Also ties in".
function alsoLine(ix, v, type, id) {
  const others = v.targets.filter((t) => !(t.type === type && t.id === id)).map((t) => resolveTarget(ix, t.type, t.id)).filter((r) => !r.missing);
  if (!others.length) return "";
  const shown = others.slice(0, 3).map((r) => `<a href="${esc(r.href)}">${esc(short(r.title))}</a>`).join(", ");
  return `<p class="verse-also"><span class="also-label">Also ties in</span> ${shown}${others.length > 3 ? `, <a href="${esc(verseHref(v.key))}">${others.length - 3} more</a>` : ""}</p>`;
}

const short = (s, max = 48) => { const t = String(s ?? "").trim(); if (t.length <= max) return t; const c = t.slice(0, max); return `${c.slice(0, c.lastIndexOf(" ") > max / 2 ? c.lastIndexOf(" ") : max).trimEnd()}…`; };

// One verse on an item's page. bucket: suggested | kept | rejected.
function verseItem(ix, { verse: v, tie }, type, id, name, bucket) {
  const added = tie.choice === "added";
  const acts = bucket === "rejected"
    ? tieBtn(v, type, id, "", "Bring back", null, `, set aside for ${name}`)
    : added
      ? `${memorizeBtn(v)}${tieBtn(v, type, id, "", "Remove", null, `from ${name}`)}`
      : `${tieBtn(v, type, id, tie.choice === "kept" ? "" : "kept", tie.choice === "kept" ? `Kept <span aria-hidden="true">✓</span>` : "Keep", tie.choice === "kept", `for ${name}`)}${bucket === "kept" ? memorizeBtn(v) : tieBtn(v, type, id, "rejected", "Not for this", null, `for ${name}`)}`;
  return `<li class="verse-card${added ? " mine-verse" : ""}">
    ${added ? `<p class="you"><span class="mine-badge">You added</span></p>` : ""}
    <p class="verse-ref"><a href="${esc(verseHref(v.key))}">${esc(v.reference)}</a>${nivLink(v.reference)}</p>
    ${bucket === "rejected" ? "" : `${words(v)}${sourceNote(v)}`}
    ${tie.why ? `<p class="why"><span class="visually-hidden">Why: </span>${esc(tie.why)}</p>` : ""}
    ${bucket === "rejected" ? "" : alsoLine(ix, v, type, id)}
    <div class="verse-acts">${acts}</div>
  </li>`;
}

// The collapsed "Verses" section on an area, theme or idea page. Shown when
// the library suggests a verse here or the owner tied one (and, with the
// owner's content, always on themes and ideas, so a verse can be added).
export function versesSection(ix, mine, type, id, name) {
  if (!mine?.verseData || !mine.versesOn) return "";
  const all = versesOf(ix, mine);
  const b = versesFor(all, type, id);
  const count = b.suggested.length + b.kept.length;
  if (!count && !b.rejected.length && type === "area") return "";
  const list = (items, bucket) => items.map((e) => verseItem(ix, e, type, id, name, bucket)).join("");
  const body = `
    ${b.kept.length ? `<h4>Yours here</h4><ul role="list" class="verse-list">${list(b.kept, "kept")}</ul>` : ""}
    ${b.suggested.length ? `<h4>Suggested</h4><p class="hint">Keep the ones that speak to this; set the others aside.</p><ul role="list" class="verse-list">${list(b.suggested, "suggested")}</ul>` : ""}
    ${!count ? `<p class="hint">No verse here yet. Add one that comes to mind.</p>` : ""}
    ${b.rejected.length ? `<details class="verse-aside"><summary>Set aside (${b.rejected.length})</summary><ul role="list" class="verse-list">${list(b.rejected, "rejected")}</ul></details>` : ""}
    <button class="btn ghost verse-add" type="button" data-act="verse-add" data-type="${esc(type)}" data-id="${esc(id)}" data-label="${esc(name)}" aria-haspopup="dialog">+ Add a verse<span class="visually-hidden"> to ${esc(name)}</span></button>
    ${noticeLine(ix)}`;
  return `<details class="verses-take" data-keep-open="verses-${esc(id)}">
    <summary>${bookMark}<span class="verses-title">Verses${count ? ` <span class="count">(${count})</span>` : ""}</span>${b.kept.length ? `<span class="verses-kept">${b.kept.length} yours</span>` : ""}</summary>
    <div class="verses-body">${body}</div>
  </details>`;
}

// ---------- the Verses tab ----------

function memorizeCard(mine) {
  const cards = mine?.cards ?? [];
  const due = dueCards(cards);
  if (!cards.length) {
    return `<section class="card memo-card" aria-labelledby="memo-h"><h3 id="memo-h">Memorize</h3>
      <p class="hint">Tap Memorize on a verse to learn it by heart. tane brings it back on the day you are about to forget it: tomorrow, then in 3 days, a week, two weeks, and so on.</p></section>`;
  }
  const next = [...cards].sort((a, b) => String(a.due).localeCompare(String(b.due)))[0];
  return `<section class="card memo-card" aria-labelledby="memo-h"><h3 id="memo-h">Memorize</h3>
    <p class="memo-count">${due.length ? `<b>${esc(plural(due.length, "verse"))} to review today</b>` : "Nothing to review today."} <span class="row-meta">${esc(plural(cards.length, "verse"))} in all${!due.length && next ? ` · ${esc(dueLabel(next).replace("Next: ", "next "))}` : ""}</span></p>
    <div class="btn-row">
      ${due.length ? `<button class="btn" type="button" data-act="review-start" data-id="due">Review ${due.length}</button>` : ""}
      <button class="btn ghost" type="button" data-act="review-start" data-id="all">Practise all${due.length ? "" : ` ${cards.length}`}</button>
    </div></section>`;
}

function verseRow(ix, v) {
  const ties = v.targets.map((t) => resolveTarget(ix, t.type, t.id)).filter((r) => !r.missing);
  const meta = [ties.length ? `Ties ${ties.length}: ${ties.slice(0, 2).map((r) => short(r.title, 30)).join(", ")}${ties.length > 2 ? ` and ${ties.length - 2} more` : ""}` : "Not tied to anything", v.kept ? "Yours" : "", v.card ? "Memorizing" : ""].filter(Boolean).join(" · ");
  return `<li><a class="row" href="${esc(verseHref(v.key))}">
    <span class="row-title">${esc(v.reference)}${v.shared ? ` <span class="shared-badge">Shared</span>` : ""}</span>
    ${v.text ? `<span class="row-sum verse-snip">${esc(short(v.text, 110))}</span>` : ""}
    <span class="row-meta">${esc(meta)}</span>
  </a></li>`;
}

// The Verses tab's list part (redrawn on each search keystroke).
export function versesResults(ix, mine, filter, query = "") {
  const all = versesOf(ix, mine);
  if (!all.length) return `<p class="card empty">No verses yet. Suggestions come with the next export from furikaeri; you can also add your own on any theme or idea.</p>`;
  const list = searchVerses(filterVerses(all, filter), query, ix);
  if (!list.length) {
    if (query.trim()) return `<p class="card empty">No ${filter === "all" ? "" : `${VERSE_FILTERS[filter].toLowerCase()} `}verse matches “${esc(query.trim())}”.</p>`;
    if (filter === "shared") return `<p class="card empty">No verse ties two themes or ideas together yet. Look at All, or add a verse you know to a second theme.</p>`;
    return `<p class="card empty">None of yours yet. Keep a suggestion on a theme or idea, or add a verse.</p>`;
  }
  return `<ul role="list" class="rows verse-rows">${list.map((v) => verseRow(ix, v)).join("")}</ul>`;
}

// The default filter: Shared when a verse ties two things, else All.
export const defaultFilter = (ix, mine) => (sharedVerses(versesOf(ix, mine)).length ? "shared" : "all");

export function versesHome(ix, mine, { filter = "shared", query = "" } = {}) {
  const all = versesOf(ix, mine);
  const shared = all.filter((v) => v.shared).length, kept = all.filter((v) => v.kept).length;
  const chips = Object.entries(VERSE_FILTERS).map(([k, label]) => `<button class="chip" type="button" data-act="verse-filter" data-id="${k}" aria-pressed="${k === filter}">${esc(label)}</button>`).join("");
  return `
    ${heading("Verses")}
    ${crumbs([{ label: "Verses" }])}
    <p class="sub">Bible verses (NIV) tied to your themes and ideas.${all.length ? ` ${esc(plural(all.length, "verse"))} · ${shared} shared across themes · ${kept} yours.` : ""}</p>
    ${memorizeCard(mine)}
    ${all.length ? `<div class="filters" role="group" aria-label="Show">${chips}</div>
    <div class="search"><label for="verses-q" class="visually-hidden">Search the verses</label><input id="verses-q" type="search" placeholder="Search verses, words, themes" value="${esc(query)}" autocomplete="off"></div>` : ""}
    ${filter === "shared" && all.length ? `<p class="hint">Verses that tie two or more of your themes and ideas together: where they meet.</p>` : ""}
    <div id="verses-results">${versesResults(ix, mine, filter, query)}</div>
    ${noticeLine(ix)}`;
}

// ---------- one verse ----------

function tieRow(ix, v, t) {
  const r = resolveTarget(ix, t.type, t.id);
  const name = r.missing ? "it" : short(r.title, 60);
  const head = `<span class="row-meta">${esc(TYPE_WORD[t.type] ?? "")}${t.choice === "kept" ? " · Kept" : t.choice === "added" ? " · You added" : t.choice === "rejected" ? " · Set aside" : " · Suggested"}</span>
    <span class="row-title${t.type === "idea" ? " claim" : ""}${r.missing ? " missing" : ""}">${esc(r.title)}</span>
    ${t.why ? `<span class="row-sum">${esc(t.why)}</span>` : ""}`;
  const link = r.href ? `<a class="row" href="${esc(r.href)}">${head}</a>` : `<span class="row">${head}</span>`;
  const acts = t.choice === "rejected" ? tieBtn(v, t.type, t.id, "", "Bring back", null, `for ${name}`)
    : t.choice === "added" ? tieBtn(v, t.type, t.id, "", "Remove", null, `from ${name}`)
      : `${tieBtn(v, t.type, t.id, t.choice === "kept" ? "" : "kept", t.choice === "kept" ? `Kept <span aria-hidden="true">✓</span>` : "Keep", t.choice === "kept", `for ${name}`)}${t.choice ? "" : tieBtn(v, t.type, t.id, "rejected", "Not for this", null, `for ${name}`)}`;
  return `<li class="tie-row${t.choice === "added" ? " mine-tie" : ""}">${link}<div class="verse-acts">${acts}</div></li>`;
}

export function versePage(key, ix, mine) {
  const v = versesOf(ix, mine).find((x) => x.key === key);
  if (!v) {
    return `${heading("Not found")}${crumbs([VERSES, { label: "Not found" }])}<p class="sub">That verse is not here any more. The library may have changed, or you removed it.</p><p><a class="btn ghost" href="#verses">Back to Verses</a></p>`;
  }
  const live = v.ties.filter((t) => t.choice !== "rejected"), aside = v.ties.filter((t) => t.choice === "rejected");
  const memo = v.card ? `<p class="row-meta memo-state">${esc(strength(v.card))} · ${esc(dueLabel(v.card))}</p>` : "";
  const ownOnly = !v.libraryId;
  return `
    <p class="eyebrow">${bookMark}Verse${v.shared ? ` <span class="shared-badge">Shared</span>` : ""}</p>
    ${heading(v.reference, "verse-title")}
    ${crumbs([VERSES, { label: v.reference }])}
    ${v.text ? `<blockquote class="verse-text big" id="verse-words-shown">${esc(v.text)}</blockquote>` : `<p class="hint">No words yet: add them below from your Bible to memorize this verse.</p>`}
    ${sourceNote(v)}
    <p>${nivLink(v.reference, "btn ghost niv-btn", "Read it in the NIV")}</p>
    <div class="marks-bar verse-memo">${memorizeBtn(v)}${v.text ? `<button class="mark-btn verse-btn" type="button" data-act="review-start" data-id="${esc(v.key)}">Practise it</button>` : ""}</div>
    ${memo}
    <section class="block" aria-labelledby="ties-h">
      <h3 id="ties-h">Where it ties in <span class="count">${live.length}</span></h3>
      ${live.length ? `<ul role="list" class="rows tie-rows" aria-labelledby="ties-h">${live.map((t) => tieRow(ix, v, t)).join("")}</ul>` : `<p class="hint">Not tied to a theme or idea. Add it from a theme's or idea's Verses section.</p>`}
      ${aside.length ? `<details class="verse-aside"><summary>Set aside (${aside.length})</summary><ul role="list" class="rows tie-rows">${aside.map((t) => tieRow(ix, v, t)).join("")}</ul></details>` : ""}
    </section>
    <details class="col-manage verse-words-edit"${v.text ? "" : " open"}>
      <summary>${v.own?.text ? "Edit your words" : "Use your own words"}</summary>
      <form id="verse-words" class="col-form" data-key="${esc(v.key)}" data-ref="${esc(v.reference)}">
        <label for="verse-words-text">The verse, from your Bible</label>
        <textarea id="verse-words-text" rows="4" autocapitalize="sentences">${esc(v.own?.text ?? "")}</textarea>
        <button class="btn mine-btn" type="submit">Save the words</button>
      </form>
      <p id="verse-words-msg" class="msg" role="status" aria-live="polite"></p>
      <p class="hint">${v.libraryId ? "Your words replace the suggested ones, here and when you memorize. Empty the box to go back to the suggestion." : "These are the words you memorize."}</p>
      ${ownOnly ? `<p><button class="link-btn danger" type="button" data-act="verse-delete" data-key="${esc(v.key)}">Delete this verse</button></p>` : ""}
    </details>
    ${noticeLine(ix)}`;
}

// ---------- the review ----------

// session: memorize.js startSession/answer, or null. mode: "letters" | "blank".
export function reviewPage(ix, mine, session, mode = "letters") {
  const all = versesOf(ix, mine);
  const byKey = new Map(all.map((v) => [v.key, v]));
  const seg = Object.entries(MODES).map(([k, label]) => `<button class="seg-btn" type="button" data-act="verse-mode" data-id="${k}" aria-pressed="${k === mode}">${esc(label)}</button>`).join("");
  const top = `${heading("Review")}${crumbs([VERSES, { label: "Review" }])}
    <div class="seg mode-seg" role="group" aria-label="Hint">${seg}</div>`;
  const cards = mine?.cards ?? [];
  if (!session || !session.ids.length) {
    return `${top}<div class="card empty"><p>Nothing to review today.</p>
      ${cards.length ? `<button class="btn ghost" type="button" data-act="review-start" data-id="all">Practise all ${cards.length}</button>` : `<p class="hint">Tap Memorize on a verse first.</p>`}</div>
      <p><a class="btn ghost" href="#verses">Back to Verses</a></p>`;
  }
  if (session.at >= session.ids.length) {
    return `${top}<div class="card review-done" aria-labelledby="done-h"><h3 id="done-h" tabindex="-1">Done</h3>
      <p>${session.practice ? "Practice only: nothing was moved." : `${esc(plural(session.got, "verse"))} got right${session.missed ? `, ${session.missed} to go again tomorrow` : ""}.`}</p>
      <div class="btn-row"><a class="btn" href="#verses">Back to Verses</a>${cards.length ? `<button class="btn ghost" type="button" data-act="review-start" data-id="all">Practise all again</button>` : ""}</div></div>`;
  }
  const key = session.ids[session.at];
  const v = byKey.get(key);
  const text = v?.text ?? "";
  const retry = isRetry(session);
  const hint = mode === "letters" ? `<p class="verse-letters"><span class="visually-hidden">First letters: </span>${esc(firstLetters(text))}</p>` : `<p class="hint">Say it from memory, then check.</p>`;
  return `${top}
    <p class="row-meta review-pos">${session.at + 1} of ${session.ids.length}${session.practice ? " · practice, nothing is moved" : retry ? " · one more try" : ""}</p>
    <article class="card review-card" aria-labelledby="review-ref">
      <h3 id="review-ref" class="verse-ref-big" tabindex="-1">${esc(v?.reference ?? key)}</h3>
      ${session.shown ? `<blockquote class="verse-text big" id="review-words" tabindex="-1">${esc(text || "No words for this verse.")}</blockquote>` : hint}
    </article>
    ${session.shown ? `<div class="grade-row">
        <button class="btn ghost" type="button" data-act="review-grade" data-id="miss">Not yet</button>
        <button class="btn" type="button" data-act="review-grade" data-id="got">Got it</button>
      </div>` : `<div class="btn-row"><button class="btn" type="button" data-act="review-show">Show the verse</button></div>`}
    ${noticeLine(ix)}`;
}

export function renderVerses(route, ix, mine, opts = {}) {
  if (route.level === "verse") return versePage(route.id, ix, mine);
  if (route.level === "review") return reviewPage(ix, mine, opts.session, opts.mode);
  return versesHome(ix, mine, opts);
}

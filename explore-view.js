// Explore as a drill-down list: Areas > area (its themes) > theme (its ideas)
// > idea (claim, the videos behind it, its links, prompts, threads and core
// beliefs, and a separate "Your notes" section). Area, theme and idea pages
// also carry "Claude's take", collapsed: a third voice in its own --claude
// style, apart from both the videos and the owner. Discussions (tensions
// Claude sees between ideas) have a list and a page of their own. Each function returns the
// HTML for #view; every screen starts with one h2 (the large title) that the
// app focuses after navigation, then a breadcrumb. The back control lives in
// the navigation bar (nav.js, app.js). No DOM access here, so it renders under `node --test`.
import { esc } from "./ui.js";
import { hrefFor } from "./router.js";
import { plural } from "./library.js";
import { yourNotes } from "./mine-view.js";
import { mapBar, mapSection } from "./map-view.js";
import { marksBar, rowMarks, priorityOf, continueSection } from "./progress-view.js";
import { prioritySort } from "./progress.js";
import { collectBtn, collectLine } from "./collections-view.js";
import { versesSection } from "./verses-view.js";
import { musicSection } from "./music-view.js";

// The rows of a level, priority first when the owner asked for it.
const ordered = (list, mine, kind, on) => (on ? prioritySort(list, (x) => priorityOf(mine, kind, x.id)) : list);

// mine (optional): the owner's content (app.js mineApi). Without it the pages
// show no "Your notes" section (and no note buttons).
const noteBtn = (mine, type, id, label, extra = "") => mine ? `<button class="link-btn note-on" type="button" data-act="note" data-type="${type}" data-id="${esc(id)}"${extra}>+ Note<span class="visually-hidden"> on ${esc(label)}</span></button>` : "";

// Link kinds: a text label always goes with the color (never color alone).
// out: this idea -> the other; in: the other -> this idea.
export const KIND = {
  supports: { title: "Supports", out: "This idea supports", in: "Supports this idea" },
  contradicts: { title: "Contradicts", out: "This idea contradicts", in: "Contradicts this idea" },
  extends: { title: "Builds on", out: "This idea builds on", in: "Builds on this idea" },
};

function crumbs(items) {
  // items: [{ label, href }], the last one is the current page.
  const li = items.map((c, i) => i === items.length - 1
    ? `<li><span aria-current="page">${esc(c.label)}</span></li>`
    : `<li><a href="${esc(c.href)}">${esc(c.label)}</a></li>`).join("");
  return `<nav class="crumbs" aria-label="Breadcrumb"><ol>${li}</ol></nav>`;
}

// Claude's take. verdict text always goes with its word, never color alone.
export const VERDICT_LABEL = { "holds up": "Holds up", mixed: "Mixed", "push back": "Push back" };
const VERDICT_CLASS = { "holds up": "holds", mixed: "mixed", "push back": "push" };
const claudeLabel = (what = "perspective") => `<span class="claude-label"><span class="claude-mark" aria-hidden="true"></span>Claude · ${what}</span>`;
const replyBtn = (mine, type, id, on) => mine ? `<button class="btn mine-btn reply-btn" type="button" data-act="reply" data-type="${type}" data-id="${esc(id)}">Reply<span class="visually-hidden"> to Claude's take on ${esc(on)}</span></button>` : "";

// The collapsed "Claude's take" on an area, theme or idea page ("" when
// Claude has nothing on it). on: the item's name, for screen readers.
export function claudeTake(ix, targetId, mine, on) {
  const p = ix.perspectiveOf(targetId);
  const discs = ix.idea(targetId) ? ix.discussionsOf(targetId) : [];
  if (!p && !discs.length) return "";
  const body = p ? `
      ${p.verdict ? `<p class="verdict verdict-${VERDICT_CLASS[p.verdict]}"><span class="visually-hidden">Verdict: </span>${esc(VERDICT_LABEL[p.verdict])}</p>` : ""}
      <p class="take">${esc(p.take)}</p>
      ${p.better ? `<h3>A better version</h3><p class="better">${esc(p.better)}</p>` : ""}
      ${p.question ? `<h3>Claude asks</h3><p class="claude-q">${esc(p.question)}</p>` : ""}
      ${replyBtn(mine, "perspective", p.id, on)}` : "";
  const also = discs.length ? `<h3>In Claude's discussions</h3><ul role="list" class="claude-discs">${discs.map((d) => `<li><a href="${hrefFor("discussion", d.id)}">${esc(d.title)}</a></li>`).join("")}</ul>` : "";
  return `<details class="claude-take" data-keep-open="take-${esc(targetId)}">
    <summary>${claudeLabel()}<span class="claude-title">Claude's take</span></summary>
    <div class="claude-body">${body}${also}</div>
  </details>`;
}

const heading = (text, cls = "") => `<h2 class="page-title ${cls}" tabindex="-1" data-focus>${esc(text)}</h2>`;
const AREAS = { label: "Areas", href: hrefFor() };

// Search the source voice only. Show the exact evidence behind every indirect hit.
export function sourceResults(ix, query) {
  const fold = text => text.normalize("NFKC").toLowerCase();
  const needle = fold(query.trim());
  if (!needle) return "";
  const matches = text => text && fold(text).includes(needle);
  const direct = [], related = [];
  for (const idea of ix.activeIdeas()) {
    let evidence = "";
    if (!matches(idea.claim)) {
      for (const video of ix.videosOf(idea.id)) {
        const quote = video.quotes.find(q => matches(q.text));
        const point = video.keyIdeas?.find(matches);
        const excerpt = quote ? `“${quote.text}”`
          : point ? `Key point: ${point}`
          : matches(video.summary) ? `Summary: ${video.summary}` : "";
        if (!excerpt && !matches(video.creator) && !matches(video.title)) continue;
        evidence = [excerpt, video.title, video.creator].filter(Boolean).join(" · ");
        break;
      }
      if (!evidence) continue;
    }
    const bucket = evidence ? related : direct;
    bucket.push(`<li><a class="row" href="${hrefFor("idea", idea.id)}">
      <span class="row-title">${esc(idea.claim)}</span>
      ${evidence ? `<span class="row-sum">${esc(evidence)}</span>` : ""}
    </a></li>`);
  }
  const count = direct.length + related.length;
  const section = (label, rows) => rows.length
    ? `<h3>${label}</h3><ul class="rows" role="list">${rows.join("")}</ul>` : "";
  return `<div class="source-summary">
    <span>${count ? plural(count, "idea") + " found" : "No matches"}</span>
    <button type="button" class="link-btn" data-act="source-clear">Clear search</button>
  </div>
  ${count ? "" : '<p class="hint">Try a shorter phrase or a creator’s name.</p>'}
  ${section("Matching ideas", direct)}${section("Found in videos", related)}`;
}

// map (optional): { bar, map } from renderExplore: the Map | List toggle, and
// the map that takes the place of the list.
export function areasPage(ix, sourceLine = "", { query = "", bar = "", map = null, mine = null, prioFirst = false } = {}) {
  const t = ix.totals;
  const items = ordered(ix.areas, mine, "area", prioFirst).map((a) => {
    const s = ix.areaStats(a.id);
    return `<li><a class="row" href="${hrefFor("area", a.id)}">
      <span class="row-title">${esc(a.name)}</span>${rowMarks(mine, "area", a.id)}
      ${a.summary ? `<span class="row-sum">${esc(a.summary)}</span>` : ""}
      <span class="row-meta">${plural(s.themes, "theme")} · ${plural(s.ideas, "idea")}</span>
    </a></li>`;
  }).join("");
  return `
    ${heading("Areas")}
    ${crumbs([{ label: "Areas" }])}
    <dl class="library-totals" aria-label="Library totals">
      <div><dt>Areas</dt><dd>${t.areas}</dd></div>
      <div><dt>Themes</dt><dd>${t.themes}</dd></div>
      <div><dt>Ideas</dt><dd>${t.ideas}</dd></div>
      <div><dt>Videos</dt><dd>${t.videos}</dd></div>
    </dl>
    <div class="search"><label for="source-q" class="visually-hidden">Search ideas, quotes, video titles, summaries, key points and creators</label>
      <input id="source-q" type="search" placeholder="Search ideas, quotes, creators" autocomplete="off" value="${esc(query)}">
    </div>
    <div id="source-results">${sourceResults(ix, query)}</div>
    <div id="source-browse"${query.trim() ? " hidden" : ""}>
    ${continueSection(ix, mine)}
    ${bar}
    ${map ?? (items ? `<ul role="list" class="rows area-index">${items}</ul>` : `<p class="card empty">This library has no areas yet.</p>`)}
    ${ix.discussions.length ? `<h3 id="discs-h">Discussions</h3><ul role="list" class="rows" aria-labelledby="discs-h"><li><a class="row claude-row" href="${hrefFor("discussions")}">
      ${claudeLabel("discussions")}
      <span class="row-title">Where ideas pull against each other</span>
      <span class="row-meta">${plural(ix.discussions.length, "discussion")}</span>
    </a></li></ul>` : ""}
    </div>
    ${sourceLine ? `<p class="hint source-line">${sourceLine}</p>` : ""}`;
}

export function areaPage(ix, areaId, mine, { bar = "", map = null, prioFirst = false } = {}) {
  const a = ix.area(areaId);
  if (!a) return notFound("That area is not in the library.");
  const items = ordered(ix.themesOf(a.id), mine, "theme", prioFirst).map((t) => {
    const s = ix.themeStats(t.id);
    return `<li><a class="row" href="${hrefFor("theme", t.id)}">
      <span class="row-title">${esc(t.name)}</span>${rowMarks(mine, "theme", t.id)}
      ${t.summary ? `<span class="row-sum">${esc(t.summary)}</span>` : ""}
      <span class="row-meta">${plural(s.ideas, "idea")} · from ${plural(s.videos, "video")}</span>
    </a></li>`;
  }).join("");
  return `
    <p class="eyebrow">Area</p>
    ${heading(a.name)}
    ${crumbs([AREAS, { label: a.name }])}
    ${a.summary ? `<p class="sub">${esc(a.summary)}</p>` : ""}
    ${marksBar("area", a.id, mine, a.name)}
    ${bar}
    ${map ?? `<h3 id="themes-h">Themes</h3>
    ${items ? `<ul role="list" class="rows" aria-labelledby="themes-h">${items}</ul>` : `<p class="card empty">No themes in this area yet.</p>`}`}
    ${claudeTake(ix, a.id, mine, a.name)}
    ${versesSection(ix, mine, "area", a.id, a.name)}
    ${musicSection(ix, mine, "area", a.id, a.name)}
    ${yourNotes("area", a.id, ix, mine)}`;
}

export function themePage(ix, themeId, mine, { bar = "", map = null, prioFirst = false } = {}) {
  const t = ix.theme(themeId);
  if (!t) return notFound("That theme is not in the library.");
  const a = ix.area(t.areaId);
  const items = ordered(ix.ideasOf(t.id), mine, "idea", prioFirst).map((i) => `<li><a class="row" href="${hrefFor("idea", i.id)}">
      <span class="row-title claim">${esc(i.claim)}</span>${rowMarks(mine, "idea", i.id)}
      <span class="row-meta">from ${plural(ix.ideaCount(i.id), "video")}</span>
    </a></li>`).join("");
  return `
    <p class="eyebrow">Theme</p>
    ${heading(t.name)}
    ${crumbs([AREAS, { label: a.name, href: hrefFor("area", a.id) }, { label: t.name }])}
    ${t.summary ? `<p class="sub">${esc(t.summary)}</p>` : ""}
    ${marksBar("theme", t.id, mine, t.name)}
    ${bar}
    ${map ?? `<h3 id="ideas-h">Ideas</h3>
    ${items ? `<ul role="list" class="rows" aria-labelledby="ideas-h">${items}</ul>` : `<p class="card empty">No ideas in this theme yet.</p>`}`}
    ${claudeTake(ix, t.id, mine, t.name)}
    ${versesSection(ix, mine, "theme", t.id, t.name)}
    ${musicSection(ix, mine, "theme", t.id, t.name)}
    ${yourNotes("theme", t.id, ix, mine)}`;
}

function videoCard(v, mine) {
  const keys = v.keyIdeas.length ? `<h5>Key points</h5><ul role="list" class="keys">${v.keyIdeas.map((k) => `<li>${esc(k)}</li>`).join("")}</ul>` : "";
  const name = v.title || (v.creator ? `A video by ${v.creator}` : "A saved video");
  const quotes = v.quotes.map((q) => `<div class="quote-row"><blockquote class="quote">${esc(q.text)}</blockquote>${q.id && mine ? `<span class="item-btns">${noteBtn(mine, "quote", q.id, `the quote "${shorten(q.text, 40)}"`)}${collectBtn(mine, "quote", q.id, q.text, `the quote "${shorten(q.text, 40)}"`)}</span>` : ""}</div>`).join("");
  const link = v.url ? `<a class="btn ghost open-link" href="${esc(v.url)}" target="_blank" rel="noopener noreferrer">Open in TikTok<span class="visually-hidden"> (opens a new tab)</span></a>` : "";
  return `<li class="card video">
    <div class="video-head"><h4>${esc(name)}</h4>${mine ? `<span class="item-btns">${noteBtn(mine, "video", v.id, name)}${collectBtn(mine, "video", v.id, name, name)}</span>` : ""}</div>
    ${v.creator ? `<p class="creator">${esc(v.creator)}</p>` : ""}
    ${v.summary ? `<p>${esc(v.summary)}</p>` : ""}
    ${keys}
    ${quotes ? `<h5>Quotes</h5>${quotes}` : ""}
    ${link}
  </li>`;
}

function linksSection(ix, ideaId) {
  const links = ix.linksOf(ideaId);
  if (!links.length) return "";
  const groups = Object.entries(KIND).map(([kind, k]) => {
    const list = links.filter((l) => l.kind === kind);
    if (!list.length) return "";
    const items = list.map((l) => {
      const o = ix.idea(l.other);
      return `<li class="link-item">
        <span class="link-dir">${esc(k[l.dir])}</span>
        <a href="${hrefFor("idea", o.id)}" class="claim">${esc(o.claim)}</a>${o.status === "retired" ? ` <span class="badge">retired</span>` : ""}
        ${l.why ? `<p class="why">${esc(l.why)}</p>` : ""}
      </li>`;
    }).join("");
    return `<section class="link-group kind-${kind}" aria-labelledby="lk-${kind}">
      <h4 id="lk-${kind}"><span class="kind-mark" aria-hidden="true"></span>${esc(k.title)}</h4>
      <ul>${items}</ul>
    </section>`;
  }).join("");
  return `<section class="block" aria-labelledby="links-h"><h3 id="links-h">Connected ideas</h3>${groups}</section>`;
}

export function ideaPage(ix, ideaId, mine) {
  const i = ix.idea(ideaId);
  if (!i) return notFound("That idea is not in the library.");
  const { theme: t, area: a } = ix.parentsOf(i.id);
  const trail = t && a ? [AREAS, { label: a.name, href: hrefFor("area", a.id) }, { label: t.name, href: hrefFor("theme", t.id) }] : [AREAS];
  const retired = i.status === "retired";
  const videos = ix.videosOf(i.id);
  const prompts = i.prompts.length ? `<section class="block" aria-labelledby="prompts-h">
      <h3 id="prompts-h">Write about it</h3>
      <ul role="list" class="prompts">${i.prompts.map((p) => `<li><span>${esc(p.text)}</span>${mine && p.id ? `<button class="link-btn note-on" type="button" data-act="note" data-type="idea" data-id="${esc(i.id)}" data-prompt="${esc(p.id)}">Write<span class="visually-hidden"> about: ${esc(shorten(p.text, 60))}</span></button>` : ""}</li>`).join("")}</ul>
    </section>` : "";
  const threads = ix.threadsOf(i.id), core = ix.coreOf(i.id);
  const partOf = threads.length || core.length ? `<section class="block" aria-labelledby="partof-h">
      <h3 id="partof-h">Part of</h3>
      <ul role="list" class="part-of">
        ${core.map((b) => `<li class="card"><p class="eyebrow">Core belief</p><p class="claim">${esc(b.belief)}</p><p class="row-meta">across ${plural(b.ideaIds.length, "idea")}</p></li>`).join("")}
        ${threads.map((th) => `<li class="card"><p class="eyebrow">Thread</p>${th.title ? `<p class="thread-title">${esc(th.title)}</p>` : ""}<p class="claim">${esc(th.question)}</p><p class="row-meta">across ${plural(th.ideaIds.length, "idea")}</p></li>`).join("")}
      </ul>
    </section>` : "";
  return `
    <p class="eyebrow">Idea${retired ? ` <span class="badge">retired</span>` : ""}</p>
    ${heading(i.claim, "claim")}
    ${crumbs([...trail, { label: shorten(i.claim) }])}
    ${retired ? `<p class="hint">This idea is no longer in the library's lists. It stays here so anything that points to it still opens.</p>` : ""}
    ${i.detail ? `<p class="detail">${esc(i.detail)}</p>` : ""}
    <p class="row-meta">from ${plural(videos.length, "video")}</p>
    ${marksBar("idea", i.id, mine, shorten(i.claim))}
    ${collectLine(mine, "idea", i.id, i.claim)}
    ${claudeTake(ix, i.id, mine, shorten(i.claim))}
    ${versesSection(ix, mine, "idea", i.id, shorten(i.claim))}
    ${musicSection(ix, mine, "idea", i.id, shorten(i.claim))}

    <div class="source">
      ${videos.length ? `<section class="block" aria-labelledby="videos-h">
        <h3 id="videos-h">From the videos</h3>
        <ul role="list" class="videos">${videos.map((v) => videoCard(v, mine)).join("")}</ul>
      </section>` : ""}
      ${linksSection(ix, i.id)}
      ${prompts}
      ${partOf}
    </div>

    ${yourNotes("idea", i.id, ix, mine, { always: true })}`;
}

const DISCUSSIONS = { label: "Discussions", href: hrefFor("discussions") };

export function discussionsPage(ix) {
  const items = ix.discussions.map((d) => `<li><a class="row claude-row" href="${hrefFor("discussion", d.id)}">
      <span class="row-title">${esc(d.title)}</span>
      <span class="row-meta">between ${plural(d.sides.length, "idea")}</span>
    </a></li>`).join("");
  return `
    <p class="eyebrow">${claudeLabel("discussions")}</p>
    ${heading("Discussions")}
    ${crumbs([AREAS, { label: "Discussions" }])}
    <p class="sub">Places where ideas from your videos pull against each other, as Claude sees them. Open one to see both sides and reply.</p>
    ${items ? `<ul role="list" class="rows">${items}</ul>` : `<p class="card empty">No discussions in this library yet.</p>`}`;
}

export function discussionPage(ix, id, mine) {
  const d = ix.discussion(id);
  if (!d) return notFound("That discussion is not in the library.");
  const sides = d.sides.map((s, n) => {
    const i = ix.idea(s);
    return `<li><a class="row" href="${hrefFor("idea", i.id)}">
      <span class="row-meta">Side ${n + 1}</span>
      <span class="row-title claim">${esc(i.claim)}</span>
      <span class="row-meta">from ${plural(ix.ideaCount(i.id), "video")}${i.status === "retired" ? " · retired" : ""}</span>
    </a></li>`;
  }).join("");
  return `
    <p class="eyebrow">${claudeLabel("discussion")}</p>
    ${heading(d.title, "claude-heading")}
    ${crumbs([AREAS, DISCUSSIONS, { label: shorten(d.title) }])}
    <div class="source">
      <h3 id="sides-h">${d.sides.length === 2 ? "The two sides" : "The sides"}, from the videos</h3>
      <ul role="list" class="rows" aria-labelledby="sides-h">${sides}</ul>
    </div>
    <details class="claude-take" data-keep-open="disc-${esc(d.id)}">
      <summary>${claudeLabel()}<span class="claude-title">Claude's take</span></summary>
      <div class="claude-body">
        <p class="take">${esc(d.take)}</p>
        ${d.question ? `<h3>Claude asks</h3><p class="claude-q">${esc(d.question)}</p>` : ""}
        ${replyBtn(mine, "discussion", d.id, d.title)}
      </div>
    </details>
    ${yourNotes("discussion", d.id, ix, mine, { always: true })}`;
}

export function notFound(message) {
  return `
    ${heading("Not found")}
    ${crumbs([AREAS, { label: "Not found" }])}
    <p class="sub">${esc(message)} The library may have changed since this link was made.</p>
    <p><a class="btn ghost" href="${hrefFor()}">Back to Areas</a></p>`;
}

// A crumb for a long claim: the first words, cut at a word.
export function shorten(text, max = 40) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return `${cut.slice(0, cut.lastIndexOf(" ") > 20 ? cut.lastIndexOf(" ") : max).trimEnd()}…`;
}

// The screen for a route, given a built index. mapState (optional, from
// app.js): { view: "map" | "list", show, folder }. With it the areas, area and
// theme levels get the Map | List toggle, and the map in place of the list
// when view is "map". Without it they are the plain list.
export function renderExplore(route, ix, sourceLine, mine, mapState = null, query = "") {
  const opts = (level, id, name) => {
    if (!mapState) return {};
    const view = mapState.view === "list" ? "list" : "map";
    const prioFirst = !!mapState.priorityFirst;
    return { bar: mapBar(view, mine?.mark ? prioFirst : null), map: view === "map" ? mapSection(level, id, ix, mine, mapState, name) : null, prioFirst };
  };
  if (route.level === "area") { const a = ix.area(route.id); return areaPage(ix, route.id, mine, a ? opts("area", a.id, a.name) : {}); }
  if (route.level === "theme") { const t = ix.theme(route.id); return themePage(ix, route.id, mine, t ? opts("theme", t.id, t.name) : {}); }
  if (route.level === "idea") return ideaPage(ix, route.id, mine);
  if (route.level === "discussions") return discussionsPage(ix);
  if (route.level === "discussion") return discussionPage(ix, route.id, mine);
  return areasPage(ix, sourceLine, { ...opts("areas", null, "areas"), mine, query });
}

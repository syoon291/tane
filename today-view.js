// The Today tab as HTML (wave 3; the rotation is in today.js): the day's idea
// (its claim, a quote and the video it is from, or Claude's take when the
// idea has no quote), the day's question with "Write about it", "Another",
// what the owner wrote before when it is a "go deeper" day, and the last few
// days. Source content keeps the regular card style; the owner's words wear
// --mine and Claude's --claude, as everywhere. No DOM, so it renders under `node --test`.
import { esc } from "./ui.js";
import { hrefFor } from "./router.js";
import { plural } from "./library.js";
import { noteCard } from "./mine-view.js";
import { dayContent, dayNumber, dayOf, answeredOn, writingOf } from "./today.js";
import { rowMarks } from "./progress-view.js";
import { dueCards } from "./memorize.js";
import { todayAmbiance } from "./music-view.js";

// "3 verses to review today", a link to the review, when any are due.
function versesDue(mine) {
  if (!mine?.versesOn) return "";
  const n = dueCards(mine?.cards ?? []).length;
  return n ? `<p class="verses-due"><a class="row" href="#verses/review"><span class="row-title">${n === 1 ? "1 verse" : `${n} verses`} to review today</span><span class="row-meta">Memorize · a few minutes</span></a></p>` : "";
}

const heading = (text) => `<h2 class="page-title" tabindex="-1" data-focus>${esc(text)}</h2>`;

// "Sunday, 30 November" for a day key (read as a calendar day, no time zone shift).
export function longDay(key) {
  const [y, m, d] = String(key).split("-").map(Number);
  const date = new Date(y, (m || 1) - 1, d || 1);
  return date.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
}

const ago = (days) => (days >= 14 ? `${Math.round(days / 7)} weeks ago` : plural(days, "day") + " ago");

// Why this idea today, in words (never color alone).
export function reasonLine(reason, c, mine, key) {
  if (reason === "priority") return { cls: "prio", text: "Priority 1", more: "from what you marked to read first" };
  if (reason === "deeper") {
    const w = writingOf(mine, c.idea.id);
    const days = w.latest ? dayNumber(key) - dayNumber(dayOf(w.latest)) : 0;
    return { cls: "deeper", text: "Go deeper", more: days > 0 ? `you wrote about this ${ago(days)}` : "you wrote about this before" };
  }
  if (reason === "fresh") return { cls: "fresh", text: "Not touched yet", more: c.area ? `from ${c.area.name}` : "" };
  return { cls: "any", text: "From your library", more: "" };
}

// The video a take or an idea without quotes comes from.
const fromLine = (v, open) => (v ? `<p class="today-from">${v.title ? esc(v.title) : "A saved video"}${v.creator ? ` · <span class="creator">${esc(v.creator)}</span>` : ""}${open ? ` ${open}` : ""}</p>` : "");

function quoteBlock(c) {
  const v = c.video;
  const open = v?.url ? `<a class="today-open" href="${esc(v.url)}" target="_blank" rel="noopener noreferrer">Open in TikTok<span class="visually-hidden"> (opens a new tab)</span></a>` : "";
  if (c.quote) {
    const by = v ? esc(v.creator || v.title || "a saved video") : "";
    return `<figure class="today-quote">
      <blockquote class="quote">${esc(c.quote.text)}</blockquote>
      <figcaption>${by ? `<span class="creator">${by}</span>` : ""}${v?.title && v.creator ? ` · ${esc(v.title)}` : ""}${open ? ` ${open}` : ""}</figcaption>
    </figure>`;
  }
  if (c.take) {
    return `<div class="today-take">
      <p class="claude-label"><span class="claude-mark" aria-hidden="true"></span>Claude · perspective</p>
      <p class="take">${esc(c.take.take)}</p>
    </div>${fromLine(v, open)}`;
  }
  return fromLine(v, open);
}

// The last few days before today: what each showed and whether it was written about.
function earlierDays(ix, mine, days, key, max = 6) {
  const rows = (days || [])
    .filter((d) => d && typeof d.id === "string" && d.id < key && ix.idea(d.ideaId))
    .sort((a, b) => b.id.localeCompare(a.id))
    .slice(0, max)
    .map((d) => {
      const i = ix.idea(d.ideaId);
      const wrote = answeredOn(mine, i.id, d.id).length > 0;
      return `<li><a class="row" href="${hrefFor("idea", i.id)}">
        <span class="row-title claim">${esc(i.claim)}</span>
        <span class="row-meta">${esc(longDay(d.id))}${wrote ? ` · <span class="today-wrote">You wrote about it</span>` : ""}</span>
      </a></li>`;
    }).join("");
  return rows ? `<section class="block" aria-labelledby="earlier-h"><h3 id="earlier-h">Earlier days</h3><ul role="list" class="rows" aria-labelledby="earlier-h">${rows}</ul></section>` : "";
}

// day: today's record ({ ideaId, reason, shown }) or null; days: every day record;
// key: today's day key; mine: the owner's content (app.js mineApi).
export function todayPage(ix, mine, day, days, key) {
  const top = `<div class="day-heading">${heading("Today")}<p class="eyebrow">${esc(longDay(key))}</p></div>`;
  const c = day ? dayContent(ix, day.ideaId, key) : null;
  if (!c) {
    return `${top}
      <p class="card empty">Nothing to show today: the library has no ideas yet. <a href="#explore">Explore</a></p>`;
  }
  const i = c.idea;
  const r = reasonLine(day.reason, c, mine, key);
  const where = [c.area?.name, c.theme?.name].filter(Boolean).join(" › ");
  const answers = answeredOn(mine, i.id, key);
  const here = { type: "idea", id: i.id };
  // A "go deeper" day shows the latest of what the owner wrote before today.
  const before = day.reason === "deeper"
    ? (mine?.about?.("idea", i.id)?.notes ?? []).filter((n) => { const d = dayOf(n.createdAt); return d && d < key; }).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0]
    : null;
  const q = c.question;
  const write = mine ? `<button class="btn mine-btn" type="button" data-act="note" data-type="idea" data-id="${esc(i.id)}"${q?.promptId ? ` data-prompt="${esc(q.promptId)}"` : ""}>${answers.length ? "Write more" : "Write about it"}</button>` : "";
  return `${top}
    <article class="card today-card" aria-labelledby="today-claim">
      <p class="today-reason reason-${r.cls}"><span class="today-chip">${esc(r.text)}</span>${r.more ? ` <span class="today-more">${esc(r.more)}</span>` : ""}</p>
      ${where ? `<p class="row-meta">${esc(where)}</p>` : ""}
      <h3 class="claim today-claim" id="today-claim"><a href="${hrefFor("idea", i.id)}">${esc(i.claim)}</a>${rowMarks(mine, "idea", i.id)}</h3>
      ${quoteBlock(c)}
      <div class="reading-footer">
        <span class="row-meta">${plural(c.videoCount, "video")}</span>
        <a class="today-open" href="${hrefFor("idea", i.id)}">Open the idea <span aria-hidden="true">→</span></a>
      </div>
      ${todayAmbiance(ix, mine, i.id)}
    </article>
    ${before ? `<section class="block mine-section today-before" aria-labelledby="before-h">
      <h3 id="before-h">What you wrote before</h3>
      <ul role="list" class="mine-list">${noteCard(before, ix, mine, here)}</ul>
    </section>` : ""}
    <section class="block today-ask" aria-labelledby="ask-h">
      <h3 id="ask-h">${day.reason === "deeper" ? "Go deeper" : "Today's question"}</h3>
      ${q ? `<p class="today-question">${esc(q.text)}</p>` : `<p class="today-question">What does this idea mean for you today?</p>`}
      ${answers.length ? `<p class="today-done"><span aria-hidden="true">✓ </span>You wrote about this today</p><ul role="list" class="mine-list">${answers.map((n) => noteCard(n, ix, mine, here)).join("")}</ul>` : ""}
      <div class="btn-row">
        ${write}
        <button class="btn ghost" type="button" data-act="today-another">Another idea</button>
      </div>
    </section>
    ${versesDue(mine)}
    ${earlierDays(ix, mine, days, key)}`;
}

// The owner's progress as HTML (wave 2; the logic is in progress.js): the
// Covered button and the Priority control on area, theme and idea pages, the
// small marks on rows (P1-P3, Covered, Visited), the Continue card with
// Recent and Most visited at the top of Areas, and My queue in Mine. Marks are
// the owner's own, so they wear --mine; "visited" is the app's, so it is muted.
// Never color alone: every mark is a word. No DOM, so it renders under `node --test`.
import { esc } from "./ui.js";
import { plural } from "./library.js";
import { PRIORITIES, markId, resolveItem, recentOf, mostVisited, queueGroups } from "./progress.js";
import { JUMP_OPEN, QUEUE_FOLD } from "./collapse.js";

const markOf = (mine, kind, id) => mine?.mark?.(kind, id) ?? null;
const visitOf = (mine, kind, id) => mine?.visit?.(kind, id) ?? null;
export const priorityOf = (mine, kind, id) => markOf(mine, kind, id)?.priority || 0;

// The Covered toggle and the Priority segmented control (None, 1, 2, 3).
// name: the item's name, for screen readers. "" without the owner's content.
export function marksBar(kind, id, mine, name) {
  if (!mine?.mark) return "";
  const m = markOf(mine, kind, id);
  const p = m?.priority || 0;
  const covered = !!m?.covered;
  const seg = [0, ...PRIORITIES].map((v) => `<button class="seg-btn" type="button" id="prio-${v}" data-act="mark-priority" data-kind="${kind}" data-id="${esc(id)}" data-value="${v}" aria-pressed="${p === v}">${v ? `<span class="visually-hidden">Priority </span>${v}` : "None"}</button>`).join("");
  return `<div class="marks-bar">
    <button class="mark-btn" type="button" id="covered-btn" data-act="mark-covered" data-kind="${kind}" data-id="${esc(id)}" aria-pressed="${covered}">${covered ? `Covered <span aria-hidden="true">✓</span>` : "Mark covered"}<span class="visually-hidden">: ${esc(name)}</span></button>
    <div class="prio-pick"><span class="prio-label" aria-hidden="true">Priority</span><div class="seg prio-seg" role="group" aria-label="Priority of ${esc(name)}">${seg}</div></div>
  </div>`;
}

// The marks after a row's title: P1-P3, Covered, and (ideas) Visited.
export function rowMarks(mine, kind, id) {
  const m = markOf(mine, kind, id);
  const out = [];
  if (m?.priority) out.push(`<span class="prio-badge"><span class="visually-hidden">Priority </span>P${m.priority}</span>`);
  if (m?.covered) out.push(`<span class="covered-badge"><span aria-hidden="true">✓ </span>Covered</span>`);
  if (kind === "idea" && visitOf(mine, kind, id)) out.push(`<span class="visited-badge">Visited</span>`);
  return out.length ? `<span class="row-marks">${out.join("")}</span>` : "";
}

// Words for a map node's aria-label: "priority 1, covered, visited".
export function marksLabel(mine, kind, id) {
  const m = markOf(mine, kind, id);
  return [m?.priority ? `priority ${m.priority}` : "", m?.covered ? "covered" : "", kind === "idea" && visitOf(mine, kind, id) ? "visited" : ""].filter(Boolean).join(", ");
}

const KIND_WORD = { area: "Area", theme: "Theme", idea: "Idea", discussion: "Discussion", myIdea: "Your idea" };

function jumpRow(item, meta) {
  return `<li><a class="row" href="${esc(item.href)}" data-resume>
      <span class="row-title${item.kind === "idea" ? " claim" : ""}">${esc(item.title)}</span>
      <span class="row-meta">${esc(KIND_WORD[item.kind])} · ${esc(item.context)}${item.retired ? " · retired" : ""}${meta ? ` · ${esc(meta)}` : ""}</span>
    </a></li>`;
}

// Continue (the last item opened), then Recent and Most visited, collapsed
// by default (JUMP_OPEN in the folds means the owner opened them). "" when
// nothing was opened yet.
export function continueSection(ix, mine) {
  if (!mine?.visits?.length) return "";
  const resolve = (kind, id) => resolveItem(ix, mine, kind, id);
  const [last] = recentOf(mine.visits, resolve, { max: 1 });
  if (!last) return "";
  const recent = recentOf(mine.visits, resolve, { max: 5, exclude: [last.visit.id] });
  const most = mostVisited(mine.visits, resolve, { max: 5 });
  const open = !!mine.folds?.has(JUMP_OPEN);
  const more = recent.length || most.length ? `<section class="jump${open ? "" : " folded"}" aria-labelledby="jump-h">
      <h3 id="jump-h"><button class="fold-title" type="button" data-act="unfold" data-id="${JUMP_OPEN}" aria-expanded="${open}" aria-controls="jump-body"><span>Recent and most visited</span><span class="fold-chev" aria-hidden="true"></span></button></h3>
      <div class="fold-body" id="jump-body"${open ? "" : " hidden"}>
        ${recent.length ? `<h4 class="jump-h" id="recent-h">Recent</h4><ul role="list" class="rows compact" aria-labelledby="recent-h">${recent.map((x) => jumpRow(x)).join("")}</ul>` : ""}
        ${most.length ? `<h4 class="jump-h" id="most-h">Most visited</h4><ul role="list" class="rows compact" aria-labelledby="most-h">${most.map((x) => jumpRow(x, `opened ${plural(x.visit.openCount, "time")}`)).join("")}</ul>` : ""}
      </div>
    </section>` : "";
  return `<a class="resume-card" href="${esc(last.href)}" data-resume>
      <span class="resume-label">Continue · ${esc(KIND_WORD[last.kind])}</span>
      <span class="resume-title${last.kind === "idea" ? " claim" : ""}">${esc(last.title)}</span>
      <span class="resume-ctx">${esc(last.context)}${last.retired ? " · retired" : ""}</span>
    </a>
    ${more}`;
}

// My queue (Mine): the prioritized items grouped P1, P2, P3, what is not
// covered first; each row opens the item, and its round button covers it.
export function queueSection(ix, mine) {
  if (!mine?.marks) return "";
  const groups = queueGroups(mine.marks, (kind, id) => resolveItem(ix, mine, kind, id));
  const total = groups.reduce((s, g) => s + g.items.length, 0);
  const shut = !!mine.folds?.has(QUEUE_FOLD);
  const body = groups.length ? groups.map((g) => `<h4 class="queue-h" id="queue-p${g.priority}">Priority ${g.priority}</h4>
      <ul role="list" class="rows queue" aria-labelledby="queue-p${g.priority}">${g.items.map((x) => queueRow(x)).join("")}</ul>`).join("")
    : `<p class="hint queue-empty">Give an area, theme or idea a priority (1, 2 or 3) on its page, and it lands here.</p>`;
  return `<section class="queue-section${shut ? " folded" : ""}" aria-labelledby="queue-h">
      <h3 id="queue-h"><button class="fold-title" type="button" data-act="fold" data-id="${QUEUE_FOLD}" aria-expanded="${!shut}" aria-controls="queue-body"><span>My queue${total ? ` <span class="count">(${total})</span>` : ""}</span><span class="fold-chev" aria-hidden="true"></span></button></h3>
      <div class="fold-body" id="queue-body"${shut ? " hidden" : ""}>${body}</div>
    </section>`;
}

function queueRow({ mark, item, missing }) {
  const covered = !!mark.covered;
  if (missing) {
    return `<li class="queue-row missing"><span class="row"><span class="row-title">No longer in the library</span><span class="row-meta">${esc(KIND_WORD[mark.kind] ?? "Item")} · it may come back with the next export</span></span>
      <button class="queue-check remove" type="button" id="q-${esc(mark.id)}" data-act="mark-priority" data-kind="${esc(mark.kind)}" data-id="${esc(mark.itemId)}" data-value="0">Remove<span class="visually-hidden"> from the queue</span></button></li>`;
  }
  return `<li class="queue-row${covered ? " done" : ""}"><a class="row" href="${esc(item.href)}">
      <span class="row-title${item.kind === "idea" ? " claim" : ""}">${esc(item.title)}</span>
      <span class="row-meta">${esc(KIND_WORD[item.kind])} · ${esc(item.context)}${item.retired ? " · retired" : ""}${covered ? " · covered" : ""}</span>
    </a>
    <button class="queue-check" type="button" id="q-${esc(markId(mark.kind, mark.itemId))}" data-act="mark-covered" data-kind="${esc(mark.kind)}" data-id="${esc(mark.itemId)}" aria-pressed="${covered}"><span aria-hidden="true">✓</span><span class="visually-hidden">Covered: ${esc(item.title)}</span></button></li>`;
}

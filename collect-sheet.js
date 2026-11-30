// The collect sheet (wave 4): which of the owner's collections an item is in
// (a checkbox each, saved as soon as it changes) and "New collection" (made
// with the item already in it). Opened from "+ Add to collection" on an idea
// or own idea, and "+ Collect" on a video, a quote or a note. From Mine's
// "New collection" it opens with no item, and the new collection opens after.
import { $, esc, closeBtn, announce } from "./ui.js";
import { NAME_MAX } from "./collections.js";
import { collectionHref } from "./collections-view.js";

const dialog = () => $("#collect-dialog");
const sheet = () => $("#collect-sheet");
let app;
// item: { type, id, label } or null (only making a new collection).
let item = null;
let busy = false;

export function initCollectSheet(appApi) {
  app = appApi;
  const s = sheet();
  s.addEventListener("click", (e) => {
    const el = e.target.closest("[data-act]");
    if (el?.dataset.act === "close") close();
  });
  s.addEventListener("change", (e) => {
    const box = e.target.closest("input[data-col]");
    if (!box || !item) return;
    // A tap while the last change saves is dropped: put the box back so it
    // never shows a state the store does not have.
    if (busy) { box.checked = !box.checked; return; }
    run(async () => {
      const c = app.mine.api().collection(box.dataset.col);
      await app.mine.setCollected(box.dataset.col, item.type, item.id, box.checked);
      const msg = box.checked ? `Added to ${c?.name ?? "the collection"}.` : `Taken out of ${c?.name ?? "the collection"}.`;
      render(msg);
      $(`#${CSS.escape(box.id)}`)?.focus();
      announce(msg);
    });
  });
  s.addEventListener("submit", (e) => {
    e.preventDefault();
    run(async () => {
      const name = $("#col-name").value;
      const out = await app.mine.createCollection(name, item ? { type: item.type, id: item.id } : null);
      if (out.error) { say(out.error, "bad"); $("#col-name")?.focus(); return; }
      const msg = item ? `Made “${out.record.name}” and added this to it.` : `Made “${out.record.name}”.`;
      announce(msg);
      app.toast(msg);
      if (!item) { close(); location.hash = collectionHref(out.record.id); return; }
      render(msg);
      $(`#col-${CSS.escape(out.record.id)}`)?.focus();
    });
  });
  dialog().addEventListener("click", (e) => { if (e.target === dialog()) close(); });
  // Esc closes the dialog without close(): forget the item either way.
  dialog().addEventListener("close", () => { item = null; });
}

// One change at a time: a second tap while the first saves is dropped.
function run(fn) {
  if (busy) return;
  busy = true;
  // On a failure, redraw from the store first so no checkbox keeps a state that was not saved.
  Promise.resolve().then(fn).catch((err) => { if (dialog().open) render(); say(err?.message || String(err), "bad"); }).finally(() => { busy = false; });
}

// it: { type, id, label } (the item to collect), or null for a new collection only.
export function openCollect(it = null) {
  item = it;
  render();
  if (!dialog().open) dialog().showModal();
  const first = item ? sheet().querySelector("input[data-col]") : null;
  (first ?? $("#col-name"))?.focus();
}

function close() {
  item = null;
  if (dialog().open) dialog().close();
}

function say(text, tone = "") {
  const m = $("#col-msg");
  if (!m) return;
  m.textContent = text;
  m.className = `msg ${tone}`;
}

const short = (s, max = 90) => { const t = String(s ?? "").replace(/\s+/g, " ").trim(); return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t; };

function render(message = "") {
  const mine = app.mine.api();
  const cols = mine.collections;
  const inIt = item ? new Set(mine.collectionsOf(item.type, item.id).map((c) => c.id)) : new Set();
  const boxes = item && cols.length ? `<fieldset class="col-picks">
      <legend>Put it in</legend>
      <ul>${cols.map((c) => `<li><input type="checkbox" id="col-${esc(c.id)}" data-col="${esc(c.id)}"${inIt.has(c.id) ? " checked" : ""}><label for="col-${esc(c.id)}">${esc(c.name)} <span class="row-meta">${mine.membersOf(c.id).length}</span></label></li>`).join("")}</ul>
    </fieldset>` : "";
  sheet().innerHTML = `
    <div class="sheet-head"><h2 id="collect-title">${item ? "Collections" : "New collection"}</h2>${closeBtn}</div>
    ${item ? `<p class="collect-for"><span class="eyebrow">${esc(item.typeLabel || "")}</span>${esc(short(item.label))}</p>` : ""}
    ${mine.demo ? `<p class="hint">Demo: kept in memory only.</p>` : ""}
    ${boxes}
    <form id="col-new-form" class="col-form">
      <label for="col-name">${item && cols.length ? "Or a new collection" : "Name"}</label>
      <input id="col-name" type="text" maxlength="${NAME_MAX}" autocomplete="off" autocapitalize="sentences" placeholder="Morning routine, Money, To try…">
      <button class="btn mine-btn" type="submit">${item ? "Make it and add this" : "Make the collection"}</button>
    </form>
    <p id="col-msg" class="msg" role="status" aria-live="polite"></p>
    ${item ? `<button class="btn ghost" type="button" data-act="close">Done</button>` : ""}`;
  if (message) say(message, "good");
}

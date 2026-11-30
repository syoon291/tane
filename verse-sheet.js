// The verse sheet (wave 5): add a verse of the owner's own to an area, theme
// or idea, from "+ Add a verse" in its Verses section. A reference ("Prov
// 3:5-6" is fine; verses.js normalizes it) and, if they like, the words from
// their Bible (needed to memorize it). The same verse added in two places is
// one verse, tied to both.
import { $, esc, closeBtn, announce } from "./ui.js";
import { refKey, normalizeReference } from "./verses.js";

const dialog = () => $("#verse-dialog");
const sheet = () => $("#verse-sheet");
let app;
// item: { type, id, label }, the page the verse goes on.
let item = null;
let busy = false;

export function initVerseSheet(appApi) {
  app = appApi;
  sheet().addEventListener("click", (e) => {
    if (e.target.closest("[data-act]")?.dataset.act === "close") close();
  });
  sheet().addEventListener("submit", (e) => {
    e.preventDefault();
    if (busy || !item) return;
    busy = true;
    save().catch((err) => say(err?.message || String(err), "bad")).finally(() => { busy = false; });
  });
  // As the reference is typed, say how tane reads it.
  sheet().addEventListener("input", (e) => {
    if (e.target.id !== "verse-ref") return;
    const n = normalizeReference(e.target.value);
    const out = $("#verse-ref-read");
    if (out) out.textContent = n && n !== e.target.value.trim() ? `Reads as ${n}` : "";
  });
  dialog().addEventListener("click", (e) => { if (e.target === dialog()) close(); });
  dialog().addEventListener("close", () => { item = null; });
}

async function save() {
  const ref = $("#verse-ref").value;
  const text = $("#verse-text").value;
  const ix = app.index();
  const key = refKey(ref);
  const suggested = !!ix?.versesOf(item.id).some((x) => refKey(x.verse.reference) === key);
  const out = await app.mine.saveVerse(ref, text, { type: item.type, id: item.id, suggested });
  if (out.error) { say(out.error, "bad"); $("#verse-ref")?.focus(); return; }
  const msg = `Added ${out.record.reference}.`;
  announce(msg);
  app.toast(msg);
  const back = item;
  close();
  // Back to the button that opened the sheet.
  document.querySelector(`[data-act="verse-add"][data-type="${CSS.escape(back.type)}"][data-id="${CSS.escape(back.id)}"]`)?.focus({ preventScroll: true });
}

export function openVerseSheet(it) {
  item = it;
  render();
  if (!dialog().open) dialog().showModal();
  $("#verse-ref")?.focus();
}

function close() {
  item = null;
  if (dialog().open) dialog().close();
}

function say(text, tone = "") {
  const m = $("#verse-msg");
  if (!m) return;
  m.textContent = text;
  m.className = `msg ${tone}`;
}

const short = (s, max = 90) => { const t = String(s ?? "").replace(/\s+/g, " ").trim(); return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t; };

function render() {
  const demo = app.mine.api().demo;
  sheet().innerHTML = `
    <div class="sheet-head"><h2 id="verse-title">Add a verse</h2>${closeBtn}</div>
    <p class="collect-for"><span class="eyebrow">${esc(item.typeLabel || "")}</span>${esc(short(item.label))}</p>
    ${demo ? `<p class="hint">Demo: kept in memory only.</p>` : ""}
    <form id="verse-form" class="col-form">
      <label for="verse-ref">Reference</label>
      <input id="verse-ref" type="text" autocomplete="off" autocapitalize="words" spellcheck="false" placeholder="Proverbs 3:5-6" aria-describedby="verse-ref-read">
      <p id="verse-ref-read" class="hint verse-read" aria-live="polite"></p>
      <label for="verse-text">The words <span class="row-meta">(optional, needed to memorize it)</span></label>
      <textarea id="verse-text" rows="4" autocapitalize="sentences" placeholder="From your Bible (NIV)"></textarea>
      <button class="btn mine-btn" type="submit">Add the verse</button>
    </form>
    <p id="verse-msg" class="msg" role="status" aria-live="polite"></p>
    <p class="hint">Added verses show under Verses too: <a href="#verses" data-act="close">all your verses</a>.</p>`;
}


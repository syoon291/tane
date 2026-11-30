// The music sheet (wave 6): set the ambiance of an area, theme or idea (a
// Spotify link: playlist, album, track or artist) or add one of the owner's
// songs to it (a Spotify link, or "Song — Artist" as plain text), from the
// page's Music section. As a link is typed, a line says how tane reads it
// ("Reads as a Spotify playlist") or why it cannot. Nothing is fetched from
// Spotify here: the link is read offline (music.js parseSpotify).
import { $, esc, closeBtn, announce } from "./ui.js";
import { readsAs, looksLikeLink } from "./music.js";

const dialog = () => $("#music-dialog");
const sheet = () => $("#music-sheet");
let app;
// item: { mode: "ambiance" | "song", type, id, label }.
let item = null;
let busy = false;
const TYPE_LABEL = { area: "Area", theme: "Theme", idea: "Idea" };

export function initMusicSheet(appApi) {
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
  sheet().addEventListener("input", (e) => {
    if (e.target.id === "music-link") readLine();
  });
  dialog().addEventListener("click", (e) => { if (e.target === dialog()) close(); });
  dialog().addEventListener("close", () => { item = null; });
}

// The live line under the link box: what it reads as, or why it cannot.
// For a song, plain text is fine (it gets a Spotify search link instead of Play).
function readLine() {
  const v = $("#music-link")?.value ?? "";
  const out = $("#music-read");
  if (!out) return;
  if (item?.mode === "song" && v.trim() && !looksLikeLink(v)) { out.textContent = "A song by name: it gets a Spotify search link instead of Play."; out.className = "hint verse-read"; return; }
  const r = readsAs(v);
  out.textContent = r.text;
  out.className = `hint verse-read${r.text && !r.ok ? " bad" : ""}`;
}

async function save() {
  const link = $("#music-link").value;
  const out = item.mode === "ambiance"
    ? await app.mine.setAmbiance(item.type, item.id, link, $("#music-name").value)
    : await app.mine.addSong(item.type, item.id, link, $("#music-name").value, $("#music-note").value);
  if (out.error) { say(out.error, "bad"); $("#music-link")?.focus(); return; }
  const msg = item.mode === "ambiance" ? `Ambiance set for ${item.label}.` : out.again ? `${out.record.text} was already yours here; updated.` : `Added ${out.record.text} to your songs.`;
  announce(msg);
  app.toast(item.mode === "ambiance" ? "Ambiance set." : "Song added.");
  const back = item;
  close();
  // Back to the Music section the sheet was opened from.
  const sel = `[data-type="${CSS.escape(back.type)}"][data-id="${CSS.escape(back.id)}"]`;
  (document.querySelector(`[data-act="${back.mode === "ambiance" ? "music-set" : "song-add"}"]${sel}`) ?? document.querySelector(".music-take summary"))?.focus({ preventScroll: true });
}

// it: { mode, type, id, label }.
export function openMusicSheet(it) {
  item = it;
  render();
  if (!dialog().open) dialog().showModal();
  $("#music-link")?.focus();
}

function close() {
  item = null;
  if (dialog().open) dialog().close();
}

function say(text, tone = "") {
  const m = $("#music-msg");
  if (!m) return;
  m.textContent = text;
  m.className = `msg ${tone}`;
}

const short = (s, max = 90) => { const t = String(s ?? "").replace(/\s+/g, " ").trim(); return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t; };

function render() {
  const demo = app.mine.api().demo;
  const amb = item.mode === "ambiance";
  sheet().innerHTML = `
    <div class="sheet-head"><h2 id="music-title">${amb ? "Set an ambiance" : "Add a song"}</h2>${closeBtn}</div>
    <p class="collect-for"><span class="eyebrow">${esc(TYPE_LABEL[item.type] || "")}</span>${esc(short(item.label))}</p>
    ${demo ? `<p class="hint">Demo: kept in memory only.</p>` : ""}
    <form id="music-form" class="col-form">
      <label for="music-link">${amb ? "Spotify link" : "Spotify link or the song's name"}</label>
      <input id="music-link" type="text" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${amb ? "https://open.spotify.com/playlist/…" : "A link, or Song — Artist"}" aria-describedby="music-read">
      <p id="music-read" class="hint verse-read" aria-live="polite"></p>
      <label for="music-name">${amb ? "Name it" : "What you call it"} <span class="row-meta">(optional)</span></label>
      <input id="music-name" type="text" autocomplete="off" maxlength="${amb ? 80 : 200}" placeholder="${amb ? "Rainy indie" : "Song — Artist, for a link"}">
      ${amb ? "" : `<label for="music-note">A word on it <span class="row-meta">(optional)</span></label>
      <input id="music-note" type="text" autocomplete="off" maxlength="280" placeholder="My kind of indie">`}
      <button class="btn mine-btn" type="submit">${amb ? "Set the ambiance" : "Add the song"}</button>
    </form>
    <p id="music-msg" class="msg" role="status" aria-live="polite"></p>
    <p class="hint">${amb ? "In Spotify, tap Share › Copy link on a playlist, album, track or artist and paste it here. Nothing loads from Spotify until you tap Play." : "Your own picks for this. The ones you play most from tane rise to the top."}</p>`;
}

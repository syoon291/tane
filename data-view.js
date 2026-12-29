// The Data sheet (header button): the link to tane-data (paste the token,
// when the library was last loaded, Reload, unlink), the demo library, and
// the JSON backup of the owner's own data, the home screen widget, and the
// Account section (account-view.js, shown only once accounts are set up).
import { $, esc, when, closeBtn, announce, downloadFile } from "./ui.js";
import { REPO, LIBRARY_PATH, APP_PATH, WIDGET_PATH, looksLikeToken } from "./sync.js";
import { buildBackup, backupFileName, parseBackup, countRecords, OWNER_STORES, FILE_STORES } from "./backup.js";
import { dumpWithEra, applyChanges, KEY_PATHS } from "./db.js";
import { mergeStores, diffStores } from "./merge.js";
import { RESOLVERS } from "./progress.js";
import { plural } from "./library.js";
import { accountsOn, accountSection, handleAccountAct, handleAccountSubmit, setAccountHooks, clearAccountNote } from "./account-view.js";

const dialog = () => $("#data-dialog");
const sheet = () => $("#data-sheet");
const busy = new Set();
let app;

// The exact token settings, shown on the welcome card and in the sheet.
export const TOKEN_STEPS = `
  <ol role="list" class="steps">
    <li>On GitHub, open <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener noreferrer">Settings › Developer settings › Fine-grained tokens › Generate new token<span class="visually-hidden"> (opens a new tab)</span></a>.</li>
    <li>Name it <b>tane</b>. Resource owner: <b>syoon291</b>. Expiration: your choice (a year is fine; make a new one when it runs out).</li>
    <li>Repository access: <b>Only select repositories</b>, then pick <b>tane-data</b>.</li>
    <li>Permissions › Repository permissions › <b>Contents: Read and write</b>. (Metadata: read-only is added by itself.) Nothing else.</li>
    <li>Generate the token, copy it (it starts with <code>github_pat_</code>) and paste it here.</li>
  </ol>`;

export function initDataSheet(appApi) {
  app = appApi;
  const s = sheet();
  s.addEventListener("click", (e) => {
    const el = e.target.closest("[data-act]");
    if (!el) return;
    if (el.dataset.act === "close") { dialog().close(); return; }
    // The Account section runs its own one-at-a-time guard and redraws itself.
    if (handleAccountAct(el.dataset.act)) return;
    // The clipboard write must start inside the tap itself.
    if (el.dataset.act === "copy-widget") { if (!busy.has("copy-widget")) { busy.add("copy-widget"); copyWidgetScript().finally(() => busy.delete("copy-widget")); } return; }
    once(el.dataset.act, () => onAct(el.dataset.act));
  });
  s.addEventListener("submit", (e) => {
    e.preventDefault();
    if (handleAccountSubmit(e.target)) return;
    once("link", () => onLink(e.target));
  });
  setAccountHooks({
    demo: () => app.state.demo,
    // Redraw the sheet (when open) and the page; focus stays on the tapped
    // button, or goes to the Account heading when that button is gone.
    rerender: async () => {
      app.render();
      if (!dialog().open) return;
      const a = document.activeElement;
      const inSheet = !!a && sheet().contains(a);
      const act = inSheet ? a.dataset.act : null;
      await renderSheet();
      if (inSheet) ((act && sheet().querySelector(`[data-act="${act}"]:not(:disabled)`)) || $("#account-h"))?.focus();
    },
    // The account sync changed records here: reload them, and send them on to tane-data.
    restored: async () => { await app.mine.refresh(); app.mine.scheduleSync(); },
    era: () => app.mine.era,
    beforeErase: () => app.beforeErase?.(),
    erased: () => app.erased(),
  });
  dialog().addEventListener("click", (e) => { if (e.target === dialog()) dialog().close(); });
  $("#import-file").addEventListener("change", onImportFile);
}

// One tap = one action: a second tap while the first is still running is dropped.
function once(key, run) {
  if (busy.has(key)) return;
  busy.add(key);
  Promise.resolve().then(run).catch((err) => say(err?.message || String(err), "bad")).finally(() => busy.delete(key));
}

// section "account": open at the Account section (the email link's landing,
// the Mine sync line's "Open Account"); keepNote keeps its message.
export async function openDataSheet(focusToken = false, { section = "", keepNote = false } = {}) {
  if (!keepNote) clearAccountNote();
  await renderSheet();
  if (!dialog().open) dialog().showModal();
  if (focusToken) $("#token-input")?.focus();
  if (section === "account") { const h = $("#account-h"); h?.scrollIntoView({ block: "start" }); h?.focus(); }
}

// After the sheet is rebuilt, focus goes back to the button that was tapped,
// or to the sheet's heading when that button is gone (Unlink, a first link).
function refocus(act) {
  const btn = sheet().querySelector(`[data-act="${act}"]`);
  (btn ?? $("#data-title"))?.focus();
}

function say(text, tone = "") {
  const m = $("#data-msg");
  if (!m) return;
  m.textContent = text;
  m.className = `msg ${tone}`;
}

function librarySection(st) {
  if (st.demo) {
    return `<section class="sheet-sec" aria-labelledby="lib-h">
      <h3 id="lib-h">Library</h3>
      <p>You are looking at the <b>demo library</b>: made-up ideas for trying the app. Your own library is not touched.</p>
      <a class="btn" href="./#explore">Leave the demo</a>
    </section>`;
  }
  if (!st.linked) {
    return `<section class="sheet-sec" aria-labelledby="lib-h">
      <h3 id="lib-h">Link tane-data</h3>
      <p class="hint">Your library comes from your private GitHub repo ${esc(REPO)} (file ${esc(LIBRARY_PATH)}). Make a token that can reach only that repo:</p>
      ${TOKEN_STEPS}
      <form class="token-form">
        <label for="token-input">Token</label>
        <input id="token-input" name="token" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="github_pat_…" required>
        <button class="btn" type="submit">Link</button>
      </form>
      <p class="hint">The token stays on this device. It is never part of a backup.</p>
    </section>`;
  }
  const rec = st.record;
  const facts = rec ? `<dl class="facts">
      <div><dt>Last loaded</dt><dd>${esc(when(rec.loadedAt))}</dd></div>
      ${rec.data.generatedAt ? `<div><dt>Exported</dt><dd>${esc(when(rec.data.generatedAt))}</dd></div>` : ""}
      <div><dt>Ideas</dt><dd>${st.index ? esc(plural(st.index.totals.ideas, "idea")) : ""}</dd></div>
    </dl>` : `<p>No library loaded yet.</p>`;
  return `<section class="sheet-sec" aria-labelledby="lib-h">
    <h3 id="lib-h">Library</h3>
    <p class="hint">Linked to ${esc(REPO)}. The library reloads by itself once a day when the phone is online, and works offline from the last copy.</p>
    ${facts}
    ${st.lastError ? `<p class="msg bad">${esc(st.lastError)}</p>` : ""}
    <button class="btn" type="button" data-act="reload">Reload</button>
    <button class="link-btn" type="button" data-act="unlink">Unlink this device</button>
  </section>`;
}

// The Bible verses switch, at the top: off hides every verse feature, nothing is deleted.
function switchSection(st) {
  const on = !!st.versesOn;
  return `<section class="sheet-sec switch-sec">
    <div class="switch-row">
      <span class="switch-text"><span class="switch-label" id="verses-switch-label">Bible verses (NIV)</span><span class="hint" id="verses-switch-hint">${on ? "Verses show on themes and ideas, in the Verses tab and on Today." : "Hidden. Turn on to see verses on themes and ideas, the Verses tab and memorizing. Nothing is deleted while off."}</span></span>
      <button class="switch" type="button" role="switch" id="verses-switch" data-act="verses-switch" aria-checked="${on}" aria-labelledby="verses-switch-label" aria-describedby="verses-switch-hint"><span class="switch-knob" aria-hidden="true"></span></button>
    </div>
  </section>`;
}

// The verses' copyright notice (from the library) and where their words come from.
function versesSection(st) {
  const ix = st.index;
  if (!ix?.verses?.length) return "";
  return `<section class="sheet-sec" aria-labelledby="verses-h">
    <h3 id="verses-h">Verses</h3>
    <p class="hint">${esc(plural(ix.verses.length, "verse"))} suggested for your themes and ideas. Their words were suggested along with them and are not checked against a Bible: tap NIV beside a verse to read it on Bible Gateway, and use your own words on a verse's page.</p>
    ${ix.versesNotice ? `<p class="verse-notice">${esc(ix.versesNotice)}</p>` : ""}
  </section>`;
}

// Notes sync: what the owner writes goes to tane-data app/latest.json.
function notesSection(st) {
  if (st.demo || !st.linked) return "";
  const s = app.mine.status;
  return `<section class="sheet-sec" aria-labelledby="notes-sync-h">
    <h3 id="notes-sync-h">Your notes</h3>
    <p class="hint">What you write syncs to ${esc(REPO)} (file ${esc(APP_PATH)}) a few seconds after each change and when you open the app. Notes from another phone are merged in: the newer edit of a note wins, and deletes carry over.</p>
    <dl class="facts"><div><dt>Last synced</dt><dd>${s.syncedAt ? esc(when(s.syncedAt)) : "not yet"}</dd></div></dl>
    ${s.error ? `<p class="msg bad">${esc(s.error)}</p>` : ""}
    <button class="btn" type="button" data-act="sync-notes">Sync now</button>
  </section>`;
}

// The home screen widget: a Scriptable script reading widget/today.json.
function widgetSection(st) {
  if (st.demo || !st.linked) return "";
  const s = app.mine.status;
  return `<section class="sheet-sec" aria-labelledby="widget-h">
    <h3 id="widget-h">Home screen widget</h3>
    <p class="hint">Today's quote on your home screen or Lock Screen, through the free Scriptable app. tane keeps the next few days in ${esc(REPO)} (file ${esc(WIDGET_PATH)}) each time it syncs, so the widget shows the same quote as Today, even before you open tane that day.</p>
    <dl class="facts"><div><dt>Quotes sent</dt><dd>${s.widgetSentAt ? esc(when(s.widgetSentAt)) : "not yet (after the next sync)"}</dd></div></dl>
    ${s.widgetError ? `<p class="msg bad">${esc(s.widgetError)}</p>` : ""}
    <button class="btn" type="button" data-act="copy-widget">Copy the widget script</button>
    <a class="script-link" href="scriptable/tane-quote.js" target="_blank" rel="noopener">Show the script<span class="visually-hidden"> (opens a new tab)</span></a>
    <details class="widget-steps">
      <summary>How to set it up</summary>
      <ol role="list" class="steps">
        <li>Install <b>Scriptable</b> from the App Store (free).</li>
        <li>Make a token just for the widget, in <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener noreferrer">GitHub's fine-grained tokens<span class="visually-hidden"> (opens a new tab)</span></a>: name <b>tane widget</b>, resource owner <b>syoon291</b>, Only select repositories › <b>tane-data</b>, Repository permissions › <b>Contents: Read-only</b>. It can only read.</li>
        <li>Tap <b>Copy the widget script</b>. In Scriptable tap +, paste, and name the script <b>tane quote</b>.</li>
        <li>Run it once (the play button) and paste the token. It stays in Scriptable's Keychain on this phone.</li>
        <li>Long-press the home screen › Edit › Add Widget › Scriptable, pick a size, then tap the widget and choose Script: <b>tane quote</b>. On the Lock Screen, use the rectangular size.</li>
      </ol>
      <p class="hint">Tapping the widget opens Today. If you do not open tane for a week, the widget keeps the last quote and says "open to refresh".</p>
    </details>
  </section>`;
}

// Copy the script, inside the tap: Safari needs the clipboard write to start
// right away, so the file is handed over as a promise when it can be.
function copyWidgetScript() {
  const file = () => fetch("scriptable/tane-quote.js").then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.text(); });
  const done = () => say("Widget script copied. Paste it into a new script in Scriptable.", "good");
  const failed = (err) => say(`The script could not be copied (${err?.message || err}). Tap "Show the script" and copy it from there.`, "bad");
  try {
    if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
      const blob = file().then((t) => new Blob([t], { type: "text/plain" }));
      return navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })]).then(done, failed);
    }
    return file().then((t) => navigator.clipboard.writeText(t)).then(done, failed);
  } catch (err) { failed(err); return Promise.resolve(); }
}

async function renderSheet() {
  const st = app.state;
  let count = "count unavailable";
  try {
    const { stores, era } = await dumpWithEra(OWNER_STORES);
    if (era === app.mine.era) {
      const total = Object.values(countRecords(stores)).reduce((a, b) => a + b, 0);
      count = total ? plural(total, "record") : "nothing yet";
    }
  } catch { /* keep the other Data controls available */ }
  sheet().innerHTML = `
    <div class="sheet-head"><h2 id="data-title" tabindex="-1">Data</h2>${closeBtn}</div>
    <p id="data-msg" class="msg" role="status" aria-live="polite"></p>
    ${switchSection(st)}
    ${librarySection(st)}
    ${st.versesOn ? versesSection(st) : ""}
    ${st.demo ? "" : await accountSection()}
    ${notesSection(st)}
    ${widgetSection(st)}
    <section class="sheet-sec" aria-labelledby="backup-h">
      <h3 id="backup-h">Backup</h3>
      <p class="hint">${accountsOn() && !st.demo ? "This is also the export of what your account holds. " : ""}A JSON file of what you write in tane (${esc(count)}). The library is not in it (it reloads from tane-data), and neither is the token.${st.demo ? " Demo notes are never in it." : ""}</p>
      <button class="btn ghost" type="button" data-act="export">Export backup</button>
      ${st.demo ? "" : `<button class="btn ghost" type="button" data-act="import">Import backup</button>`}
    </section>`;
}

async function onLink(form) {
  const token = String(new FormData(form).get("token") || "").trim();
  if (!looksLikeToken(token)) { say("That does not look like a fine-grained GitHub token (github_pat_…). Classic ghp_ tokens are not accepted.", "bad"); return; }
  say("Checking the token…");
  const out = await app.link(token);
  await renderSheet();
  say(out.message, out.ok ? "good" : "bad");
  if (!out.ok) $("#token-input")?.focus();
  else refocus("reload");
}

async function onAct(act) {
  if (act === "reload") {
    say("Loading the library…");
    const out = await app.reload();
    await renderSheet();
    refocus("reload");
    say(out.message, out.ok ? "good" : "bad");
  } else if (act === "unlink") {
    if (!confirm("Unlink this device from tane-data? The token is removed from this phone. The last loaded library stays until you link again.")) return;
    await app.unlink();
    await renderSheet();
    refocus("unlink");
    say("Unlinked. The token is gone from this device.", "good");
  } else if (act === "sync-notes") {
    say("Syncing your notes…");
    const out = await app.mine.sync();
    await renderSheet();
    refocus("sync-notes");
    say(out.message, out.ok ? "good" : "bad");
  } else if (act === "export") {
    const { stores, era } = await dumpWithEra(FILE_STORES);
    if (era !== app.mine.era) { say("This device changed. Reload before exporting.", "bad"); return; }
    const file = buildBackup(stores);
    downloadFile(backupFileName(), JSON.stringify(file, null, 2), "application/json");
    say("Backup saved.", "good");
  } else if (act === "verses-switch") {
    app.setVersesOn(!app.state.versesOn);
    await renderSheet();
    $("#verses-switch")?.focus();
    say(app.state.versesOn ? "Bible verses on." : "Bible verses off. Nothing is deleted.", "good");
  } else if (act === "import") {
    $("#import-file").click();
  }
}

async function onImportFile(e) {
  const file = e.target.files?.[0];
  e.target.value = "";
  if (!file) return;
  const expected = app.mine.era;
  let text;
  try { text = await file.text(); }
  catch (err) { say(`That file could not be read: ${err?.message || err}`, "bad"); return; }
  const r = parseBackup(text);
  if (!r.ok) { say(r.error, "bad"); return; }
  const c = countRecords(r.backup.stores);
  const summary = OWNER_STORES.filter((k) => k in r.backup.stores).map((k) => `${k}: ${c[k]}`).join(", ");
  if (!confirm(`Merge this backup (${summary}) into what you wrote on this device? Nothing is replaced: for the same note the newer edit wins, and deletes stay deleted. The library and the token are not touched.`)) return;
  const stores = Object.fromEntries(FILE_STORES.filter((k) => k in r.backup.stores).map((k) => [k, r.backup.stores[k]]));
  let result;
  try {
    const { stores: local, era } = await dumpWithEra(FILE_STORES);
    if (!expected || era !== expected) throw new Error("Reload before importing this file.");
    const merged = mergeStores(local, stores, KEY_PATHS, RESOLVERS);
    result = await applyChanges(diffStores(local, merged, KEY_PATHS), { expectEra: era, markPending: true });
    if (result.cancelled) throw new Error("This device changed. Reload before importing.");
  } catch (err) { say(`Import failed, nothing changed: ${err?.message || err}`, "bad"); return; }
  try {
    if (result.changed) {
      await app.mine.refresh();
      app.mine.scheduleSync();
    }
    await renderSheet();
  } catch {
    say("The backup was merged. Reload to see your latest data.", "bad");
    return;
  }
  const msg = result.skipped
    ? `Backup merged, but ${result.skipped} record${result.skipped === 1 ? "" : "s"} changed meanwhile and were left as they are. Import the file again to finish.`
    : result.changed ? "Backup imported." : "Backup imported: this device already had everything in it.";
  say(msg, result.skipped ? "bad" : "good");
  announce(msg);
}

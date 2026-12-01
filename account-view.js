// The Account section of the Data sheet: sign in with an emailed code, sync
// the owner's own stores with the account, sign out, delete the account; and
// the once-a-day account sync on open. The session and the account sync state
// live in the device-only database tane-device (db.js getDevice/setDevice),
// never in the stores a backup or the notes sync carries.
//
// The account sync merges exactly like the notes sync to tane-data
// (merge.js mergeStores with progress.js RESOLVERS, then db.js applyChanges),
// over the same stores (backup.js FILE_STORES). The library is never sent.
// Never runs in the demo.
import * as db from "./db.js";
import { diffStores } from "./merge.js";
import { esc, when } from "./ui.js";
import { reloadDue } from "./sync.js";
import { FILE_STORES, countRecords } from "./backup.js";
import { RESOLVERS } from "./progress.js";
import { ACCOUNT_URL, ACCOUNT_KEY } from "./account-config.js";
import { configured, sendCode, verifyCode, refreshSession, sessionFromLink, needsRefresh, signOut, deleteAccount, cloudSync, looksLikeEmail, looksLikeCode } from "./account.js";

const CFG = { url: ACCOUNT_URL, key: ACCOUNT_KEY };
// The owner's stores and the tombstones: what a backup and the notes sync carry.
const KEY_PATHS = Object.fromEntries(FILE_STORES.map((n) => [n, db.KEY_PATHS[n]]));

// Device keys: accountSession ({ accessToken, refreshToken, expiresAt, user:
// { id, email } }), accountOwner (the id of the account this device's data
// was synced with: set means linked, and no other account may sync it),
// accountLastSyncedAt, accountSyncError.
let busy = false;
let note = { msg: "", tone: "" };
let pendingEmail = "";
// For the Mine sync line (read without waiting): the last sync failure, and
// whether this device syncs with the signed-in account.
let lastError = "";
let linked = false;
// demo: () => true while the demo library shows (no account, ever).
let hooks = { demo: () => true, rerender: () => {}, restored: () => {}, erased: () => {} };

export function setAccountHooks(h) { hooks = { ...hooks, ...h }; }

export const accountsOn = () => configured(CFG) && !hooks.demo();

export function clearAccountNote() { note = { msg: "", tone: "" }; }
const say = (msg, tone = "") => { note = { msg, tone }; };
const rerender = async () => { try { await hooks.rerender(); } catch (e) { console.warn("tane: could not redraw after an account change", e); } };

// Read the kept state (at boot, and after each account action), so the Mine
// sync line can show it.
export async function loadAccountStatus() {
  if (!accountsOn()) return;
  try {
    lastError = (await db.getDevice("accountSyncError", "")) || "";
    const session = await db.getDevice("accountSession", null);
    linked = !!session && (await db.getDevice("accountOwner", null)) === session.user.id;
  } catch { lastError = ""; linked = false; }
}
export const accountError = () => (accountsOn() ? lastError : "");
export const accountLinked = () => accountsOn() && linked;

async function setError(msg) {
  lastError = msg;
  if (msg) await db.setDevice("accountSyncError", msg); else await db.delDevice("accountSyncError");
}

// The privacy note, shown before the first sign-in and after.
const PRIVACY = `
  <details class="privacy">
    <summary>What tane keeps about you</summary>
    <ul>
      <li><strong>Your email address</strong>, to sign in. No passwords: you get a code by email.</li>
      <li><strong>What you write yourself</strong>: your notes, your own ideas, covered and priority marks, which pages you opened and when (for "recent" and progress), your collections, the verses you keep, add or set aside with your own words and memorizing progress, and the music you pick (ambiances and songs). Nothing else: no name, phone number, location or contacts. The idea library itself is not sent.</li>
      <li><strong>Sign-in records</strong> the sign-in service keeps for security: when you signed in, your IP address and kind of browser.</li>
      <li><strong>Who can see it:</strong> only you, through the app; the database refuses your entries to anyone else signed in. The owner, who invited you, runs the database, so they could technically look, and they won't.</li>
      <li><strong>Where:</strong> on your phone, in a database run by Supabase in Tokyo, Japan, and in a nightly encrypted backup only the owner can open.</li>
      <li><strong>No ads, analytics or trackers.</strong></li>
      <li><strong>Export</strong> your data any time (Export backup, below). <strong>Delete my account</strong> removes you and everything you wrote, in every app at once; the encrypted backups that still hold it are replaced over 14 days.</li>
    </ul>
  </details>`;

async function state() {
  return {
    session: await db.getDevice("accountSession", null),
    owner: await db.getDevice("accountOwner", null),
    lastSyncedAt: await db.getDevice("accountLastSyncedAt", null),
    lastError: await db.getDevice("accountSyncError", null),
  };
}

const HEAD = `<h3 id="account-h" tabindex="-1">Account</h3>`;

export async function accountSection() {
  if (!accountsOn()) return "";
  let s;
  try { s = await state(); }
  catch (e) { return `<section class="sheet-sec" aria-labelledby="account-h">${HEAD}<p class="msg bad" role="status">${esc(`Accounts are unavailable: ${e.message}`)}</p></section>`; }
  const status = `<p class="msg ${note.tone}" role="status">${esc(busy ? "Working…" : note.msg)}</p>`;
  const off = busy ? " disabled" : "";
  if (!s.session) {
    if (pendingEmail) {
      return `
    <section class="sheet-sec" aria-labelledby="account-h">
      ${HEAD}
      <p class="hint">Type the 6-digit code sent to ${esc(pendingEmail)}. It works once, for an hour.</p>
      <form class="token-form" data-form="account-code">
        <label for="account-code">Code</label>
        <input id="account-code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required>
        <button type="submit" class="btn"${off}>Sign in</button>
      </form>
      <div class="btn-row">
        <button type="button" class="btn ghost" data-act="account-resend"${off}>Send a new code</button>
        <button type="button" class="btn ghost" data-act="account-other"${off}>Use a different email</button>
      </div>
      ${status}
    </section>`;
    }
    return `
    <section class="sheet-sec" aria-labelledby="account-h">
      ${HEAD}
      <p class="hint">Sign in with the email the owner invited, and tane keeps what you write in your account as well as on this phone, so a new phone can get it back. Invite only: no password, no sign-up.</p>
      ${PRIVACY}
      <form class="token-form" data-form="account-email">
        <label for="account-email">Email</label>
        <input id="account-email" type="email" name="email" autocomplete="email" autocapitalize="off" spellcheck="false" required>
        <label class="check-row"><input type="checkbox" name="ok" required> I've read what tane keeps about me</label>
        <button type="submit" class="btn"${off}>Email me a code</button>
      </form>
      ${status}
    </section>`;
  }
  const other = s.owner && s.owner !== s.session.user.id;
  return `
    <section class="sheet-sec" aria-labelledby="account-h">
      ${HEAD}
      <dl class="facts">
        <div><dt>Signed in as</dt><dd>${esc(s.session.user.email || "your account")}</dd></div>
        <div><dt>Last synced</dt><dd>${s.lastSyncedAt ? esc(when(s.lastSyncedAt)) : "not yet"}</dd></div>
      </dl>
      ${other ? `<p class="hint">The data on this phone was synced with a different account, so it is not sent to this one. Erase it here to start this account on this phone (your other account keeps its copy).</p>` : ""}
      ${s.lastError ? `<p class="msg bad">Last automatic sync failed: ${esc(s.lastError)}</p>` : ""}
      ${!other && s.owner ? `<p class="hint">Syncs on its own once a day when you open tane. A sync merges: records from both sides are kept, the newer edit wins, and deletes carry over.</p>` : ""}
      ${!other && !s.owner ? `<p class="hint">Sync now once to send what you wrote on this phone to your account and turn on the daily sync.</p>` : ""}
      <div class="btn-row">
        ${other ? `<button type="button" class="btn" data-act="account-erase"${off}>Erase this phone's data…</button>` : `<button type="button" class="btn" data-act="account-sync"${off}>Sync now</button>`}
        <button type="button" class="btn ghost" data-act="account-signout"${off}>Sign out</button>
      </div>
      <button type="button" class="link-btn" data-act="account-delete"${off}>Delete my account…</button>
      ${PRIVACY}
      ${status}
    </section>`;
}

async function run(job) {
  if (busy) return;
  busy = true;
  say("");
  try { await rerender(); await job(); }
  catch (e) { say(e.message, "bad"); }
  finally { busy = false; await loadAccountStatus(); await rerender(); }
}

// ---------- session ----------

async function refresh(session) {
  let next;
  try { next = await refreshSession(CFG, session); }
  catch (e) {
    // Another tab (or call) may have rotated the refresh token first: its
    // newer session is good, so use it rather than forget it.
    const stored = await db.getDevice("accountSession", null);
    if (stored && stored.refreshToken !== session.refreshToken) return stored;
    // The sign-in is gone for good (revoked, expired, account deleted): forget it.
    if (e.status === 400 || e.status === 401 || e.status === 403) await db.delDevice("accountSession");
    throw e;
  }
  // Keep what another tab did meanwhile: a newer session wins, a sign-out stays.
  const stored = await db.getDevice("accountSession", null);
  if (!stored) throw new Error("You are signed out. Sign in again.");
  if (stored.refreshToken !== session.refreshToken) return stored;
  await db.setDevice("accountSession", next);
  return next;
}

async function withSession(fn) {
  let session = await db.getDevice("accountSession", null);
  if (!session) throw new Error("You are signed out. Sign in again.");
  if (needsRefresh(session)) session = await refresh(session);
  try { return await fn(session); }
  catch (e) {
    if (e.status !== 401) throw e;
    return fn(await refresh(session));
  }
}

async function signedIn(session) {
  await db.setDevice("accountSession", session);
  pendingEmail = "";
  const owner = await db.getDevice("accountOwner", null);
  if (owner && owner !== session.user.id) { say("Signed in. This phone's data belongs to another account, so it was not synced.", "good"); return; }
  await accountSync({ interactive: true, fresh: true });
}

// ---------- actions ----------

// A form in the Data sheet: true when it was the Account section's.
export function handleAccountSubmit(form) {
  const kind = form.dataset.form;
  if (kind === "account-email") {
    const email = form.elements.email.value.trim().toLowerCase();
    run(async () => {
      if (!looksLikeEmail(email)) { say("That does not look like an email address.", "bad"); return; }
      await sendCode(CFG, email);
      pendingEmail = email;
      say("Code sent. Check your email.", "good");
    });
    return true;
  }
  if (kind === "account-code") {
    const code = form.elements.code.value.replace(/\s/g, "");
    run(async () => {
      if (!looksLikeCode(code)) { say("The code is 6 digits.", "bad"); return; }
      await signedIn(await verifyCode(CFG, pendingEmail, code));
    });
    return true;
  }
  return false;
}

// A button in the Data sheet: true when it was the Account section's.
export function handleAccountAct(act) {
  if (act === "account-resend") { run(async () => { await sendCode(CFG, pendingEmail); say("New code sent.", "good"); }); return true; }
  if (act === "account-other") { pendingEmail = ""; say(""); rerender(); return true; }
  if (act === "account-sync") { run(() => accountSync({ interactive: true })); return true; }
  if (act === "account-erase") { run(eraseForThisAccount); return true; }
  if (act === "account-signout") {
    run(async () => {
      if (!confirm("Sign out? What you wrote stays on this phone, and only this account can sync it again.")) return;
      const session = await db.getDevice("accountSession", null);
      const linked = !!session && (await db.getDevice("accountOwner", null)) === session.user.id;
      // Send the latest edits up first, so the account's copy is current
      // before an erase below.
      let synced = false;
      if (linked) {
        try { await accountSync({ interactive: false }); synced = true; }
        catch (e) { console.warn("tane: last sync before sign-out failed", e.message); }
      }
      const current = (await db.getDevice("accountSession", null)) || session;
      // Best effort: the sign-in is forgotten here even if the server cannot be reached.
      if (current) await signOut(CFG, current).catch((e) => console.warn("tane: sign-out did not reach the server", e.message));
      await db.delDevice("accountSession");
      await setError("");
      const keeps = synced ? "your account keeps its copy"
        : linked ? "the last sync failed, so edits since your last sync are only on this phone and would be lost"
        : "this phone's data was never sent to your account, so erasing it loses it";
      // A shared phone: the next person should not be able to read this one's notes.
      if (confirm(`Signed out. Also erase tane's data on this phone (what you wrote, the library and the tane-data link)? Do this if someone else uses this phone: ${keeps}.`)) {
        await eraseLocal();
        say("Signed out, and this phone's data erased.", "good");
      } else {
        say("Signed out.", "good");
      }
    });
    return true;
  }
  if (act === "account-delete") { run(deleteMine); return true; }
  return false;
}

// Everything tane keeps on this phone: the owner's stores and tombstones,
// the cached library, and the tane-data link with its sync state (the token
// reaches the owner's private repo, so it must not stay for the next person).
const DEVICE_KEYS = ["githubToken", "notesSha", "notesSyncedAt", "notesSyncError", "notesPending", "widgetKey", "widgetSentAt", "widgetError", "accountOwner", "accountLastSyncedAt", "accountSyncError"];
async function eraseLocal() {
  await db.replaceAll({ ...Object.fromEntries(FILE_STORES.map((n) => [n, []])), library: [] });
  for (const k of DEVICE_KEYS) await db.delDevice(k);
  lastError = "";
  await hooks.erased();
}

async function eraseForThisAccount() {
  if (!confirm("Erase all tane data on this phone (what was written here, the library and the tane-data link)? It belongs to another account, which keeps its copy as of its last sync; edits here since then are lost. Then this account's data comes down here.")) return;
  await eraseLocal();
  await accountSync({ interactive: true });
}

async function deleteMine() {
  const session = await db.getDevice("accountSession", null);
  if (!session) throw new Error("You are signed out. Sign in again.");
  if (!confirm(`Delete the account ${session.user.email}? This removes you and everything you wrote, in tane and the owner's other apps, from the database. It cannot be undone.`)) return;
  await withSession((s) => deleteAccount(CFG, s));
  // accountOwner stays (the deleted account's id): kept data can then never go
  // up to whoever signs in next, only be erased.
  try {
    for (const k of ["accountSession", "accountLastSyncedAt"]) await db.delDevice(k);
    await setError("");
  } catch (e) {
    console.warn("tane: account deleted, but the local sign-in could not be cleared", e);
  }
  if (confirm("Your account is deleted. Also erase tane's data on this phone (what you wrote, the library and the tane-data link)?")) {
    await eraseLocal();
    say("Account deleted, and this phone's data erased.", "good");
  } else {
    say("Account deleted. This phone keeps its copy, which no other account can sync.", "good");
  }
}

// ---------- sync ----------

// Merge this device's owner stores with the account's rows record by record,
// upload what changed and apply the merge here. A device not linked to any
// account yet asks before sending its data up (fresh: right after signing
// in), and a device linked to another account never syncs.
async function accountSync({ interactive, fresh = false }) {
  await withSession(async (session) => {
    const owner = await db.getDevice("accountOwner", null);
    if (owner && owner !== session.user.id) throw new Error("This phone's data belongs to another account. Erase it in Data > Account to use this one.");
    const now = new Date();
    const local = await db.dump(FILE_STORES);
    if (!owner) {
      if (!interactive) return;
      const n = Object.values(countRecords(local)).reduce((a, b) => a + b, 0);
      if (n > 0 && !confirm(`Send what you wrote on this phone (${n} ${n === 1 ? "record" : "records"}) to the account ${session.user.email}? It is merged with anything already there: records from both are kept, and where both have the same one, the newer edit wins.`)) {
        say(fresh ? "Signed in. Nothing was sent: Sync now when you're ready." : "Sync cancelled. Nothing changed.");
        return;
      }
    }
    const { merged, pushed } = await cloudSync(CFG, session, local, KEY_PATHS, fetch, RESOLVERS);
    // Another tab may have erased this phone or linked it elsewhere meanwhile.
    if ((await db.getDevice("accountOwner", null)) !== owner) throw new Error("This phone's account changed while syncing. Nothing here was changed: sync again.");
    // The account has the merged copy now: link this device before applying it.
    await db.setDevice("accountOwner", session.user.id);
    let applied, skipped;
    try { ({ applied, skipped } = await db.applyChanges(diffStores(local, merged, KEY_PATHS))); }
    catch (e) { throw new Error(`Saved to your account, but this phone could not be updated: ${e.message} Sync again to finish.`); }
    // What came from the account goes on to tane-data with the next notes sync.
    if (applied) { await db.setDevice("notesPending", true); await hooks.restored(); }
    // A record edited while syncing stays as it is here; the next sync sends it.
    if (!skipped) await db.setDevice("accountLastSyncedAt", now.toISOString());
    await setError("");
    const parts = [pushed ? `${pushed} sent` : "", applied ? `${applied} updated from your account` : ""].filter(Boolean);
    say(`${fresh ? "Signed in and synced." : "Synced."}${parts.length ? ` ${parts.join(", ")}.` : ""}${skipped ? " Some records changed while syncing; they go out on the next sync." : ""}`, "good");
  });
}

// On open: a signed-in, linked device syncs once a local day, quietly. A
// failure is kept to show in the Account section and on the Mine sync line,
// never thrown.
export async function accountAutoSync(now = new Date()) {
  if (!accountsOn() || navigator.onLine === false) return;
  try {
    const session = await db.getDevice("accountSession", null);
    const owner = await db.getDevice("accountOwner", null);
    if (!session || owner !== session.user.id || !reloadDue(await db.getDevice("accountLastSyncedAt", null), now)) return;
    if (busy) return;
    busy = true;
    try { await accountSync({ interactive: false }); }
    finally { busy = false; }
  } catch (e) {
    try { await setError(e.message); }
    catch (e2) { lastError = e.message; console.warn("tane: account sync failed and its error could not be saved", e, e2); }
  }
  note = { msg: "", tone: "" };
  await loadAccountStatus();
  await rerender();
}

// The email link's landing: the sign-in service sends the browser back with
// the tokens (or an error) in the URL hash. The caller has already taken them
// out of the address bar. True when the Account section has something to show.
export async function acceptSignInLink(hash) {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  if (!accountsOn()) return false;
  if (params.get("error") || params.get("error_description")) {
    say(`That sign-in link did not work${params.get("error_description") ? `: ${params.get("error_description")}` : ""}. Ask for a code instead.`, "bad");
    return true;
  }
  if (!params.get("access_token")) return false;
  if (busy) return true;
  busy = true;
  try {
    const session = await sessionFromLink(CFG, params);
    // Anyone invited can send a link that signs in to their own account, so ask.
    if (!confirm(`Sign in to tane as ${session.user.email}?`)) { say("Not signed in."); return true; }
    await signedIn(session);
  }
  catch (e) { say(e.message, "bad"); }
  finally { busy = false; await loadAccountStatus(); }
  return true;
}

// Is this URL hash the sign-in service's answer rather than a page of tane?
export const isSignInHash = (hash) => /(^#|&)(access_token|error_description|error)=/.test(hash);

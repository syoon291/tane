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
import { FILE_STORES, validateStores } from "./backup.js";
import { RESOLVERS } from "./progress.js";
import { ACCOUNT_URL, ACCOUNT_KEY } from "./account-config.js";
import { configured, sendCode, verifyCode, refreshSession, sessionFromLink, needsRefresh, signOut, deleteAccount, cloudSync, storesToRows, looksLikeEmail, looksLikeCode } from "./account.js";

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
// Bind a tap to the account shown on the sheet, even if another tab signs
// in while the sheet is open. Never put session tokens in the markup.
let displayed;
// For the Mine sync line (read without waiting): the last sync failure,
// whether this device syncs with the signed-in account, and whether it holds
// another account's un-erased data.
let lastError = "";
let linked = false;
let otherAccount = false;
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
    const { session, owner, lastError: error } = await state();
    linked = !!session && owner === session.user.id;
    otherAccount = !!session && !!owner && owner !== session.user.id;
    lastError = linked ? error || "" : "";
  } catch { lastError = ""; linked = false; otherAccount = false; }
}
export const accountError = () => (accountsOn() && !otherAccount ? lastError : "");
export const accountLinked = () => accountsOn() && linked;
export const accountOther = () => accountsOn() && otherAccount;

const changedAccount = () => new Error("The account on this phone changed. Reopen Account before trying again.");

// One action follows the same owner, sign-in and erase generation. Only its
// own successful device transactions may advance the session or ownership.
async function currentAccount(expected) {
  const [session, owner, era] = await Promise.all([
    db.getDevice("accountSession", null), db.getDevice("accountOwner", null),
    hooks.era ? db.getMeta("syncEra", null) : db.ensureSyncEra(),
  ]);
  if (!era || (hooks.era && hooks.era() !== era) || (expected?.era && expected.era !== era)) {
    throw new Error("This phone's data changed. Reload before syncing or changing accounts.");
  }
  if (expected && (session?.user.id !== expected.session?.user.id ||
      session?.refreshToken !== expected.session?.refreshToken || owner !== expected.owner)) throw changedAccount();
  return { session, owner, era };
}

const guards = ({ session, owner }) => ({
  expectOwner: owner, expectUser: session?.user.id ?? null, expectRefresh: session?.refreshToken,
});

// The privacy note, shown before the first sign-in and after.
const PRIVACY = `
  <details class="privacy">
    <summary>What tane keeps about you</summary>
    <ul>
      <li><strong>Your email address</strong>, to sign in. No passwords: you get a code by email.</li>
      <li><strong>What you write yourself</strong>: your notes, your own ideas, covered and priority marks, which pages you opened and when (for "recent" and progress), your collections, the verses you keep, add or set aside with your own words and memorizing progress, and the music you pick (ambiances and songs). Nothing else: no name, phone number, location or contacts. The idea library itself is not sent.</li>
      <li><strong>Sign-in records</strong> the sign-in service keeps for security: when you signed in, your IP address and kind of browser.</li>
      <li><strong>Who can see it:</strong> only you, through the app; the database refuses your entries to anyone else signed in. The owner, who invited you, runs the database, so they could technically look, and they won't.</li>
      <li><strong>Where:</strong> on your phone, in a database run by Supabase in Tokyo, Japan, and in any encrypted backups. Only the owner can open those backups.</li>
      <li><strong>No ads, analytics or trackers.</strong></li>
      <li><strong>Export</strong> your data any time (Export backup, below). <strong>Delete my account</strong> removes your account and its data from all apps on this service. Copies on your devices can remain. Encrypted backups normally expire after 14 days. Delayed backups can extend that window.</li>
    </ul>
  </details>`;

async function state() {
  const [account, lastSyncedAt, lastError] = await Promise.all([
    currentAccount(), db.getDevice("accountLastSyncedAt", null), db.getDevice("accountSyncError", null),
  ]);
  return { ...account, lastSyncedAt, lastError };
}

const HEAD = `<h3 id="account-h" tabindex="-1">Account</h3>`;

export async function accountSection() {
  if (!accountsOn()) return "";
  let s;
  try { s = await state(); }
  catch (e) { return `<section class="sheet-sec" aria-labelledby="account-h">${HEAD}<p class="msg bad" role="status">${esc(`Accounts are unavailable: ${e.message}`)}</p></section>`; }
  if (!busy) displayed = s;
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
        <div><dt>Last synced</dt><dd>${!other && s.lastSyncedAt ? esc(when(s.lastSyncedAt)) : "not yet"}</dd></div>
      </dl>
      ${other ? `<p class="hint">This phone's data belongs to another account. Export a backup before erasing it. Unsynced changes will be lost.</p>` : ""}
      ${!other && s.lastError ? `<p class="msg bad">Last automatic sync failed: ${esc(s.lastError)}</p>` : ""}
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
  if (busy || !accountsOn()) return;
  const expected = displayed;
  busy = true;
  say("");
  try { await rerender(); await job(await currentAccount(expected)); }
  catch (e) { say(e.message, "bad"); }
  finally { busy = false; await loadAccountStatus(); await rerender(); }
}

// ---------- session ----------

async function refresh(account) {
  await currentAccount(account);
  const { session } = account;
  let next;
  try { next = await refreshSession(CFG, session); }
  catch (e) {
    // Never adopt or forget a newer sign-in, even for the same person.
    if (e.status === 400 || e.status === 401 || e.status === 403) {
      await currentAccount(account);
      if (!await db.updateSyncDevice({}, ["accountSession"], guards(account))) throw changedAccount();
      account.session = null;
    }
    throw e;
  }
  await currentAccount(account);
  if (next.user.id !== session.user.id || !await db.updateSyncDevice({ accountSession: next }, [], guards(account))) throw changedAccount();
  account.session = next;
}

async function withSession(account, fn) {
  if (!account.session) throw new Error("You are signed out. Sign in again.");
  if (needsRefresh(account.session)) await refresh(account);
  await currentAccount(account);
  try { return await fn(account.session); }
  catch (e) {
    if (e.status !== 401) throw e;
    await refresh(account);
    await currentAccount(account);
    return fn(account.session);
  }
}

async function signedIn(account, session) {
  await currentAccount(account);
  if (!await db.updateSyncDevice({ accountSession: session }, [], guards(account))) throw changedAccount();
  account.session = session;
  pendingEmail = "";
  if (account.owner && account.owner !== session.user.id) { say("Signed in. This phone's data belongs to another account, so it was not synced.", "good"); return; }
  await accountSync(account, { interactive: true, fresh: true });
}

// ---------- actions ----------

// A form in the Data sheet: true when it was the Account section's.
export function handleAccountSubmit(form) {
  const kind = form.dataset.form;
  if (kind === "account-email") {
    const email = form.elements.email.value.trim().toLowerCase();
    run(async (account) => {
      if (account.session) throw changedAccount();
      if (!looksLikeEmail(email)) { say("That does not look like an email address.", "bad"); return; }
      await sendCode(CFG, email);
      await currentAccount(account);
      pendingEmail = email;
      say("Code sent. Check your email.", "good");
    });
    return true;
  }
  if (kind === "account-code") {
    const code = form.elements.code.value.replace(/\s/g, "");
    run(async (account) => {
      if (account.session) throw changedAccount();
      if (!looksLikeCode(code)) { say("The code is 6 digits.", "bad"); return; }
      await signedIn(account, await verifyCode(CFG, pendingEmail, code));
    });
    return true;
  }
  return false;
}

// A button in the Data sheet: true when it was the Account section's.
export function handleAccountAct(act) {
  if (act === "account-resend") { run(async () => { await sendCode(CFG, pendingEmail); say("New code sent.", "good"); }); return true; }
  if (act === "account-other") { pendingEmail = ""; say(""); rerender(); return true; }
  if (act === "account-sync") { run(account => accountSync(account, { interactive: true })); return true; }
  if (act === "account-erase") { run(eraseForThisAccount); return true; }
  if (act === "account-signout") {
    run(async (account) => {
      const { session, owner } = account;
      if (!session) throw changedAccount();
      if (!confirm("Sign out? Your data stays on this phone unless you choose to erase it.")) return;
      const linked = owner === session.user.id;
      // Send the latest edits up first, so the account's copy is current
      // before an erase below.
      let saved;
      if (linked) {
        try { saved = await accountSync(account, { interactive: false }); }
        catch (e) { console.warn("tane: last sync before sign-out failed", e.message); }
      }
      await currentAccount(account);
      // Best effort: the sign-in is forgotten here even if the server cannot be reached.
      if (account.session) await signOut(CFG, account.session).catch((e) => console.warn("tane: sign-out did not reach the server", e.message));
      await currentAccount(account);
      if (!await db.updateSyncDevice({}, ["accountSession", "accountSyncError"], guards(account))) throw changedAccount();
      account.session = null;
      lastError = "";
      // A different tab can save during logout, after a successful sync.
      let snapshot;
      try { snapshot = await eraseSnapshot(account); }
      catch { say("Signed out. Could not check for unsynced edits. This phone kept its data. Export a backup before erasing.", "bad"); return; }
      const synced = saved && !diffStores(saved, snapshot, KEY_PATHS).length;
      const warning = synced ? "Your account keeps its copy."
        : (linked ? "The last sync may be incomplete." : owner ? "This data belongs to another account." : "This phone has not synced with your account.") +
          " Any unsynced edits will be lost. Choose Cancel to keep them and export a backup.";
      if (confirm(`Signed out. Also erase tane's data on this phone (what you wrote, the library and the tane-data link)? ${warning}`)) {
        await eraseLocal(account, snapshot);
        say("Signed out, and this phone's data erased.", "good");
      } else {
        if (synced) say("Signed out.", "good");
        else say("Signed out. This phone kept its data. Export a backup before erasing.", "bad");
      }
    });
    return true;
  }
  if (act === "account-delete") { run(deleteMine); return true; }
  return false;
}

// Everything tane keeps on this phone: every IndexedDB store (owner stores,
// tombstones, cached library, meta) and the tane-data link with its sync state
// (the token reaches the owner's private repo, so it must not stay for the next
// person). Uses clear/delete transactions only, so erase stays quota-safe.
const DEVICE_KEYS = ["githubToken", "notesSha", "notesSyncedAt", "notesSyncError", "notesPending", "widgetKey", "widgetSentAt", "widgetError", "accountLastSyncedAt", "accountSyncError"];
async function eraseSnapshot(account) {
  const { stores, era } = await db.dumpWithEra(FILE_STORES);
  if (era !== account.era) throw changedAccount();
  await currentAccount(account);
  return stores;
}
async function eraseLocal(account, snapshot) {
  await currentAccount(account);
  // The device settings and the notes live in separate databases. Unlink first
  // but keep ownership until the clear commits. A failed clear must leave the
  // old records locked to their owner, even after a reload.
  if (!await db.updateSyncDevice({}, DEVICE_KEYS, guards(account))) throw changedAccount();
  hooks.beforeErase?.();
  try {
    await db.replaceAll(Object.fromEntries(Object.keys(db.KEY_PATHS).map((n) => [n, []])), account.era, snapshot);
  } catch (err) {
    throw new Error(`Unlinked from tane-data. This phone's data could not be erased. ${err.message}`);
  }
  lastError = "";
  linked = false;
  otherAccount = false;
  // Once the clear commits, discard the old in-memory data even if the final
  // device transaction fails. The old ownership lock is safe to retry.
  try {
    if (!await db.updateSyncDevice({}, ["accountOwner"], guards(account))) throw changedAccount();
  } finally {
    await hooks.erased();
  }
}

async function eraseForThisAccount(account) {
  const { session, owner } = account;
  if (!session || !owner || owner === session.user.id) throw changedAccount();
  const snapshot = await eraseSnapshot(account);
  if (!confirm("Erase all tane data on this phone (what was written here, the library and the tane-data link)? It belongs to another account. Anything that has not reached that account will be lost. Then this account's data comes down here.")) return;
  await eraseLocal(account, snapshot);
  await accountSync(await currentAccount({ session, owner: null }), { interactive: true });
}

async function deleteMine(account) {
  const { session } = account;
  if (!session) throw new Error("You are signed out. Sign in again.");
  if (!confirm(`Delete the account ${session.user.email}? This removes you and everything you wrote, in tane and the owner's other apps, from the database. It cannot be undone.`)) return;
  await withSession(account, (s) => deleteAccount(CFG, s));
  // accountOwner stays (the deleted account's id): kept data can then never go
  // up to whoever signs in next, only be erased.
  try {
    await currentAccount(account);
    if (!await db.updateSyncDevice({}, ["accountSession", "accountLastSyncedAt", "accountSyncError"], guards(account))) {
      say("Account deleted. The sign-in on this phone changed.", "good"); return;
    }
    account.session = null;
    lastError = "";
    linked = false;
    otherAccount = false;
  } catch (e) {
    console.warn("tane: account deleted, but the local sign-in could not be cleared", e);
    say("Account deleted. Could not clear the sign-in on this phone.", "bad");
    return;
  }
  let snapshot;
  try { snapshot = await eraseSnapshot(account); }
  catch { say("Account deleted. This phone kept its data. Export a backup before erasing.", "bad"); return; }
  if (confirm("Your account is deleted. Also erase tane's data on this phone (what you wrote, the library and the tane-data link)? Choose Cancel to keep it and export a backup.")) {
    await eraseLocal(account, snapshot);
    say("Account deleted, and this phone's data erased.", "good");
  } else {
    say("Account deleted. This phone kept its data.", "good");
  }
}

// ---------- sync ----------

// Merge this device's owner stores with the account's rows record by record,
// upload what changed and apply the merge here. A device not linked to any
// account yet asks before sending its data up (fresh: right after signing
// in), and a device linked to another account never syncs.
async function accountSync(account, { interactive, fresh = false }) {
  let firstSnapshot;
  return withSession(account, async (session) => {
    if (account.owner && account.owner !== session.user.id) throw new Error("This phone's data belongs to another account. Erase it in Data > Account to use this one.");
    const now = new Date();
    // A tab left open before erasure must not sync another person's new data.
    const startEra = account.era;
    const user = session.user.id;
    const assertSameAccount = () => currentAccount(account);
    const { stores: local, era } = firstSnapshot ?? await db.dumpWithEra(FILE_STORES);
    if (!startEra || era !== startEra) throw new Error("This phone's data changed. Reload before syncing.");
    await assertSameAccount();
    if (!account.owner && !firstSnapshot) {
      if (!interactive) return;
      const n = storesToRows(local, KEY_PATHS).size;
      if (n > 0 && !confirm(`Send ${n} ${n === 1 ? "record" : "records"} from this phone to ${session.user.email}? Sync keeps the newer edit and carries over deletions. Only this account can sync this phone's data until you erase it.`)) {
        say(fresh ? "Signed in. Nothing was sent: Sync now when you're ready." : "Sync cancelled. Nothing changed.");
        return;
      }
    }
    // A push can return 401 after reserving ownership. A token refresh
    // must not expand that first upload to include edits made since consent.
    if (!account.owner) firstSnapshot = { stores: local, era };
    const reserveOwner = async () => {
      await assertSameAccount();
      if (account.owner) return;
      // A failed request can still have committed on the server. Reserve the
      // link after consent, before any upload, even if a later batch fails.
      if (!await db.updateSyncDevice({ accountOwner: user }, [], guards(account))) {
        throw changedAccount();
      }
      account.owner = user;
      await assertSameAccount();
    };
    const { merged, pushed, written } = await cloudSync(CFG, session, local, KEY_PATHS, fetch, RESOLVERS, {
      beforeRequest: assertSameAccount, beforePush: reserveOwner, validate: validateStores,
    });
    if (written !== pushed) throw new Error(`Your account saved ${written} of ${pushed} records. Sync again before erasing this phone.`);
    await reserveOwner();
    let applied, skipped, cancelled, changed;
    try {
      ({ applied, skipped, cancelled, changed } = await db.applyChanges(diffStores(local, merged, KEY_PATHS), {
        expectEra: startEra, markPending: true,
      }));
    }
    catch (e) { throw new Error(`Saved to your account, but this phone could not be updated: ${e.message} Sync again to finish.`); }
    if (cancelled || (await db.getMeta("syncEra", null)) !== startEra) throw changedAccount();
    if (changed) await hooks.restored();
    // applyChanges only checks the keys it changed. A new note, an edit to
    // a pushed key or a new deletion can also make the merge incomplete.
    const current = await db.dumpWithEra(FILE_STORES);
    if (current.era !== startEra) throw changedAccount();
    if (skipped || diffStores(merged, current.stores, KEY_PATHS).length) {
      throw new Error("Some records changed while syncing. Sync again to save the latest edits.");
    }
    if (!await db.updateSyncDevice({ accountLastSyncedAt: now.toISOString() },
      ["accountSyncError"], guards(account))) throw changedAccount();
    lastError = "";
    const parts = [written ? `${written} sent` : "", applied ? `${applied} updated from your account` : ""].filter(Boolean);
    say(`${fresh ? "Signed in and synced." : "Synced."}${parts.length ? ` ${parts.join(", ")}.` : ""}`, "good");
    return merged;
  });
}

// On open: a signed-in, linked device syncs once a local day, quietly. A
// failure is kept to show in the Account section and on the Mine sync line,
// never thrown.
export async function accountAutoSync(now = new Date()) {
  if (!accountsOn() || navigator.onLine === false) return;
  let account;
  try {
    account = await currentAccount();
    const { session, owner } = account;
    if (!session || owner !== session.user.id || !reloadDue(await db.getDevice("accountLastSyncedAt", null), now)) return;
    if (busy) return;
    busy = true;
    try { await accountSync(account, { interactive: false }); }
    finally { busy = false; }
  } catch (e) {
    if (account?.session && account.owner === account.session.user.id) {
      try {
        await currentAccount(account);
        await db.updateSyncDevice({ accountSyncError: e.message }, [], guards(account));
      } catch (e2) { console.warn("tane: account sync failed and its error could not be saved", e, e2); }
    }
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
    const account = await currentAccount();
    const session = await sessionFromLink(CFG, params);
    await currentAccount(account);
    // Anyone invited can send a link that signs in to their own account, so ask.
    if (!confirm(`Sign in to tane as ${session.user.email}?`)) { say("Not signed in."); return true; }
    await signedIn(account, session);
  }
  catch (e) { say(e.message, "bad"); }
  finally { busy = false; await loadAccountStatus(); await rerender(); }
  return true;
}

// Is this URL hash the sign-in service's answer rather than a page of tane?
export const isSignInHash = (hash) => /(^#|&)(access_token|error_description|error)=/.test(hash);
